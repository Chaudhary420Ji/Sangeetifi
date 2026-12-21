import React, { useRef, useState } from 'react';
import {
  Bluetooth,
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Moon,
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
  Volume2,
  VolumeX,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { formatTime } from '../utils/format';
import { AudioVisualizer } from './AudioVisualizer';
import { RangeSlider } from './RangeSlider';

interface PlayerBarProps {
  onOpenSleepTimer: () => void;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({ onOpenSleepTimer }) => {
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
    eq,
    streamInfo,
    setNowPlayingOpen,
    setActiveNowPlayingTab,
    togglePlay,
    playNext,
    playPrevious,
    seek,
    skipBy,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    isLiked,
    toggleLike,
    pickAudioOutputDevice,
  } = usePlayer();

  const [dragSeek, setDragSeek] = useState<number | null>(null);
  const swipeStartXRef = useRef<number | null>(null);

  if (!currentTrack) return null;

  const isPodcast = currentTrack.kind === 'podcast';
  const liked = isLiked(currentTrack.id);
  const shownTime = dragSeek !== null ? dragSeek : currentTime;
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const openTab = (tab: 'artwork' | 'lyrics' | 'queue' | 'audio') => {
    setActiveNowPlayingTab(tab);
    setNowPlayingOpen(true);
  };

  // Mobile swipe left/right on mini-player to skip tracks
  const handleTouchStart = (e: React.TouchEvent) => {
    swipeStartXRef.current = e.touches[0].clientX;
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (swipeStartXRef.current === null) return;
    const dx = e.changedTouches[0].clientX - swipeStartXRef.current;
    swipeStartXRef.current = null;
    if (dx < -55) playNext();
    else if (dx > 55) playPrevious();
  };

  return (
    <>
      {/* Mobile floating glass mini-player with yellow glow & swipe-to-skip */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="fixed bottom-[calc(4.4rem+env(safe-area-inset-bottom,0px))] left-3 right-3 z-30 md:hidden"
      >
        <div className="sg-glass-gold relative overflow-hidden rounded-2xl">
          <div className="h-[2.5px] w-full bg-white/10">
            <div
              className="h-full bg-gradient-to-r from-[#F59E0B] via-[#FACC15] to-[#FFE047] transition-[width] duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="flex items-center gap-2.5 p-2">
            <button
              type="button"
              onClick={() => openTab('artwork')}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              aria-label="Expand Now Playing"
            >
              <img
                src={currentTrack.thumbnail}
                alt=""
                className="h-11 w-11 shrink-0 rounded-xl bg-[#111113] object-cover ring-1 ring-[#FACC15]/25"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white">{currentTrack.title}</p>
                <p className="truncate text-xs text-[#A1A1AA]">
                  {isPodcast ? currentTrack.showName || currentTrack.artist : currentTrack.artist}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => toggleLike(currentTrack)}
              aria-label={liked ? 'Unlike' : 'Like'}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                liked ? 'text-[#FACC15]' : 'text-[#A1A1AA]'
              }`}
            >
              <Heart className={`h-4 w-4 ${liked ? 'fill-[#FACC15]' : ''}`} />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="sg-glow-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
            >
              {isBuffering ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px] fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={isPodcast ? () => skipBy(30) : playNext}
              aria-label={isPodcast ? 'Forward 30 seconds' : 'Next track'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
            >
              {isPodcast ? <RotateCw className="h-4 w-4" /> : <SkipForward className="h-4 w-4 fill-current" />}
            </button>
          </div>
        </div>
      </div>

      {/* Desktop / Tablet full-width bottom player bar */}
      <div className="sg-player-surface fixed bottom-0 left-0 right-0 z-30 hidden border-t border-[#FACC15]/22 px-5 py-2.5 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)] md:items-center md:gap-6">
        {/* Left: Track meta */}
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => openTab('artwork')}
            aria-label="Expand Now Playing"
            className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-[#111113] ring-1 ring-[#FACC15]/25"
          >
            <img src={currentTrack.thumbnail} alt="" className="h-full w-full object-cover" />
            <span className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 transition group-hover:opacity-100">
              <Maximize2 className="h-4 w-4 text-[#FACC15]" />
            </span>
          </button>
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => openTab('artwork')}
              className="block max-w-full truncate text-left text-sm font-bold text-white transition hover:text-[#FACC15]"
            >
              {currentTrack.title}
            </button>
            <div className="flex items-center gap-2">
              <p className="truncate text-xs text-[#A1A1AA]">
                {isPodcast ? currentTrack.showName || currentTrack.artist : currentTrack.artist}
              </p>
              {isPlaying && (
                <AudioVisualizer isPlaying={isPlaying} barCount={5} height={10} className="w-6 shrink-0" />
              )}
            </div>
            {streamInfo && (
              <span className="mt-0.5 inline-block text-[9px] font-bold uppercase tracking-wider text-[#FACC15]/85">
                {streamInfo.qualityLabel}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => toggleLike(currentTrack)}
            aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
            className={`ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition hover:bg-white/10 ${
              liked ? 'text-[#FACC15]' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            <Heart className={`h-4 w-4 ${liked ? 'fill-[#FACC15]' : ''}`} />
          </button>
        </div>

        {/* Center: Controls & seek bar */}
        <div className="flex flex-col items-center gap-1">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={isPodcast ? () => skipBy(-15) : toggleShuffle}
              aria-label={isPodcast ? 'Rewind 15 seconds' : 'Toggle shuffle'}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                !isPodcast && shuffle ? 'text-[#FACC15]' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              {isPodcast ? <RotateCcw className="h-4 w-4" /> : <Shuffle className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={playPrevious}
              aria-label="Previous track"
              className="flex h-8 w-8 items-center justify-center rounded-full text-white transition hover:bg-white/10"
            >
              <SkipBack className="h-4 w-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="sg-glow-btn flex h-10 w-10 items-center justify-center rounded-full"
            >
              {isBuffering ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px] fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={playNext}
              aria-label="Next track"
              className="flex h-8 w-8 items-center justify-center rounded-full text-white transition hover:bg-white/10"
            >
              <SkipForward className="h-4 w-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={isPodcast ? () => skipBy(30) : cycleRepeat}
              aria-label={isPodcast ? 'Forward 30 seconds' : `Repeat mode: ${repeat}`}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                !isPodcast && repeat !== 'off' ? 'text-[#FACC15]' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              {isPodcast ? (
                <RotateCw className="h-4 w-4" />
              ) : repeat === 'one' ? (
                <Repeat1 className="h-4 w-4" />
              ) : (
                <Repeat className="h-4 w-4" />
              )}
            </button>
          </div>

          <div className="flex w-full max-w-xl items-center gap-2.5">
            <span className="w-10 text-right text-[11px] tabular-nums text-[#A1A1AA]">
              {formatTime(shownTime)}
            </span>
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
            <span className="w-10 text-[11px] tabular-nums text-[#A1A1AA]">
              {duration > 0 ? formatTime(duration) : '--:--'}
            </span>
          </div>
        </div>

        {/* Right: Lyrics, Queue, EQ, Device, Sleep, Volume */}
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => openTab('lyrics')}
            aria-label="Open synced lyrics (L)"
            title="Lyrics (L)"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#A1A1AA] transition hover:bg-white/10 hover:text-[#FACC15]"
          >
            <Mic2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => openTab('queue')}
            aria-label="Open queue"
            title="Up Next"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#A1A1AA] transition hover:bg-white/10 hover:text-white"
          >
            <ListMusic className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => openTab('audio')}
            aria-label="Open equalizer and audio settings"
            title="10-Band EQ & Crossfade"
            className={`flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-white/10 ${
              eq.enabled || eq.bassBoost || eq.vocalClarity
                ? 'text-[#FACC15]'
                : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => pickAudioOutputDevice()}
            aria-label="Select audio output device"
            title="Audio Output / Bluetooth"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#A1A1AA] transition hover:bg-white/10 hover:text-[#FACC15]"
          >
            <Bluetooth className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onOpenSleepTimer}
            aria-label="Sleep timer"
            title="Sleep Timer"
            className={`flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-white/10 ${
              sleepTimer.mode !== 'off' ? 'text-[#FACC15]' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            <Moon className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
            className="ml-1 flex h-8 w-8 items-center justify-center rounded-full text-[#A1A1AA] transition hover:text-white"
          >
            {isMuted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <div className="hidden w-20 lg:block">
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
    </>
  );
};
