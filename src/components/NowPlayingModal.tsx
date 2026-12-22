import React, { useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  ChevronDown,
  Film,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Moon,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { PODCAST_SPEEDS } from '../audio/eqPresets';
import { usePlayer } from '../context/PlayerContext';
import { getVideoStreamUrl } from '../services/api';
import { formatTime } from '../utils/format';
import { AudioControlsPanel } from './AudioControlsPanel';
import { AudioVisualizer } from './AudioVisualizer';
import { LyricsPanel } from './LyricsPanel';
import { QueuePanel } from './QueuePanel';
import { RangeSlider } from './RangeSlider';

interface NowPlayingModalProps {
  onOpenSleepTimer: () => void;
  onAddToPlaylist: () => void;
}

export const NowPlayingModal: React.FC<NowPlayingModalProps> = ({
  onOpenSleepTimer,
  onAddToPlaylist,
}) => {
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    bufferedEnd,
    volume,
    isMuted,
    shuffle,
    repeat,
    sleepTimer,
    playbackRate,
    streamInfo,
    ambientColor,
    outputDeviceLabel,
    nowPlayingOpen,
    setNowPlayingOpen,
    activeNowPlayingTab,
    setActiveNowPlayingTab,
    mediaMode,
    setMediaMode,
    togglePlay,
    playNext,
    playPrevious,
    seek,
    skipBy,
    setVolume,
    toggleMute,
    setPlaybackRate,
    toggleShuffle,
    cycleRepeat,
    isLiked,
    toggleLike,
    isArtistFollowed,
    toggleFollowArtist,
    pickAudioOutputDevice,
    pushToast,
  } = usePlayer();

  const [dragSeek, setDragSeek] = useState<number | null>(null);
  const [videoStatus, setVideoStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [videoErrorMsg, setVideoErrorMsg] = useState<string>('');
  const [videoRetry, setVideoRetry] = useState(0);
  const [sheetOffsetY, setSheetOffsetY] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const swipeStartYRef = useRef<number | null>(null);
  const videoTimeoutRef = useRef<number | null>(null);

  const isPodcast = currentTrack?.kind === 'podcast';

  const clearVideoTimeout = () => {
    if (videoTimeoutRef.current !== null) {
      window.clearTimeout(videoTimeoutRef.current);
      videoTimeoutRef.current = null;
    }
  };

  // Abort & release pending <video> range requests cleanly when leaving video mode or switching tracks
  const releaseVideoElement = () => {
    clearVideoTimeout();
    const vid = videoRef.current;
    if (vid) {
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
    }
  };

  useEffect(() => {
    if (!nowPlayingOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNowPlayingOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nowPlayingOpen, setNowPlayingOpen]);

  // Reset & clean up video whenever track changes, video mode closes, or modal collapses
  useEffect(() => {
    setVideoStatus('loading');
    setVideoErrorMsg('');
    if (!nowPlayingOpen || mediaMode !== 'video' || isPodcast) {
      releaseVideoElement();
      return;
    }
    return () => releaseVideoElement();
  }, [currentTrack?.id, mediaMode, nowPlayingOpen, isPodcast, videoRetry]);

  // Start a generous stall/load timeout while video buffers so the UI never freezes
  useEffect(() => {
    if (!nowPlayingOpen || mediaMode !== 'video' || isPodcast || videoStatus !== 'loading') {
      clearVideoTimeout();
      return;
    }
    videoTimeoutRef.current = window.setTimeout(() => {
      setVideoStatus('error');
      setVideoErrorMsg('Video is taking too long to load.');
      releaseVideoElement();
      pushToast('Video timed out — tap Retry or continue in Song mode', 'warning');
    }, 22_000);
    return () => clearVideoTimeout();
  }, [nowPlayingOpen, mediaMode, isPodcast, videoStatus, currentTrack?.id, videoRetry, pushToast]);

  // Sync <video> seamlessly with the exact audio timestamp when switching Song <-> Video
  useEffect(() => {
    const vid = videoRef.current;
    if (!nowPlayingOpen || mediaMode !== 'video' || !currentTrack || !vid || isPodcast || videoStatus === 'error') {
      return;
    }

    const targetTime = audioEngine.getCurrentTime();
    const syncTime = () => {
      if (Math.abs(vid.currentTime - targetTime) > 0.6) {
        vid.currentTime = Math.min(targetTime, vid.duration || targetTime);
      }
      if (isPlaying) vid.play().catch(() => {});
      else vid.pause();
    };

    if (vid.readyState >= 1) syncTime();
    else vid.addEventListener('loadedmetadata', syncTime, { once: true });

    vid.muted = true;
    vid.playbackRate = playbackRate;
  }, [nowPlayingOpen, mediaMode, currentTrack?.id, isPlaying, playbackRate, isPodcast, videoStatus, videoRetry]);

  // Drift-correction while playing Video mode
  useEffect(() => {
    const vid = videoRef.current;
    if (!nowPlayingOpen || mediaMode !== 'video' || !vid || isPodcast || videoStatus !== 'ready') return;
    const driftId = window.setInterval(() => {
      const audioT = audioEngine.getCurrentTime();
      if (Math.abs(vid.currentTime - audioT) > 0.8) {
        vid.currentTime = audioT;
      }
      if (isPlaying && vid.paused) vid.play().catch(() => {});
      if (!isPlaying && !vid.paused) vid.pause();
    }, 1000);
    return () => window.clearInterval(driftId);
  }, [nowPlayingOpen, mediaMode, isPlaying, isPodcast, videoStatus]);

  // Swipe-down gesture on mobile header to collapse sheet
  const onHandleTouchStart = (e: React.TouchEvent) => {
    swipeStartYRef.current = e.touches[0].clientY;
  };
  const onHandleTouchMove = (e: React.TouchEvent) => {
    if (swipeStartYRef.current === null) return;
    const dy = Math.max(0, e.touches[0].clientY - swipeStartYRef.current);
    setSheetOffsetY(dy);
  };
  const onHandleTouchEnd = () => {
    if (sheetOffsetY > 95) {
      setNowPlayingOpen(false);
    }
    setSheetOffsetY(0);
    swipeStartYRef.current = null;
  };

  if (!nowPlayingOpen || !currentTrack) return null;

  const liked = isLiked(currentTrack.id);
  const followed = isArtistFollowed(currentTrack.artist);
  const shownTime = dragSeek !== null ? dragSeek : currentTime;

  const tabs: Array<{ id: 'artwork' | 'lyrics' | 'queue' | 'audio'; label: string; icon: React.ReactNode }> = [
    { id: 'artwork', label: 'Player', icon: <Play className="h-3.5 w-3.5" /> },
    { id: 'lyrics', label: 'Lyrics', icon: <Mic2 className="h-3.5 w-3.5" /> },
    { id: 'queue', label: 'Up Next', icon: <ListMusic className="h-3.5 w-3.5" /> },
    { id: 'audio', label: 'Audio', icon: <SlidersHorizontal className="h-3.5 w-3.5" /> },
  ];

  return (
    <div
      role="dialog"
      aria-label="Now Playing"
      className="sg-sheet-enter fixed inset-0 z-50 flex flex-col bg-[#111113] pt-safe pb-safe"
      style={{
        transform: sheetOffsetY > 0 ? `translate3d(0, ${sheetOffsetY}px, 0)` : undefined,
        transition: sheetOffsetY === 0 ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
      }}
    >
      {/* Dynamic Dominant-Color + Warm Gold Animated Mesh Backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="sg-mesh-orb absolute -left-24 -top-24 h-[60vh] w-[60vw] rounded-full opacity-55 blur-[100px]"
          style={{ background: `radial-gradient(circle, ${ambientColor} 0%, transparent 70%)` }}
        />
        <div
          className="sg-mesh-orb absolute -bottom-24 -right-20 h-[55vh] w-[55vw] rounded-full opacity-35 blur-[110px]"
          style={{
            background: 'radial-gradient(circle, #FACC15 0%, #F59E0B 40%, transparent 75%)',
            animationDelay: '-8s',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#111113]/65 via-[#111113]/82 to-[#111113]/96" />
      </div>

      {/* Swipe-down Handle + Header */}
      <header
        onTouchStart={onHandleTouchStart}
        onTouchMove={onHandleTouchMove}
        onTouchEnd={onHandleTouchEnd}
        className="relative z-10 flex items-center justify-between px-4 py-3 sm:px-6"
      >
        <button
          type="button"
          onClick={() => setNowPlayingOpen(false)}
          aria-label="Collapse Now Playing"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-[#1A1A1F]/70 text-white backdrop-blur-md transition hover:border-[#FACC15]/40 hover:text-[#FACC15]"
        >
          <ChevronDown className="h-5 w-5" />
        </button>

        {/* Song | Video Switcher (hidden for Podcasts) */}
        {!isPodcast && activeNowPlayingTab === 'artwork' ? (
          <div className="inline-flex rounded-full border border-[#FACC15]/25 bg-[#1A1A1F]/80 p-1 backdrop-blur-md">
            <button
              type="button"
              onClick={() => setMediaMode('song')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-bold transition ${
                mediaMode === 'song'
                  ? 'bg-[#FACC15] text-[#111113]'
                  : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              <Music className="h-3 w-3" />
              Song
            </button>
            <button
              type="button"
              onClick={() => setMediaMode('video')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-bold transition ${
                mediaMode === 'video'
                  ? 'bg-[#FACC15] text-[#111113]'
                  : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              <Film className="h-3 w-3" />
              Video
            </button>
          </div>
        ) : (
          <div className="text-center">
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#FACC15]">
              {isPodcast ? 'Podcast Episode' : 'Now Playing'}
            </p>
            <p className="text-xs text-[#A1A1AA]">
              {streamInfo ? streamInfo.qualityLabel : 'Sangeetifi Hi-Fi'}
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={onOpenSleepTimer}
          aria-label="Open sleep timer"
          className={`flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold backdrop-blur-md transition ${
            sleepTimer.mode !== 'off'
              ? 'border-[#FACC15]/50 bg-[#FACC15]/20 text-[#FFE047]'
              : 'border-white/10 bg-[#1A1A1F]/70 text-white hover:border-[#FACC15]/40'
          }`}
        >
          <Moon className="h-4 w-4" />
          {sleepTimer.mode === 'duration' && (
            <span className="tabular-nums">{formatTime(sleepTimer.remainingSeconds ?? 0)}</span>
          )}
        </button>
      </header>

      {/* Main Content Stage */}
      <div className="relative z-10 mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col justify-center overflow-y-auto px-5 py-2 sg-scroll">
        {activeNowPlayingTab === 'artwork' && (
          <div className="flex flex-col items-center justify-center gap-4 py-1">
            {mediaMode === 'video' && !isPodcast ? (
              <div className="relative aspect-video w-full max-w-[min(36rem,68dvh)] overflow-hidden rounded-3xl border border-[#FACC15]/25 bg-black shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
                {videoStatus === 'error' ? (
                  <div className="relative flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                    <img
                      src={currentTrack.thumbnail}
                      alt=""
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 blur-md"
                    />
                    <p className="relative z-10 text-sm font-semibold text-white">
                      {videoErrorMsg || 'Video unavailable for this release'}
                    </p>
                    <div className="relative z-10 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setVideoStatus('loading');
                          setVideoErrorMsg('');
                          setVideoRetry((n) => n + 1);
                        }}
                        className="rounded-full bg-[#FACC15] px-4 py-1.5 text-xs font-bold text-[#111113] transition hover:bg-[#FFE047]"
                      >
                        Retry Video
                      </button>
                      <button
                        type="button"
                        onClick={() => setMediaMode('song')}
                        className="rounded-full border border-white/20 bg-[#1A1A1F]/90 px-4 py-1.5 text-xs font-semibold text-white hover:border-[#FACC15]/50"
                      >
                        Back to Song
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <video
                      key={`${currentTrack.id}-${videoRetry}`}
                      ref={videoRef}
                      src={getVideoStreamUrl(currentTrack.id)}
                      poster={currentTrack.thumbnail}
                      preload="metadata"
                      playsInline
                      muted
                      className="h-full w-full object-contain"
                      onCanPlay={() => {
                        clearVideoTimeout();
                        setVideoStatus('ready');
                      }}
                      onPlaying={() => {
                        clearVideoTimeout();
                        setVideoStatus('ready');
                      }}
                      onWaiting={() => {
                        if (videoStatus === 'ready') setVideoStatus('loading');
                      }}
                      onError={() => {
                        clearVideoTimeout();
                        setVideoStatus('error');
                        setVideoErrorMsg('Video could not be loaded for this track.');
                        pushToast('Video unavailable — continuing in audio mode', 'warning');
                      }}
                    />
                    {videoStatus === 'loading' && (
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/45 backdrop-blur-xs">
                        <Loader2 className="h-8 w-8 animate-spin text-[#FACC15]" />
                        <span className="text-xs font-semibold text-white/90">Loading video…</span>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="relative flex flex-col items-center gap-3">
                <div
                  className={`relative aspect-square w-full max-w-[min(18rem,35dvh)] overflow-hidden rounded-[1.75rem] bg-[#1A1A1F] ring-1 ring-[#FACC15]/25 transition-transform duration-500 ease-out sm:max-w-[min(21.5rem,38dvh)] ${
                    isPlaying
                      ? 'scale-100 shadow-[0_28px_80px_rgba(0,0,0,0.85),0_0_48px_rgba(250,204,21,0.18)]'
                      : 'scale-[0.95] shadow-[0_18px_50px_rgba(0,0,0,0.75)]'
                  }`}
                >
                  <img
                    src={currentTrack.thumbnail}
                    alt={currentTrack.title}
                    className="h-full w-full object-cover"
                  />
                  {isBuffering && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-xs">
                      <Loader2 className="h-9 w-9 animate-spin text-[#FACC15]" />
                    </div>
                  )}
                </div>

                {/* Live 60fps audio-reactive frequency bar beneath artwork */}
                <AudioVisualizer isPlaying={isPlaying} barCount={28} height={24} className="w-56 sm:w-64" />
              </div>
            )}

            {/* Track Meta + Actions */}
            <div className="flex w-full max-w-md items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display truncate text-xl font-extrabold text-white sm:text-2xl">
                  {currentTrack.title}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-medium text-[#A1A1AA]">
                    {isPodcast ? currentTrack.showName || currentTrack.artist : currentTrack.artist}
                  </p>
                  <button
                    type="button"
                    onClick={() => toggleFollowArtist(currentTrack.artist, currentTrack.thumbnail)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold transition ${
                      followed
                        ? 'bg-[#FACC15] text-[#111113]'
                        : 'border border-white/15 bg-white/5 text-white hover:border-[#FACC15]/50'
                    }`}
                  >
                    <UserPlus className="h-2.5 w-2.5" />
                    {followed ? 'Following' : 'Follow'}
                  </button>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => toggleLike(currentTrack)}
                  aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                  className={`flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-white/10 ${
                    liked ? 'text-[#FACC15]' : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Heart className={`h-5 w-5 ${liked ? 'fill-[#FACC15]' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={onAddToPlaylist}
                  aria-label="Add to playlist"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[#A1A1AA] transition hover:bg-white/10 hover:text-white"
                >
                  <ListMusic className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Quick Codec & Output Device Badges */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              {streamInfo && (
                <span className="rounded-full border border-[#FACC15]/30 bg-[#FACC15]/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#FFE047]">
                  {streamInfo.qualityLabel}
                </span>
              )}
              <button
                type="button"
                onClick={() => pickAudioOutputDevice()}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#1A1A1F]/80 px-2.5 py-0.5 text-[10px] font-semibold text-[#A1A1AA] hover:border-[#FACC15]/40 hover:text-white"
              >
                <Bluetooth className="h-3 w-3 text-[#FACC15]" />
                {outputDeviceLabel}
              </button>
            </div>
          </div>
        )}

        {activeNowPlayingTab === 'lyrics' && <LyricsPanel />}
        {activeNowPlayingTab === 'queue' && <QueuePanel />}
        {activeNowPlayingTab === 'audio' && <AudioControlsPanel onOpenSleepTimer={onOpenSleepTimer} />}
      </div>

      {/* Persistent Transport Footer */}
      <footer className="relative z-10 mx-auto w-full max-w-2xl px-5 pb-4 pt-2">
        {/* Seek Bar */}
        <div className="space-y-0.5">
          <RangeSlider
            label="Seek playback position"
            min={0}
            max={duration || 100}
            step={0.5}
            value={shownTime}
            bufferedValue={bufferedEnd}
            valueText={`${formatTime(shownTime)} of ${formatTime(duration)}`}
            onChange={(v) => setDragSeek(v)}
            onCommit={(v) => {
              seek(v);
              setDragSeek(null);
            }}
          />
          <div className="flex justify-between text-[11px] font-semibold tabular-nums text-[#A1A1AA]">
            <span>{formatTime(shownTime)}</span>
            <span>{duration > 0 ? formatTime(duration) : '--:--'}</span>
          </div>
        </div>

        {/* Transport Controls (Podcast mode adds 15s back / 30s forward + speed pills!) */}
        <div className="mt-2 flex items-center justify-between">
          {isPodcast ? (
            <button
              type="button"
              onClick={() => {
                const idx = PODCAST_SPEEDS.indexOf(playbackRate as (typeof PODCAST_SPEEDS)[number]);
                const next = PODCAST_SPEEDS[(idx + 1) % PODCAST_SPEEDS.length];
                setPlaybackRate(next);
              }}
              className="rounded-full border border-[#FACC15]/35 bg-[#FACC15]/10 px-2.5 py-1 text-xs font-bold text-[#FFE047]"
            >
              {playbackRate}x
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Toggle shuffle"
              aria-pressed={shuffle}
              className={`flex h-10 w-10 items-center justify-center rounded-full transition ${
                shuffle ? 'bg-[#FACC15]/18 text-[#FACC15]' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              <Shuffle className="h-5 w-5" />
            </button>
          )}

          {isPodcast ? (
            <button
              type="button"
              onClick={() => skipBy(-15)}
              aria-label="Rewind 15 seconds"
              className="flex h-12 w-12 flex-col items-center justify-center rounded-full text-white hover:bg-white/10"
            >
              <RotateCcw className="h-5 w-5" />
              <span className="text-[9px] font-bold">15</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={playPrevious}
              aria-label="Previous track"
              className="flex h-12 w-12 items-center justify-center rounded-full text-white transition hover:bg-white/10"
            >
              <SkipBack className="h-6 w-6 fill-current" />
            </button>
          )}

          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="sg-glow-btn flex h-16 w-16 items-center justify-center rounded-full"
          >
            {isBuffering ? (
              <Loader2 className="h-7 w-7 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-7 w-7 fill-current" />
            ) : (
              <Play className="h-7 w-7 translate-x-[2px] fill-current" />
            )}
          </button>

          {isPodcast ? (
            <button
              type="button"
              onClick={() => skipBy(30)}
              aria-label="Forward 30 seconds"
              className="flex h-12 w-12 flex-col items-center justify-center rounded-full text-white hover:bg-white/10"
            >
              <RotateCw className="h-5 w-5" />
              <span className="text-[9px] font-bold">30</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={playNext}
              aria-label="Next track"
              className="flex h-12 w-12 items-center justify-center rounded-full text-white transition hover:bg-white/10"
            >
              <SkipForward className="h-6 w-6 fill-current" />
            </button>
          )}

          <button
            type="button"
            onClick={cycleRepeat}
            aria-label={`Repeat mode: ${repeat}`}
            className={`flex h-10 w-10 items-center justify-center rounded-full transition ${
              repeat !== 'off' ? 'bg-[#FACC15]/18 text-[#FACC15]' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            {repeat === 'one' ? <Repeat1 className="h-5 w-5" /> : <Repeat className="h-5 w-5" />}
          </button>
        </div>

        {/* Bottom Quick Pills for Lyrics / Up Next / Audio */}
        <div className="mt-4 flex items-center justify-between gap-2">
          <div className="flex flex-1 rounded-full border border-white/10 bg-[#1A1A1F]/80 p-1 backdrop-blur-md">
            {tabs.map((tab) => {
              const active = activeNowPlayingTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveNowPlayingTab(tab.id)}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-[11px] font-bold transition ${
                    active ? 'bg-[#FACC15] text-[#111113]' : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {tab.icon}
                  <span className="hidden xs:inline sm:inline">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="hidden items-center gap-2 sm:flex">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="text-[#A1A1AA] hover:text-white"
            >
              {isMuted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <div className="w-24">
              <RangeSlider
                label="Volume"
                min={0}
                max={1}
                step={0.01}
                value={isMuted ? 0 : volume}
                valueText={`${Math.round((isMuted ? 0 : volume) * 100)}%`}
                onChange={(v) => setVolume(v)}
              />
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
