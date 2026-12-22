import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { audioEngine } from '../audio/audioEngine';
import { EQ_PRESETS } from '../audio/eqPresets';
import {
  checkHealth,
  fetchRadioTracks,
  prepareTrack,
  setCustomApiBase,
} from '../services/api';
import type {
  AudioQuality,
  BackendHealth,
  BackupPayload,
  EqBands10,
  EqPresetId,
  EqSettings,
  FollowedArtist,
  Playlist,
  RepeatMode,
  SleepTimerState,
  StreamQualityInfo,
  ToastItem,
  Track,
} from '../types';
import { extractDominantColor } from '../utils/colorExtract';
import { createId, safeJsonParse } from '../utils/format';

const KEYS = {
  liked: 'sangeetifi_liked_v1',
  playlists: 'sangeetifi_playlists_v1',
  recent: 'sangeetifi_recent_v1',
  history: 'sangeetifi_search_history_v1',
  prefs: 'sangeetifi_prefs_v2',
  podcastPos: 'sangeetifi_podcast_pos_v1',
  artists: 'sangeetifi_artists_v1',
};

interface StoredPrefs {
  quality: AudioQuality;
  volume: number;
  playbackRate: number;
  shuffle: boolean;
  repeat: RepeatMode;
  autoplay: boolean;
  crossfadeEnabled: boolean;
  crossfadeSeconds: number;
  eq: EqSettings;
}

const DEFAULT_EQ: EqSettings = {
  enabled: false,
  preset: 'flat',
  bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bassBoost: false,
  vocalClarity: false,
};

const DEFAULT_PREFS: StoredPrefs = {
  quality: 'auto',
  volume: 0.88,
  playbackRate: 1,
  shuffle: false,
  repeat: 'off',
  autoplay: true,
  crossfadeEnabled: false,
  crossfadeSeconds: 4,
  eq: DEFAULT_EQ,
};

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PlayerContextValue {
  // Playback
  currentTrack: Track | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  quality: AudioQuality;
  streamInfo: StreamQualityInfo | null;
  ambientColor: string;
  volume: number;
  isMuted: boolean;
  playbackRate: number;
  shuffle: boolean;
  repeat: RepeatMode;
  autoplay: boolean;
  crossfadeEnabled: boolean;
  crossfadeSeconds: number;
  eq: EqSettings;
  sleepTimer: SleepTimerState;
  outputDeviceLabel: string;

  // Queue
  queue: Track[];
  queueIndex: number;

  // Library
  likedTracks: Track[];
  playlists: Playlist[];
  recentlyPlayed: Track[];
  searchHistory: string[];
  followedArtists: FollowedArtist[];
  podcastProgress: Record<string, { time: number; duration: number; updatedAt: number }>;

  // UI / System
  toasts: ToastItem[];
  health: BackendHealth | null;
  canInstallPwa: boolean;
  isStandalone: boolean;
  nowPlayingOpen: boolean;
  setNowPlayingOpen: (open: boolean) => void;
  activeNowPlayingTab: 'artwork' | 'lyrics' | 'queue' | 'audio';
  setActiveNowPlayingTab: (tab: 'artwork' | 'lyrics' | 'queue' | 'audio') => void;
  mediaMode: 'song' | 'video';
  setMediaMode: (mode: 'song' | 'video') => void;

  // Actions
  playTrack: (track: Track, contextQueue?: Track[], startAt?: number) => void;
  playQueue: (tracks: Track[], startIndex?: number) => void;
  prefetchTrack: (track: Track) => void;
  togglePlay: () => void;
  playNext: () => void;
  playPrevious: () => void;
  seek: (seconds: number) => void;
  skipBy: (delta: number) => void;
  setQuality: (q: AudioQuality) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (rate: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  toggleAutoplay: () => void;
  setCrossfadeEnabled: (enabled: boolean) => void;
  setCrossfadeSeconds: (sec: number) => void;
  toggleEq: () => void;
  setEqPreset: (preset: Exclude<EqPresetId, 'custom'>) => void;
  setEqBand: (bandIndex: number, gainDb: number) => void;
  toggleBassBoost: () => void;
  toggleVocalClarity: () => void;
  setSleepTimerDuration: (minutes: number) => void;
  setSleepTimerEndOfTrack: () => void;
  cancelSleepTimer: () => void;
  pickAudioOutputDevice: () => Promise<void>;

  // Queue actions
  queueNext: (track: Track) => void;
  addToQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  clearUpcomingQueue: () => void;

  // Library actions
  isLiked: (trackId: string) => boolean;
  toggleLike: (track: Track) => void;
  isArtistFollowed: (name: string) => boolean;
  toggleFollowArtist: (name: string, thumbnail?: string) => void;
  createPlaylist: (name: string, description?: string) => Playlist;
  renamePlaylist: (playlistId: string, name: string) => void;
  deletePlaylist: (playlistId: string) => void;
  addTrackToPlaylist: (playlistId: string, track: Track) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  saveImportedPlaylist: (playlist: Playlist) => void;
  exportBackup: () => BackupPayload;
  importBackup: (payload: BackupPayload) => void;
  addSearchHistory: (query: string) => void;
  removeSearchHistory: (query: string) => void;
  clearSearchHistory: () => void;

  // System actions
  pushToast: (message: string, type?: ToastItem['type']) => void;
  dismissToast: (id: string) => void;
  installPwa: () => Promise<boolean>;
  refreshHealth: () => Promise<void>;
  updateApiBase: (url: string) => Promise<void>;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialPrefs = useMemo(() => {
    const raw = safeJsonParse<Partial<StoredPrefs>>(localStorage.getItem(KEYS.prefs), {});
    return {
      ...DEFAULT_PREFS,
      ...raw,
      eq: {
        ...DEFAULT_EQ,
        ...(raw.eq || {}),
        bands:
          Array.isArray(raw.eq?.bands) && raw.eq.bands.length === 10
            ? (raw.eq.bands as EqBands10)
            : DEFAULT_EQ.bands,
      },
    };
  }, []);

  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);

  const [quality, setQualityState] = useState<AudioQuality>(initialPrefs.quality);
  const [streamInfo, setStreamInfo] = useState<StreamQualityInfo | null>(null);
  const [ambientColor, setAmbientColor] = useState('#B45309');
  const [outputDeviceLabel, setOutputDeviceLabel] = useState('Default Output');

  const [volume, setVolumeState] = useState(initialPrefs.volume);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(initialPrefs.playbackRate);
  const [shuffle, setShuffle] = useState(initialPrefs.shuffle);
  const [repeat, setRepeat] = useState<RepeatMode>(initialPrefs.repeat);
  const [autoplay, setAutoplay] = useState(initialPrefs.autoplay);
  const [crossfadeEnabled, setCrossfadeEnabledState] = useState(initialPrefs.crossfadeEnabled);
  const [crossfadeSeconds, setCrossfadeSecondsState] = useState(initialPrefs.crossfadeSeconds);
  const [eq, setEq] = useState<EqSettings>(initialPrefs.eq);

  const [likedTracks, setLikedTracks] = useState<Track[]>(() =>
    safeJsonParse<Track[]>(localStorage.getItem(KEYS.liked), []),
  );
  const [playlists, setPlaylists] = useState<Playlist[]>(() =>
    safeJsonParse<Playlist[]>(localStorage.getItem(KEYS.playlists), []),
  );
  const [recentlyPlayed, setRecentlyPlayed] = useState<Track[]>(() =>
    safeJsonParse<Track[]>(localStorage.getItem(KEYS.recent), []),
  );
  const [searchHistory, setSearchHistory] = useState<string[]>(() =>
    safeJsonParse<string[]>(localStorage.getItem(KEYS.history), []),
  );
  const [followedArtists, setFollowedArtists] = useState<FollowedArtist[]>(() =>
    safeJsonParse<FollowedArtist[]>(localStorage.getItem(KEYS.artists), []),
  );
  const [podcastProgress, setPodcastProgress] = useState<
    Record<string, { time: number; duration: number; updatedAt: number }>
  >(() => safeJsonParse(localStorage.getItem(KEYS.podcastPos), {}));

  const [sleepTimer, setSleepTimer] = useState<SleepTimerState>({
    mode: 'off',
    endsAt: null,
    totalMinutes: null,
    remainingSeconds: null,
  });

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [health, setHealth] = useState<BackendHealth | null>(null);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(
    () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true,
  );
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [activeNowPlayingTab, setActiveNowPlayingTab] = useState<'artwork' | 'lyrics' | 'queue' | 'audio'>('artwork');
  const [mediaMode, setMediaMode] = useState<'song' | 'video'>('song');

  const currentTrack = queueIndex >= 0 && queueIndex < queue.length ? queue[queueIndex] : null;

  const stateRef = useRef({
    queue,
    queueIndex,
    shuffle,
    repeat,
    autoplay,
    sleepTimer,
    quality,
    isPlaying,
    podcastProgress,
    nowPlayingOpen,
    activeNowPlayingTab,
  });
  stateRef.current = {
    queue,
    queueIndex,
    shuffle,
    repeat,
    autoplay,
    sleepTimer,
    quality,
    isPlaying,
    podcastProgress,
    nowPlayingOpen,
    activeNowPlayingTab,
  };

  const pushToast = useCallback((message: string, type: ToastItem['type'] = 'info') => {
    const id = createId('toast');
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const recordRecent = useCallback((track: Track) => {
    setRecentlyPlayed((prev) =>
      [{ ...track, addedAt: Date.now() }, ...prev.filter((t) => t.id !== track.id)].slice(0, 40),
    );
  }, []);

  // Persist localStorage slices
  useEffect(() => {
    try { localStorage.setItem(KEYS.liked, JSON.stringify(likedTracks)); } catch { /* ignore */ }
  }, [likedTracks]);

  useEffect(() => {
    try { localStorage.setItem(KEYS.playlists, JSON.stringify(playlists)); } catch { /* ignore */ }
  }, [playlists]);

  useEffect(() => {
    try { localStorage.setItem(KEYS.recent, JSON.stringify(recentlyPlayed)); } catch { /* ignore */ }
  }, [recentlyPlayed]);

  useEffect(() => {
    try { localStorage.setItem(KEYS.history, JSON.stringify(searchHistory)); } catch { /* ignore */ }
  }, [searchHistory]);

  useEffect(() => {
    try { localStorage.setItem(KEYS.artists, JSON.stringify(followedArtists)); } catch { /* ignore */ }
  }, [followedArtists]);

  useEffect(() => {
    try { localStorage.setItem(KEYS.podcastPos, JSON.stringify(podcastProgress)); } catch { /* ignore */ }
  }, [podcastProgress]);

  useEffect(() => {
    try {
      const prefs: StoredPrefs = {
        quality,
        volume,
        playbackRate,
        shuffle,
        repeat,
        autoplay,
        crossfadeEnabled,
        crossfadeSeconds,
        eq,
      };
      localStorage.setItem(KEYS.prefs, JSON.stringify(prefs));
    } catch { /* ignore */ }
  }, [quality, volume, playbackRate, shuffle, repeat, autoplay, crossfadeEnabled, crossfadeSeconds, eq]);

  // Sync audioEngine parameters
  useEffect(() => { audioEngine.setQuality(quality); }, [quality]);
  useEffect(() => { audioEngine.setVolume(volume); }, [volume]);
  useEffect(() => { audioEngine.setMuted(isMuted); }, [isMuted]);
  useEffect(() => { audioEngine.setPlaybackRate(playbackRate); }, [playbackRate]);
  useEffect(() => {
    audioEngine.setCrossfade(crossfadeEnabled && repeat !== 'one', crossfadeSeconds);
  }, [crossfadeEnabled, crossfadeSeconds, repeat]);
  useEffect(() => { audioEngine.setEq(eq); }, [eq]);

  // Extract dominant ambient color + resolve codec/bitrate badge ONLY after audio settles
  // (never compete with active stream startup on low-CPU servers!)
  useEffect(() => {
    if (!currentTrack) {
      setStreamInfo(null);
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    extractDominantColor(currentTrack.thumbnail).then((hex) => {
      if (!cancelled) setAmbientColor(hex);
    });

    // Wait briefly so <audio> gets 100% priority on startup, then fetch codec badge (instant cache hit!)
    const badgeTimer = window.setTimeout(() => {
      if (!controller.signal.aborted) {
        prepareTrack(currentTrack.id, quality, false, controller.signal).then((info) => {
          if (!cancelled && info) setStreamInfo(info);
        });
      }
    }, 1500);

    // Pre-resolve the single next track gently after playback is flowing
    const nextUp = queue[queueIndex + 1];
    let prefetchTimer: number | undefined;
    if (isPlaying && nextUp && nextUp.id !== currentTrack.id) {
      prefetchTimer = window.setTimeout(() => {
        if (!controller.signal.aborted) {
          prepareTrack(nextUp.id, quality, false, controller.signal);
        }
      }, 6000);
    }
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(badgeTimer);
      if (prefetchTimer) window.clearTimeout(prefetchTimer);
    };
  }, [currentTrack?.id, quality, queue, queueIndex, isPlaying]);

  // Reset video mode on track change only if track is a podcast
  useEffect(() => {
    if (currentTrack?.kind === 'podcast' && mediaMode === 'video') {
      setMediaMode('song');
    }
  }, [currentTrack?.id, currentTrack?.kind, mediaMode]);

  const refreshHealth = useCallback(async () => {
    try {
      const h = await checkHealth();
      setHealth(h);
    } catch {
      setHealth(null);
    }
  }, []);

  useEffect(() => {
    refreshHealth();
  }, [refreshHealth]);

  const updateApiBase = useCallback(
    async (url: string) => {
      setCustomApiBase(url);
      await refreshHealth();
      pushToast(url.trim() ? 'Streaming server updated' : 'Reverted to default server', 'success');
    },
    [pushToast, refreshHealth],
  );

  // PWA install prompt
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      pushToast('Sangeetifi installed!', 'success');
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [pushToast]);

  const installPwa = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  const pickNextIndex = useCallback((): number => {
    const { queue: q, queueIndex: idx, shuffle: shuf, repeat: rep } = stateRef.current;
    if (q.length === 0) return -1;
    if (shuf && q.length > 1) {
      let next = idx;
      while (next === idx) next = Math.floor(Math.random() * q.length);
      return next;
    }
    if (idx + 1 < q.length) return idx + 1;
    if (rep === 'all') return 0;
    return -1;
  }, []);

  const loadAndPlayIndex = useCallback(
    (q: Track[], idx: number, startAt?: number) => {
      const track = q[idx];
      if (!track) return;
      const savedPos =
        startAt !== undefined
          ? startAt
          : track.kind === 'podcast'
            ? stateRef.current.podcastProgress[track.id]?.time || 0
            : 0;
      const resumeAt =
        track.kind === 'podcast' && savedPos > 5 && savedPos < (track.duration || Infinity) - 10
          ? savedPos
          : 0;

      setQueueIndex(idx);
      setCurrentTime(resumeAt);
      setDuration(track.duration || 0);
      setBufferedEnd(0);
      setStreamInfo(null);
      recordRecent(track);
      audioEngine.playTrack(track, true, resumeAt);
    },
    [recordRecent],
  );

  const autoplayLoadingRef = useRef(false);

  const fetchAndContinueRadio = useCallback(async () => {
    if (autoplayLoadingRef.current) return;
    const { queue: q, queueIndex: idx } = stateRef.current;
    const seed = q[idx];
    if (!seed) return;

    autoplayLoadingRef.current = true;
    try {
      const related = await fetchRadioTracks(seed.id, 10);
      const existingIds = new Set(stateRef.current.queue.map((t) => t.id));
      const fresh = related.filter((t) => !existingIds.has(t.id));
      if (fresh.length > 0) {
        const nextIndex = stateRef.current.queue.length;
        const merged = [...stateRef.current.queue, ...fresh];
        setQueue(merged);
        loadAndPlayIndex(merged, nextIndex);
        pushToast(
          seed.kind === 'podcast'
            ? `Up next: ${fresh.length} more episodes`
            : `Smart Radio queued ${fresh.length} official tracks`,
          'info',
        );
      } else {
        setIsPlaying(false);
      }
    } catch {
      setIsPlaying(false);
    } finally {
      autoplayLoadingRef.current = false;
    }
  }, [loadAndPlayIndex, pushToast]);

  const playNext = useCallback(() => {
    const { queue: q, repeat: rep, queueIndex: idx, autoplay: auto } = stateRef.current;
    if (q.length === 0) return;
    if (rep === 'one' && idx >= 0 && q[idx]) {
      audioEngine.seek(0);
      audioEngine.playTrack(q[idx], true, 0);
      return;
    }
    const nextIdx = pickNextIndex();
    if (nextIdx >= 0) {
      loadAndPlayIndex(q, nextIdx);
      return;
    }
    if (auto) fetchAndContinueRadio();
    else setIsPlaying(false);
  }, [fetchAndContinueRadio, loadAndPlayIndex, pickNextIndex]);

  const playPrevious = useCallback(() => {
    const { queue: q, queueIndex: idx } = stateRef.current;
    if (q.length === 0) return;
    if (audioEngine.getCurrentTime() > 3) {
      audioEngine.seek(0);
      setCurrentTime(0);
      return;
    }
    if (idx > 0) loadAndPlayIndex(q, idx - 1);
    else if (stateRef.current.repeat === 'all') loadAndPlayIndex(q, q.length - 1);
    else {
      audioEngine.seek(0);
      setCurrentTime(0);
    }
  }, [loadAndPlayIndex]);

  // Save podcast timestamp periodically
  const lastSavedPodPosRef = useRef(0);
  useEffect(() => {
    audioEngine.setCallbacks({
      onTimeUpdate: (cur, dur, buf) => {
        setCurrentTime(cur);
        if (dur > 0) setDuration(dur);
        setBufferedEnd(buf);

        const active = stateRef.current.queue[stateRef.current.queueIndex];
        if (active?.kind === 'podcast' && cur > 2 && Math.abs(cur - lastSavedPodPosRef.current) >= 4) {
          lastSavedPodPosRef.current = cur;
          setPodcastProgress((prev) => ({
            ...prev,
            [active.id]: { time: cur, duration: dur || active.duration || 0, updatedAt: Date.now() },
          }));
        }
      },
      onPlayStateChange: (playing) => setIsPlaying(playing),
      onBufferingChange: (buffering) => setIsBuffering(buffering),
      onTrackEnded: () => {
        const active = stateRef.current.queue[stateRef.current.queueIndex];
        if (active?.kind === 'podcast') {
          setPodcastProgress((prev) => {
            const copy = { ...prev };
            delete copy[active.id];
            return copy;
          });
        }
        const timer = stateRef.current.sleepTimer;
        if (timer.mode === 'end-of-track') {
          audioEngine.pause();
          audioEngine.setSleepFade(1);
          setSleepTimer({ mode: 'off', endsAt: null, totalMinutes: null, remainingSeconds: null });
          pushToast('Sleep timer paused playback', 'info');
          return;
        }
        playNext();
      },
      onCrossfadeRequestNext: () => {
        const { sleepTimer: st, repeat: rep, queue: q } = stateRef.current;
        if (st.mode === 'end-of-track' || rep === 'one') return null;
        const nextIdx = pickNextIndex();
        return nextIdx >= 0 ? q[nextIdx] : null;
      },
      onCrossfadeCommitted: (track) => {
        setQueueIndex((prevIdx) => {
          const found = stateRef.current.queue.findIndex((t, i) => t.id === track.id && i !== prevIdx);
          return found >= 0 ? found : prevIdx;
        });
        setCurrentTime(0);
        setDuration(track.duration || 0);
        setBufferedEnd(0);
        recordRecent(track);
      },
      onFallbackRetry: (track) => {
        pushToast(`Optimizing stream for "${track.title}"…`, 'warning');
      },
      onError: (track, message) => {
        pushToast(message || `Could not play "${track.title}"`, 'error');
        const nextIdx = pickNextIndex();
        if (nextIdx >= 0 && stateRef.current.queue[nextIdx]?.id !== track.id) {
          window.setTimeout(() => playNext(), 600);
        }
      },
      onOutputDisconnected: () => {
        pushToast('Audio output disconnected — paused playback', 'warning');
      },
    });
  }, [pickNextIndex, playNext, pushToast, recordRecent]);

  // Media Session API bindings (Bluetooth/headset/lock screen)
  useEffect(() => {
    audioEngine.bindMediaSessionHandlers({
      play: () => audioEngine.togglePlay(),
      pause: () => audioEngine.pause(),
      next: () => playNext(),
      prev: () => playPrevious(),
      seekTo: (s) => {
        audioEngine.seek(s);
        setCurrentTime(s);
      },
      seekBy: (delta) => {
        const target = Math.max(0, audioEngine.getCurrentTime() + delta);
        audioEngine.seek(target);
        setCurrentTime(target);
      },
    });
  }, [playNext, playPrevious]);

  useEffect(() => {
    document.title = currentTrack
      ? `${isPlaying ? '▶ ' : ''}${currentTrack.title} · Sangeetifi`
      : 'Sangeetifi';
  }, [currentTrack, isPlaying]);

  // Sleep timer with 10s smooth fade-out
  useEffect(() => {
    if (sleepTimer.mode !== 'duration' || !sleepTimer.endsAt) {
      audioEngine.setSleepFade(1);
      return;
    }
    const tick = () => {
      const remMs = sleepTimer.endsAt! - Date.now();
      const remSec = Math.max(0, Math.ceil(remMs / 1000));
      setSleepTimer((prev) => (prev.mode === 'duration' ? { ...prev, remainingSeconds: remSec } : prev));
      if (remMs <= 10_000 && remMs > 0) audioEngine.setSleepFade(Math.max(0, remMs / 10_000));
      else if (remMs > 10_000) audioEngine.setSleepFade(1);
      if (remMs <= 0) {
        audioEngine.pause();
        audioEngine.setSleepFade(1);
        setSleepTimer({ mode: 'off', endsAt: null, totalMinutes: null, remainingSeconds: null });
        pushToast('Sleep timer ended — playback paused', 'info');
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [sleepTimer.mode, sleepTimer.endsAt, pushToast]);

  // Desktop keyboard shortcuts (Space, ArrowLeft/Right, M, L for Lyrics)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;

      if (e.code === 'Space' && currentTrack) {
        e.preventDefault();
        audioEngine.togglePlay();
      } else if (e.code === 'ArrowRight' && e.shiftKey && currentTrack) {
        e.preventDefault();
        playNext();
      } else if (e.code === 'ArrowLeft' && e.shiftKey && currentTrack) {
        e.preventDefault();
        playPrevious();
      } else if (e.code === 'ArrowRight' && currentTrack) {
        e.preventDefault();
        audioEngine.seek(audioEngine.getCurrentTime() + 5);
      } else if (e.code === 'ArrowLeft' && currentTrack) {
        e.preventDefault();
        audioEngine.seek(Math.max(0, audioEngine.getCurrentTime() - 5));
      } else if (e.key.toLowerCase() === 'm') {
        setIsMuted((m) => !m);
      } else if (e.key.toLowerCase() === 'l' && currentTrack) {
        e.preventDefault();
        if (stateRef.current.nowPlayingOpen && stateRef.current.activeNowPlayingTab === 'lyrics') {
          setNowPlayingOpen(false);
        } else {
          setActiveNowPlayingTab('lyrics');
          setNowPlayingOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentTrack, playNext, playPrevious]);

  // Public actions
  const playTrack = useCallback(
    (track: Track, contextQueue?: Track[], startAt?: number) => {
      if (contextQueue && contextQueue.length > 0) {
        const idx = contextQueue.findIndex((t) => t.id === track.id);
        const q = idx >= 0 ? contextQueue : [track, ...contextQueue];
        const targetIdx = idx >= 0 ? idx : 0;
        setQueue(q);
        loadAndPlayIndex(q, targetIdx, startAt);
      } else {
        const existingIdx = stateRef.current.queue.findIndex((t) => t.id === track.id);
        if (existingIdx >= 0) {
          loadAndPlayIndex(stateRef.current.queue, existingIdx, startAt);
        } else {
          const nextQueue = [track, ...stateRef.current.queue];
          setQueue(nextQueue);
          loadAndPlayIndex(nextQueue, 0, startAt);
        }
      }
    },
    [loadAndPlayIndex],
  );

  const playQueue = useCallback(
    (tracks: Track[], startIndex = 0) => {
      if (tracks.length === 0) return;
      const safeIdx = Math.max(0, Math.min(startIndex, tracks.length - 1));
      setQueue(tracks);
      loadAndPlayIndex(tracks, safeIdx);
    },
    [loadAndPlayIndex],
  );

  const prefetchTrack = useCallback((track: Track) => {
    prepareTrack(track.id, stateRef.current.quality, true);
  }, []);

  const togglePlay = useCallback(() => {
    audioEngine.togglePlay();
  }, []);

  const seek = useCallback((seconds: number) => {
    audioEngine.seek(seconds);
    setCurrentTime(seconds);
  }, []);

  const skipBy = useCallback((delta: number) => {
    const next = Math.max(0, audioEngine.getCurrentTime() + delta);
    audioEngine.seek(next);
    setCurrentTime(next);
  }, []);

  const setQuality = useCallback(
    (q: AudioQuality) => {
      setQualityState(q);
      pushToast(`Audio quality set to ${q === 'auto' ? 'Auto / Best Available' : q === 'ultra' ? 'Ultra High' : q === 'high' ? 'High' : 'Data Saver'}`, 'success');
    },
    [pushToast],
  );

  const setVolume = useCallback(
    (v: number) => {
      const clamped = Math.max(0, Math.min(1, v));
      setVolumeState(clamped);
      if (clamped > 0 && isMuted) setIsMuted(false);
    },
    [isMuted],
  );

  const toggleMute = useCallback(() => setIsMuted((m) => !m), []);
  const setPlaybackRate = useCallback((rate: number) => setPlaybackRateState(rate), []);
  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
  const cycleRepeat = useCallback(() => {
    setRepeat((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  }, []);
  const toggleAutoplay = useCallback(() => setAutoplay((a) => !a), []);
  const setCrossfadeEnabled = useCallback((enabled: boolean) => setCrossfadeEnabledState(enabled), []);
  const setCrossfadeSeconds = useCallback(
    (sec: number) => setCrossfadeSecondsState(Math.max(0, Math.min(12, sec))),
    [],
  );

  const toggleEq = useCallback(() => {
    setEq((prev) => ({ ...prev, enabled: !prev.enabled }));
  }, []);

  const setEqPreset = useCallback((preset: Exclude<EqPresetId, 'custom'>) => {
    setEq((prev) => ({
      ...prev,
      enabled: true,
      preset,
      bands: [...EQ_PRESETS[preset].bands] as EqBands10,
    }));
  }, []);

  const setEqBand = useCallback((bandIndex: number, gainDb: number) => {
    setEq((prev) => {
      const next = [...prev.bands] as EqBands10;
      next[bandIndex] = Math.max(-12, Math.min(12, gainDb));
      return { ...prev, enabled: true, preset: 'custom', bands: next };
    });
  }, []);

  const toggleBassBoost = useCallback(() => {
    setEq((prev) => ({ ...prev, bassBoost: !prev.bassBoost }));
  }, []);

  const toggleVocalClarity = useCallback(() => {
    setEq((prev) => ({ ...prev, vocalClarity: !prev.vocalClarity }));
  }, []);

  const setSleepTimerDuration = useCallback(
    (minutes: number) => {
      const clean = Math.max(1, Math.min(480, Math.round(minutes)));
      setSleepTimer({
        mode: 'duration',
        endsAt: Date.now() + clean * 60_000,
        totalMinutes: clean,
        remainingSeconds: clean * 60,
      });
      pushToast(`Sleep timer set for ${clean} min`, 'info');
    },
    [pushToast],
  );

  const setSleepTimerEndOfTrack = useCallback(() => {
    setSleepTimer({ mode: 'end-of-track', endsAt: null, totalMinutes: null, remainingSeconds: null });
    pushToast('Playback will pause after this track', 'info');
  }, [pushToast]);

  const cancelSleepTimer = useCallback(() => {
    audioEngine.setSleepFade(1);
    setSleepTimer({ mode: 'off', endsAt: null, totalMinutes: null, remainingSeconds: null });
    pushToast('Sleep timer off', 'info');
  }, [pushToast]);

  const pickAudioOutputDevice = useCallback(async () => {
    const md = navigator.mediaDevices as MediaDevices & {
      selectAudioOutput?: () => Promise<MediaDeviceInfo>;
    };
    if (typeof md?.selectAudioOutput === 'function') {
      try {
        const device = await md.selectAudioOutput();
        const ok = await audioEngine.setAudioOutput(device.deviceId);
        if (ok) {
          setOutputDeviceLabel(device.label || 'Audio Device');
          pushToast(`Output switched to ${device.label || 'selected device'}`, 'success');
        }
      } catch {
        // user dismissed device picker
      }
      return;
    }
    pushToast('Switch Bluetooth or speaker output from your device control center', 'info');
  }, [pushToast]);

  // Queue operations (use stateRef to avoid stale queueIndex closures)
  const queueNext = useCallback(
    (track: Track) => {
      const curQ = stateRef.current.queue;
      const curIdx = stateRef.current.queueIndex;

      if (curQ.length === 0 || curIdx < 0) {
        const nextQueue = [track];
        setQueue(nextQueue);
        stateRef.current.queue = nextQueue;
        loadAndPlayIndex(nextQueue, 0);
        pushToast(`Playing "${track.title}" next`, 'success');
        return;
      }

      const next = [...curQ];
      // Insert cleanly right after the active track (remove an upcoming duplicate if present)
      const insertAt = Math.min(curIdx + 1, next.length);
      const existingUpcoming = next.findIndex((t, i) => i > curIdx && t.id === track.id);
      if (existingUpcoming > insertAt) {
        next.splice(existingUpcoming, 1);
      } else if (existingUpcoming === insertAt) {
        pushToast(`"${track.title}" is already up next`, 'info');
        return;
      }
      next.splice(insertAt, 0, track);
      setQueue(next);
      stateRef.current.queue = next;
      pushToast(`Playing "${track.title}" next`, 'success');
    },
    [loadAndPlayIndex, pushToast],
  );

  const addToQueue = useCallback(
    (track: Track) => {
      const curQ = stateRef.current.queue;
      if (curQ.length === 0) {
        const nextQueue = [track];
        setQueue(nextQueue);
        stateRef.current.queue = nextQueue;
        loadAndPlayIndex(nextQueue, 0);
        pushToast(`Playing "${track.title}"`, 'success');
        return;
      }
      const next = [...curQ, track];
      setQueue(next);
      stateRef.current.queue = next;
      pushToast(`Added "${track.title}" to queue`, 'success');
    },
    [loadAndPlayIndex, pushToast],
  );

  const removeFromQueue = useCallback((index: number) => {
    setQueue((prev) => {
      if (index < 0 || index >= prev.length) return prev;
      const next = prev.filter((_, i) => i !== index);
      setQueueIndex((cur) => {
        if (next.length === 0) {
          audioEngine.pause();
          return -1;
        }
        if (index < cur) return cur - 1;
        if (index === cur) {
          const nextIdx = Math.min(index, next.length - 1);
          setTimeout(() => audioEngine.playTrack(next[nextIdx], stateRef.current.isPlaying), 0);
          return nextIdx;
        }
        return cur;
      });
      return next;
    });
  }, []);

  const reorderQueue = useCallback((fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    setQueue((prev) => {
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= prev.length || toIndex >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      setQueueIndex((cur) => {
        if (cur === fromIndex) return toIndex;
        if (fromIndex < cur && toIndex >= cur) return cur - 1;
        if (fromIndex > cur && toIndex <= cur) return cur + 1;
        return cur;
      });
      return next;
    });
  }, []);

  const clearUpcomingQueue = useCallback(() => {
    setQueue((prev) => (queueIndex < 0 || queueIndex >= prev.length ? prev : prev.slice(0, queueIndex + 1)));
    pushToast('Cleared upcoming queue', 'info');
  }, [pushToast, queueIndex]);

  // Library operations
  const isLiked = useCallback((trackId: string) => likedTracks.some((t) => t.id === trackId), [likedTracks]);

  const toggleLike = useCallback(
    (track: Track) => {
      setLikedTracks((prev) => {
        if (prev.some((t) => t.id === track.id)) {
          pushToast('Removed from Liked Songs', 'info');
          return prev.filter((t) => t.id !== track.id);
        }
        pushToast('Saved to Liked Songs', 'success');
        return [{ ...track, addedAt: Date.now() }, ...prev];
      });
    },
    [pushToast],
  );

  const isArtistFollowed = useCallback(
    (name: string) => followedArtists.some((a) => a.name.toLowerCase() === name.toLowerCase()),
    [followedArtists],
  );

  const toggleFollowArtist = useCallback(
    (name: string, thumbnail = '') => {
      const clean = name.trim();
      if (!clean || clean === 'Unknown Artist') return;
      setFollowedArtists((prev) => {
        if (prev.some((a) => a.name.toLowerCase() === clean.toLowerCase())) {
          pushToast(`Unfollowed ${clean}`, 'info');
          return prev.filter((a) => a.name.toLowerCase() !== clean.toLowerCase());
        }
        pushToast(`Following ${clean}`, 'success');
        return [{ name: clean, thumbnail, followedAt: Date.now() }, ...prev];
      });
    },
    [pushToast],
  );

  const createPlaylist = useCallback(
    (name: string, description?: string) => {
      const now = Date.now();
      const pl: Playlist = {
        id: createId('pl'),
        name: name.trim() || 'Untitled Playlist',
        description: description?.trim() || '',
        tracks: [],
        createdAt: now,
        updatedAt: now,
      };
      setPlaylists((prev) => [pl, ...prev]);
      pushToast(`Created "${pl.name}"`, 'success');
      return pl;
    },
    [pushToast],
  );

  const renamePlaylist = useCallback(
    (playlistId: string, name: string) => {
      const clean = name.trim();
      if (!clean) return;
      setPlaylists((prev) =>
        prev.map((pl) => (pl.id === playlistId ? { ...pl, name: clean, updatedAt: Date.now() } : pl)),
      );
      pushToast('Playlist renamed', 'success');
    },
    [pushToast],
  );

  const deletePlaylist = useCallback(
    (playlistId: string) => {
      setPlaylists((prev) => prev.filter((pl) => pl.id !== playlistId));
      pushToast('Playlist deleted', 'info');
    },
    [pushToast],
  );

  const addTrackToPlaylist = useCallback(
    (playlistId: string, track: Track) => {
      setPlaylists((prev) =>
        prev.map((pl) => {
          if (pl.id !== playlistId) return pl;
          if (pl.tracks.some((t) => t.id === track.id)) {
            pushToast(`Already in "${pl.name}"`, 'info');
            return pl;
          }
          pushToast(`Added to "${pl.name}"`, 'success');
          return {
            ...pl,
            thumbnail: pl.thumbnail || track.thumbnail,
            tracks: [...pl.tracks, { ...track, addedAt: Date.now() }],
            updatedAt: Date.now(),
          };
        }),
      );
    },
    [pushToast],
  );

  const removeTrackFromPlaylist = useCallback((playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const tracks = pl.tracks.filter((t) => t.id !== trackId);
        return { ...pl, tracks, thumbnail: tracks[0]?.thumbnail || '', updatedAt: Date.now() };
      }),
    );
  }, []);

  const saveImportedPlaylist = useCallback(
    (playlist: Playlist) => {
      setPlaylists((prev) => [playlist, ...prev]);
      pushToast(`Imported "${playlist.name}" (${playlist.tracks.length} tracks)`, 'success');
    },
    [pushToast],
  );

  const exportBackup = useCallback((): BackupPayload => {
    return {
      app: 'Sangeetifi',
      version: 2,
      exportedAt: new Date().toISOString(),
      likedTracks,
      playlists,
      followedArtists,
      searchHistory,
    };
  }, [likedTracks, playlists, followedArtists, searchHistory]);

  const importBackup = useCallback(
    (payload: BackupPayload) => {
      if (!payload || payload.app !== 'Sangeetifi') {
        pushToast('Invalid Sangeetifi backup file', 'error');
        return;
      }
      if (Array.isArray(payload.likedTracks)) setLikedTracks(payload.likedTracks);
      if (Array.isArray(payload.playlists)) setPlaylists(payload.playlists);
      if (Array.isArray(payload.followedArtists)) setFollowedArtists(payload.followedArtists);
      if (Array.isArray(payload.searchHistory)) setSearchHistory(payload.searchHistory.slice(0, 12));
      pushToast('Library restored!', 'success');
    },
    [pushToast],
  );

  const addSearchHistory = useCallback((query: string) => {
    const clean = query.trim();
    if (!clean) return;
    setSearchHistory((prev) =>
      [clean, ...prev.filter((q) => q.toLowerCase() !== clean.toLowerCase())].slice(0, 12),
    );
  }, []);

  const removeSearchHistory = useCallback((query: string) => {
    setSearchHistory((prev) => prev.filter((q) => q !== query));
  }, []);

  const clearSearchHistory = useCallback(() => setSearchHistory([]), []);

  const value: PlayerContextValue = {
    currentTrack,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    bufferedEnd,
    quality,
    streamInfo,
    ambientColor,
    volume,
    isMuted,
    playbackRate,
    shuffle,
    repeat,
    autoplay,
    crossfadeEnabled,
    crossfadeSeconds,
    eq,
    sleepTimer,
    outputDeviceLabel,
    queue,
    queueIndex,
    likedTracks,
    playlists,
    recentlyPlayed,
    searchHistory,
    followedArtists,
    podcastProgress,
    toasts,
    health,
    canInstallPwa: Boolean(deferredPrompt),
    isStandalone,
    nowPlayingOpen,
    setNowPlayingOpen,
    activeNowPlayingTab,
    setActiveNowPlayingTab,
    mediaMode,
    setMediaMode,
    playTrack,
    playQueue,
    prefetchTrack,
    togglePlay,
    playNext,
    playPrevious,
    seek,
    skipBy,
    setQuality,
    setVolume,
    toggleMute,
    setPlaybackRate,
    toggleShuffle,
    cycleRepeat,
    toggleAutoplay,
    setCrossfadeEnabled,
    setCrossfadeSeconds,
    toggleEq,
    setEqPreset,
    setEqBand,
    toggleBassBoost,
    toggleVocalClarity,
    setSleepTimerDuration,
    setSleepTimerEndOfTrack,
    cancelSleepTimer,
    pickAudioOutputDevice,
    queueNext,
    addToQueue,
    removeFromQueue,
    reorderQueue,
    clearUpcomingQueue,
    isLiked,
    toggleLike,
    isArtistFollowed,
    toggleFollowArtist,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    saveImportedPlaylist,
    exportBackup,
    importBackup,
    addSearchHistory,
    removeSearchHistory,
    clearSearchHistory,
    pushToast,
    dismissToast,
    installPwa,
    refreshHealth,
    updateApiBase,
  };

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
};

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used within PlayerProvider');
  return ctx;
}
