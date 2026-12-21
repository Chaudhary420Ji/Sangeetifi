import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Music2 } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { usePlayer } from '../context/PlayerContext';
import { fetchLyrics } from '../services/api';
import type { LyricsResponse } from '../types';
import { findActiveLyricIndex, parseLrc } from '../utils/lrc';

/**
 * True Spotify-style synced lyrics powered by a 60fps requestAnimationFrame loop
 * tied directly to audioEngine.getCurrentTime() for frame-accurate highlighting.
 */
export const LyricsPanel: React.FC = () => {
  const { currentTrack, isPlaying, seek } = usePlayer();
  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [userScrolling, setUserScrolling] = useState(false);

  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const scrollTimeoutRef = useRef<number | null>(null);
  const lastIndexRef = useRef(-1);

  useEffect(() => {
    if (!currentTrack) {
      setLyrics(null);
      setActiveIndex(-1);
      lastIndexRef.current = -1;
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setLyrics(null);
    setActiveIndex(-1);
    lastIndexRef.current = -1;

    fetchLyrics(currentTrack, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setLyrics(res);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLyrics({ syncedLyrics: null, plainLyrics: null, source: 'none' });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [currentTrack?.id]);

  const syncedLines = useMemo(
    () => (lyrics?.syncedLyrics ? parseLrc(lyrics.syncedLyrics) : []),
    [lyrics?.syncedLyrics],
  );

  // High-precision rAF clock synced directly against HTMLAudioElement.currentTime
  useEffect(() => {
    if (syncedLines.length === 0) return;

    let rafId = 0;
    const syncFrame = () => {
      const t = audioEngine.getCurrentTime();
      const idx = findActiveLyricIndex(syncedLines, t);
      if (idx !== lastIndexRef.current) {
        lastIndexRef.current = idx;
        setActiveIndex(idx);
      }
      if (isPlaying) {
        rafId = requestAnimationFrame(syncFrame);
      }
    };

    syncFrame();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [syncedLines, isPlaying, currentTrack?.id]);

  // Smooth auto-center active line
  useEffect(() => {
    if (userScrolling || activeIndex < 0 || !activeLineRef.current) return;
    activeLineRef.current.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [activeIndex, userScrolling]);

  const handleManualScroll = () => {
    setUserScrolling(true);
    if (scrollTimeoutRef.current !== null) window.clearTimeout(scrollTimeoutRef.current);
    scrollTimeoutRef.current = window.setTimeout(() => setUserScrolling(false), 3200);
  };

  if (!currentTrack) {
    return (
      <div className="flex h-full flex-col items-center justify-center py-12 text-center text-[#A1A1AA]">
        <Music2 className="mb-3 h-10 w-10 text-[#FACC15]/50" />
        <p className="text-sm font-medium">Play a song to view synced lyrics</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex h-full flex-col items-center justify-center py-12 text-[#A1A1AA]">
        <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#FACC15]" />
        <p className="text-sm">Syncing lyrics…</p>
      </div>
    );
  }

  if (syncedLines.length > 0) {
    return (
      <div
        onWheel={handleManualScroll}
        onTouchMove={handleManualScroll}
        className="flex h-full flex-col gap-3.5 overflow-y-auto px-3 py-10 sg-scroll"
      >
        <p className="mb-2 text-center text-[10px] font-bold uppercase tracking-[0.22em] text-[#FACC15]/80">
          Tap any line to jump
        </p>
        {syncedLines.map((line, idx) => {
          const isActive = idx === activeIndex;
          const dist = Math.abs(idx - activeIndex);
          const isPast = idx < activeIndex;
          return (
            <button
              key={`${line.time}-${idx}`}
              ref={isActive ? activeLineRef : undefined}
              type="button"
              onClick={() => {
                setUserScrolling(false);
                lastIndexRef.current = idx;
                setActiveIndex(idx);
                seek(line.time);
              }}
              className={`w-full origin-center rounded-2xl px-4 py-2 text-left transition-all duration-300 ease-out focus-visible:outline-2 focus-visible:outline-[#FACC15] sm:text-center ${
                isActive
                  ? 'scale-[1.04] bg-[#FACC15]/10 font-display text-2xl font-extrabold text-[#FFE047] drop-shadow-[0_0_22px_rgba(250,204,21,0.42)] sm:text-[1.75rem]'
                  : isPast
                    ? 'text-lg font-semibold text-white/40 hover:text-white/85 sm:text-xl'
                    : dist === 1
                      ? 'text-lg font-semibold text-white/75 hover:text-white sm:text-xl'
                      : 'text-base font-medium text-white/45 blur-[0.45px] hover:text-white/90 hover:blur-none sm:text-lg'
              }`}
              style={{ willChange: 'transform, opacity' }}
            >
              {line.text}
            </button>
          );
        })}
        <div className="h-24 shrink-0" />
      </div>
    );
  }

  if (lyrics?.plainLyrics) {
    return (
      <div className="h-full overflow-y-auto px-4 py-8 sg-scroll">
        <p className="mb-4 text-center text-[10px] font-bold uppercase tracking-[0.22em] text-[#A1A1AA]">
          Lyrics
        </p>
        <pre className="whitespace-pre-wrap text-center font-sans text-lg font-medium leading-relaxed text-white/85">
          {lyrics.plainLyrics}
        </pre>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col items-center justify-center py-12 text-center">
      <Music2 className="mb-3 h-10 w-10 text-[#A1A1AA]/50" />
      <p className="text-sm font-semibold text-white">No lyrics available</p>
      <p className="mt-1 max-w-xs text-xs text-[#A1A1AA]">
        Instrumental or uncatalogued release for “{currentTrack.title}”.
      </p>
    </div>
  );
};
