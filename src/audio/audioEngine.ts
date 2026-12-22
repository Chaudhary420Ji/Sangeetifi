import { getStreamUrl } from '../services/api';
import type { AudioQuality, EqSettings, Track } from '../types';
import { EQ_BANDS_10 } from './eqPresets';

export interface EngineCallbacks {
  onTimeUpdate: (currentTime: number, duration: number, bufferedEnd: number) => void;
  onPlayStateChange: (isPlaying: boolean) => void;
  onBufferingChange: (isBuffering: boolean) => void;
  onTrackEnded: () => void;
  onCrossfadeRequestNext: () => Track | null;
  onCrossfadeCommitted: (track: Track) => void;
  onFallbackRetry: (track: Track) => void;
  onError: (track: Track, message: string) => void;
  onOutputDisconnected: () => void;
}

class SangeetifiAudioEngine {
  private decks: [HTMLAudioElement, HTMLAudioElement];
  private deckGains: [GainNode | null, GainNode | null] = [null, null];
  private activeIdx: 0 | 1 = 0;

  private audioCtx: AudioContext | null = null;
  private eqNodes: BiquadFilterNode[] = [];
  private bassBoostNode: BiquadFilterNode | null = null;
  private vocalNode: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private graphReady = false;

  private currentTrack: Track | null = null;
  private deckTracks: [Track | null, Track | null] = [null, null];
  private retriedFallback = new Set<string>();
  private playGen = 0;

  private quality: AudioQuality = 'auto';
  private volume = 0.88;
  private isMuted = false;
  private sleepFade = 1;
  private playbackRate = 1;
  private crossfadeEnabled = false;
  private crossfadeSeconds = 4;
  private isCrossfading = false;
  private crossfadeTimer: number | null = null;
  private sinkId = '';
  private knownOutputIds = new Set<string>();

  private eqSettings: EqSettings = {
    enabled: false,
    preset: 'flat',
    bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    bassBoost: false,
    vocalClarity: false,
  };

  private callbacks: EngineCallbacks | null = null;

  constructor() {
    this.decks = [this.createDeck(0), this.createDeck(1)];
    this.watchAudioDevices();
  }

  private watchAudioDevices(): void {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) return;

    const snapshotOutputs = async () => {
      try {
        const list = await navigator.mediaDevices.enumerateDevices();
        return new Set(list.filter((d) => d.kind === 'audiooutput').map((d) => d.deviceId));
      } catch {
        return new Set<string>();
      }
    };

    snapshotOutputs().then((ids) => {
      this.knownOutputIds = ids;
    });

    navigator.mediaDevices.addEventListener('devicechange', async () => {
      const nextIds = await snapshotOutputs();
      // If a previously connected Bluetooth/headset output vanished while playing, pause gracefully
      let removed = false;
      for (const prevId of this.knownOutputIds) {
        if (prevId && prevId !== 'default' && !nextIds.has(prevId)) {
          removed = true;
          break;
        }
      }
      this.knownOutputIds = nextIds;
      if (removed && !this.decks[this.activeIdx].paused) {
        this.pause();
        this.callbacks?.onOutputDisconnected();
      }
    });
  }

  private createDeck(index: 0 | 1): HTMLAudioElement {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.crossOrigin = 'anonymous';
    audio.setAttribute('playsinline', '');
    audio.preservesPitch = true;

    audio.addEventListener('timeupdate', () => {
      if (index !== this.activeIdx) return;
      const duration = Number.isFinite(audio.duration) ? audio.duration : this.currentTrack?.duration || 0;
      let bufferedEnd = 0;
      if (audio.buffered.length > 0) {
        bufferedEnd = audio.buffered.end(audio.buffered.length - 1);
      }
      this.callbacks?.onTimeUpdate(audio.currentTime, duration, bufferedEnd);
      this.updatePositionState(audio.currentTime, duration);
      this.maybeTriggerCrossfade(audio.currentTime, duration);
    });

    audio.addEventListener('play', () => {
      if (index !== this.activeIdx) return;
      this.callbacks?.onPlayStateChange(true);
    });

    audio.addEventListener('pause', () => {
      if (index !== this.activeIdx) return;
      if (!this.isCrossfading) this.callbacks?.onPlayStateChange(false);
    });

    audio.addEventListener('waiting', () => {
      if (index === this.activeIdx) this.callbacks?.onBufferingChange(true);
    });

    audio.addEventListener('canplay', () => {
      if (index === this.activeIdx) this.callbacks?.onBufferingChange(false);
    });

    audio.addEventListener('playing', () => {
      if (index === this.activeIdx) this.callbacks?.onBufferingChange(false);
    });

    audio.addEventListener('ended', () => {
      if (index !== this.activeIdx || this.isCrossfading) return;
      this.callbacks?.onTrackEnded();
    });

    audio.addEventListener('error', () => {
      if (index !== this.activeIdx) return;
      const track = this.deckTracks[index];
      if (!track || !audio.getAttribute('src')) return;

      if (!this.retriedFallback.has(track.id)) {
        this.retriedFallback.add(track.id);
        this.callbacks?.onFallbackRetry(track);
        const resumeAt = audio.currentTime > 1 ? audio.currentTime : 0;
        audio.src = getStreamUrl(track.id, this.quality, true);
        audio.load();
        if (resumeAt > 0) {
          audio.addEventListener(
            'loadedmetadata',
            () => {
              audio.currentTime = resumeAt;
            },
            { once: true },
          );
        }
        audio.play().catch((err) => {
          this.callbacks?.onBufferingChange(false);
          this.callbacks?.onError(track, err instanceof Error ? err.message : 'Playback failed');
        });
        return;
      }

      this.callbacks?.onBufferingChange(false);
      this.callbacks?.onError(track, `Unable to play "${track.title}"`);
    });

    return audio;
  }

  private ensureAudioGraph(): void {
    if (this.graphReady) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      const masterGain = ctx.createGain();
      masterGain.gain.value = this.effectiveVolume();

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      this.freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

      // 10-band Equalizer chain
      const filters = EQ_BANDS_10.map((band) => {
        const filter = ctx.createBiquadFilter();
        filter.type = band.type;
        filter.frequency.value = band.frequency;
        filter.Q.value = band.type === 'peaking' ? 1.4 : 0.707;
        filter.gain.value = 0;
        return filter;
      });

      // Dedicated Bass Boost & Vocal Clarity enhancement nodes
      const bassBoost = ctx.createBiquadFilter();
      bassBoost.type = 'lowshelf';
      bassBoost.frequency.value = 95;
      bassBoost.gain.value = 0;

      const vocal = ctx.createBiquadFilter();
      vocal.type = 'peaking';
      vocal.frequency.value = 2800;
      vocal.Q.value = 0.9;
      vocal.gain.value = 0;

      for (let i = 0; i < filters.length - 1; i += 1) {
        filters[i].connect(filters[i + 1]);
      }
      filters[filters.length - 1].connect(bassBoost);
      bassBoost.connect(vocal);
      vocal.connect(analyser);
      analyser.connect(masterGain);
      masterGain.connect(ctx.destination);

      for (let i = 0; i < 2; i += 1) {
        const source = ctx.createMediaElementSource(this.decks[i]);
        const gain = ctx.createGain();
        gain.gain.value = i === this.activeIdx ? 1 : 0;
        source.connect(gain);
        gain.connect(filters[0]);
        this.deckGains[i] = gain;
      }

      this.audioCtx = ctx;
      this.eqNodes = filters;
      this.bassBoostNode = bassBoost;
      this.vocalNode = vocal;
      this.analyser = analyser;
      this.masterGain = masterGain;
      this.graphReady = true;
      this.applyEq();
    } catch {
      this.graphReady = false;
    }
  }

  private effectiveVolume(): number {
    if (this.isMuted) return 0;
    return Math.max(0, Math.min(1, this.volume * this.sleepFade));
  }

  private syncVolume(): void {
    const vol = this.effectiveVolume();
    if (this.masterGain && this.audioCtx) {
      this.masterGain.gain.setTargetAtTime(vol, this.audioCtx.currentTime, 0.035);
      this.decks[0].volume = 1;
      this.decks[1].volume = 1;
    } else if (!this.isCrossfading) {
      this.decks[this.activeIdx].volume = vol;
    }
  }

  private applyEq(): void {
    if (!this.audioCtx) return;
    const now = this.audioCtx.currentTime;
    this.eqNodes.forEach((node, idx) => {
      const target = this.eqSettings.enabled ? this.eqSettings.bands[idx] ?? 0 : 0;
      node.gain.setTargetAtTime(target, now, 0.04);
    });
    if (this.bassBoostNode) {
      this.bassBoostNode.gain.setTargetAtTime(this.eqSettings.bassBoost ? 5.5 : 0, now, 0.04);
    }
    if (this.vocalNode) {
      this.vocalNode.gain.setTargetAtTime(this.eqSettings.vocalClarity ? 4.0 : 0, now, 0.04);
    }
  }

  private cancelCrossfade(): void {
    if (this.crossfadeTimer !== null) {
      window.clearTimeout(this.crossfadeTimer);
      this.crossfadeTimer = null;
    }
    this.isCrossfading = false;
    const standby = (this.activeIdx === 0 ? 1 : 0) as 0 | 1;
    this.decks[standby].pause();
    this.decks[standby].removeAttribute('src');
    this.deckTracks[standby] = null;

    if (this.audioCtx && this.deckGains[this.activeIdx] && this.deckGains[standby]) {
      const now = this.audioCtx.currentTime;
      this.deckGains[this.activeIdx]!.gain.cancelScheduledValues(now);
      this.deckGains[this.activeIdx]!.gain.setValueAtTime(1, now);
      this.deckGains[standby]!.gain.cancelScheduledValues(now);
      this.deckGains[standby]!.gain.setValueAtTime(0, now);
    }
  }

  private maybeTriggerCrossfade(currentTime: number, duration: number): void {
    if (!this.crossfadeEnabled || this.crossfadeSeconds <= 0) return;
    if (this.currentTrack?.kind === 'podcast') return;
    if (this.isCrossfading || duration < this.crossfadeSeconds + 6) return;
    const remaining = duration - currentTime;
    if (remaining > this.crossfadeSeconds || remaining <= 0.35) return;

    const nextTrack = this.callbacks?.onCrossfadeRequestNext();
    if (!nextTrack) return;

    this.isCrossfading = true;
    const outgoingIdx = this.activeIdx;
    const incomingIdx = (outgoingIdx === 0 ? 1 : 0) as 0 | 1;
    const outgoing = this.decks[outgoingIdx];
    const incoming = this.decks[incomingIdx];

    this.deckTracks[incomingIdx] = nextTrack;
    incoming.src = getStreamUrl(nextTrack.id, this.quality, false);
    incoming.playbackRate = this.playbackRate;
    incoming.currentTime = 0;

    const fadeDur = Math.max(0.5, Math.min(this.crossfadeSeconds, remaining));
    const useWebAudio = Boolean(
      this.audioCtx && this.deckGains[outgoingIdx] && this.deckGains[incomingIdx],
    );

    if (useWebAudio) {
      const now = this.audioCtx!.currentTime;
      this.deckGains[incomingIdx]!.gain.cancelScheduledValues(now);
      this.deckGains[incomingIdx]!.gain.setValueAtTime(0.001, now);
      this.deckGains[outgoingIdx]!.gain.cancelScheduledValues(now);
      this.deckGains[outgoingIdx]!.gain.setValueAtTime(1, now);
    } else {
      incoming.volume = 0;
    }

    incoming
      .play()
      .then(() => {
        this.activeIdx = incomingIdx;
        this.currentTrack = nextTrack;
        this.updateMediaMetadata(nextTrack);
        this.callbacks?.onCrossfadeCommitted(nextTrack);

        if (useWebAudio) {
          const now = this.audioCtx!.currentTime;
          this.deckGains[incomingIdx]!.gain.linearRampToValueAtTime(1, now + fadeDur);
          this.deckGains[outgoingIdx]!.gain.linearRampToValueAtTime(0, now + fadeDur);
        } else {
          const steps = 20;
          const stepMs = (fadeDur * 1000) / steps;
          let step = 0;
          const ramp = () => {
            step += 1;
            const t = Math.min(1, step / steps);
            const vol = this.effectiveVolume();
            incoming.volume = vol * t;
            outgoing.volume = vol * (1 - t);
            if (step < steps && this.isCrossfading) {
              window.setTimeout(ramp, stepMs);
            }
          };
          ramp();
        }

        this.crossfadeTimer = window.setTimeout(() => {
          outgoing.pause();
          outgoing.removeAttribute('src');
          this.deckTracks[outgoingIdx] = null;
          this.isCrossfading = false;
          this.crossfadeTimer = null;
          this.syncVolume();
        }, fadeDur * 1000 + 80);
      })
      .catch(() => {
        this.isCrossfading = false;
        this.deckTracks[incomingIdx] = null;
        incoming.removeAttribute('src');
      });
  }

  public setCallbacks(callbacks: EngineCallbacks): void {
    this.callbacks = callbacks;
  }

  /** High-precision current timestamp read directly for 60fps requestAnimationFrame lyrics */
  public getCurrentTime(): number {
    return this.decks[this.activeIdx].currentTime || 0;
  }

  public getFrequencyBars(barCount = 24): number[] {
    if (!this.analyser || !this.freqData || this.decks[this.activeIdx].paused) {
      return [];
    }
    this.analyser.getByteFrequencyData(this.freqData);
    const out: number[] = [];
    const usable = Math.min(this.freqData.length, 48);
    const step = usable / barCount;
    for (let i = 0; i < barCount; i += 1) {
      const start = Math.floor(i * step);
      const end = Math.max(start + 1, Math.floor((i + 1) * step));
      let sum = 0;
      for (let j = start; j < end; j += 1) sum += this.freqData[j];
      out.push(sum / (end - start) / 255);
    }
    return out;
  }

  public setQuality(quality: AudioQuality): void {
    this.quality = quality;
  }

  public async setAudioOutput(deviceId: string): Promise<boolean> {
    this.sinkId = deviceId;
    const apply = async (el: HTMLAudioElement) => {
      const sinkEl = el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
      if (typeof sinkEl.setSinkId === 'function') {
        await sinkEl.setSinkId(deviceId);
        return true;
      }
      return false;
    };
    try {
      const ok0 = await apply(this.decks[0]);
      await apply(this.decks[1]);
      return ok0;
    } catch {
      return false;
    }
  }

  public getSinkId(): string {
    return this.sinkId;
  }

  public async playTrack(track: Track, autoPlay = true, startAt = 0): Promise<void> {
    const gen = ++this.playGen;

    // Immediately stop & abort any previous pending audio stream cleanly
    const prevDeck = this.decks[this.activeIdx];
    prevDeck.pause();
    prevDeck.removeAttribute('src');
    prevDeck.load();
    this.cancelCrossfade();

    this.ensureAudioGraph();
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }
    if (gen !== this.playGen) return;

    this.currentTrack = track;
    this.retriedFallback.delete(track.id);

    const deck = this.decks[this.activeIdx];
    this.deckTracks[this.activeIdx] = track;
    deck.src = getStreamUrl(track.id, this.quality, false);
    deck.playbackRate = this.playbackRate;
    if (startAt > 1) {
      deck.addEventListener(
        'loadedmetadata',
        () => {
          if (gen === this.playGen) {
            deck.currentTime = Math.min(startAt, deck.duration || startAt);
          }
        },
        { once: true },
      );
    } else {
      deck.currentTime = 0;
    }

    this.syncVolume();
    this.updateMediaMetadata(track);

    if (autoPlay) {
      this.callbacks?.onBufferingChange(true);
      try {
        await deck.play();
      } catch (err) {
        if (gen !== this.playGen) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        this.callbacks?.onBufferingChange(false);
        this.callbacks?.onPlayStateChange(false);
      }
    }
  }

  public async togglePlay(): Promise<void> {
    this.ensureAudioGraph();
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }
    const deck = this.decks[this.activeIdx];
    if (!deck.getAttribute('src') && this.currentTrack) {
      await this.playTrack(this.currentTrack, true);
      return;
    }
    if (deck.paused) {
      try {
        await deck.play();
      } catch {
        this.callbacks?.onPlayStateChange(false);
      }
    } else {
      deck.pause();
    }
  }

  public pause(): void {
    this.decks[this.activeIdx].pause();
  }

  public resume(): void {
    this.ensureAudioGraph();
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    this.decks[this.activeIdx].play().catch(() => {});
  }

  public seek(seconds: number): void {
    const deck = this.decks[this.activeIdx];
    const max = Number.isFinite(deck.duration) ? deck.duration : this.currentTrack?.duration || 0;
    if (!Number.isFinite(seconds)) return;
    deck.currentTime = Math.max(0, Math.min(seconds, max || seconds));
    this.updatePositionState(deck.currentTime, max);
  }

  public setVolume(value: number): void {
    this.volume = Math.max(0, Math.min(1, value));
    this.syncVolume();
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    this.syncVolume();
  }

  public setSleepFade(multiplier: number): void {
    this.sleepFade = Math.max(0, Math.min(1, multiplier));
    this.syncVolume();
  }

  public setPlaybackRate(rate: number): void {
    this.playbackRate = rate;
    this.decks[0].playbackRate = rate;
    this.decks[1].playbackRate = rate;
  }

  public setCrossfade(enabled: boolean, seconds: number): void {
    this.crossfadeEnabled = enabled;
    this.crossfadeSeconds = Math.max(0, Math.min(12, seconds));
  }

  public setEq(settings: EqSettings): void {
    this.eqSettings = settings;
    if (settings.enabled || settings.bassBoost || settings.vocalClarity) {
      this.ensureAudioGraph();
    }
    this.applyEq();
  }

  public updateMediaMetadata(track: Track): void {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist || 'Sangeetifi',
        album: track.kind === 'podcast' ? track.showName || 'Sangeetifi Podcasts' : 'Sangeetifi',
        artwork: [
          { src: track.thumbnail, sizes: '480x360', type: 'image/jpeg' },
          { src: `https://i.ytimg.com/vi/${track.id}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      });
    } catch { /* ignore */ }
  }

  private updatePositionState(position: number, duration: number): void {
    if (!('mediaSession' in navigator) || !('setPositionState' in navigator.mediaSession)) return;
    if (!Number.isFinite(duration) || duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: this.playbackRate,
        position: Math.max(0, Math.min(position, duration)),
      });
    } catch { /* ignore */ }
  }

  public bindMediaSessionHandlers(handlers: {
    play: () => void;
    pause: () => void;
    next: () => void;
    prev: () => void;
    seekTo: (seconds: number) => void;
    seekBy: (delta: number) => void;
  }): void {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safeSet = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, fn);
      } catch { /* unsupported */ }
    };
    safeSet('play', handlers.play);
    safeSet('pause', handlers.pause);
    safeSet('nexttrack', handlers.next);
    safeSet('previoustrack', handlers.prev);
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') handlers.seekTo(details.seekTime);
    });
    safeSet('seekbackward', (details) => handlers.seekBy(-(details.seekOffset || 15)));
    safeSet('seekforward', (details) => handlers.seekBy(details.seekOffset || 30));
  }
}

export const audioEngine = new SangeetifiAudioEngine();
