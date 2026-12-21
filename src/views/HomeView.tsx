import React, { useEffect, useState } from 'react';
import {
  Disc3,
  Headphones,
  Play,
  Podcast,
  RefreshCw,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { TrackRow } from '../components/TrackRow';
import { usePlayer } from '../context/PlayerContext';
import { fetchHomeFeed } from '../services/api';
import type { CuratedPlaylist, HomeFeed, Track } from '../types';
import { formatTime } from '../utils/format';

interface HomeViewProps {
  onAddToPlaylist: (track: Track) => void;
  onQuickSearch: (query: string) => void;
  onOpenSettings: () => void;
}

const MOOD_CHIPS = [
  'Chill',
  'Late Night',
  'High Energy',
  'Workout',
  'Focus',
  'Romantic',
  'Road Trip',
  'Melancholic',
];

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export const HomeView: React.FC<HomeViewProps> = ({
  onAddToPlaylist,
  onQuickSearch,
  onOpenSettings,
}) => {
  const {
    recentlyPlayed,
    podcastProgress,
    playTrack,
    playQueue,
    prefetchTrack,
    currentTrack,
    isPlaying,
  } = usePlayer();

  const [filter, setFilter] = useState<'all' | 'music' | 'podcasts'>('all');
  const [feed, setFeed] = useState<HomeFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadFeed = async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchHomeFeed(signal);
      setFeed(data);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : 'Unable to reach streaming server');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    loadFeed(controller.signal);
    return () => controller.abort();
  }, []);

  const handlePlayCurated = (pl: CuratedPlaylist) => {
    if (pl.tracks.length > 0) playQueue(pl.tracks, 0);
  };

  const showMusic = filter === 'all' || filter === 'music';
  const showPodcasts = filter === 'all' || filter === 'podcasts';

  return (
    <div className="space-y-8 pb-8">
      {/* Greeting & Filter Pills */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#FACC15]">
              Sangeetifi Studio
            </p>
            <h1 className="font-display mt-1 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              {getGreeting()}
            </h1>
          </div>

          <div className="inline-flex rounded-full border border-[#FACC15]/25 bg-[#1A1A1F]/90 p-1">
            {(['all', 'music', 'podcasts'] as const).map((tab) => {
              const active = filter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`rounded-full px-4 py-1.5 text-xs font-bold capitalize transition ${
                    active
                      ? 'bg-[#FACC15] text-[#111113] shadow-[0_0_16px_rgba(250,204,21,0.3)]'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {tab}
                </button>
              );
            })}
          </div>
        </div>

        {showMusic && (
          <div className="flex gap-2 overflow-x-auto pb-1 sg-no-scrollbar md:flex-wrap md:overflow-visible">
            {MOOD_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => onQuickSearch(chip)}
                className="shrink-0 rounded-full border border-[#FACC15]/20 bg-[#1A1A1F] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:border-[#FACC15] hover:bg-[#FACC15] hover:text-[#111113]"
              >
                {chip}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Recently Played */}
      {recentlyPlayed.length > 0 && showMusic && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-white">Recently Played</h2>
            <span className="text-xs font-medium text-[#A1A1AA]">
              {recentlyPlayed.length} {recentlyPlayed.length === 1 ? 'item' : 'items'}
            </span>
          </div>
          <div className="flex gap-3.5 overflow-x-auto pb-2 sg-no-scrollbar">
            {recentlyPlayed.slice(0, 12).map((track) => {
              const active = currentTrack?.id === track.id;
              return (
                <button
                  key={track.id}
                  type="button"
                  onMouseEnter={() => prefetchTrack(track)}
                  onClick={() => playTrack(track, recentlyPlayed)}
                  className="sg-card group w-36 shrink-0 rounded-2xl p-2.5 text-left sm:w-44"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-[#111113]">
                    <img
                      src={track.thumbnail}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                    <span
                      className={`sg-glow-btn absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full transition ${
                        active && isPlaying
                          ? 'scale-100 opacity-100'
                          : 'translate-y-1 opacity-0 group-hover:translate-y-0 group-hover:opacity-100'
                      }`}
                    >
                      <Play className="h-4 w-4 translate-x-[1px] fill-current" />
                    </span>
                  </div>
                  <p className={`mt-2.5 truncate text-xs font-bold ${active ? 'text-[#FFE047]' : 'text-white'}`}>
                    {track.title}
                  </p>
                  <p className="truncate text-[11px] text-[#A1A1AA]">{track.artist}</p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Server Error State */}
      {!loading && error && (
        <section className="space-y-3 rounded-2xl border border-[#FACC15]/30 bg-[#1A1A1F] p-5">
          <div className="flex items-start gap-3">
            <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-[#FACC15]" />
            <div className="space-y-1">
              <h2 className="font-display text-base font-bold text-white">
                Streaming server offline
              </h2>
              <p className="text-xs leading-relaxed text-[#A1A1AA]">
                Start the local engine with <code className="rounded bg-[#111113] px-1.5 py-0.5 text-[#FACC15]">npm run dev:server</code> or update your server URL in Settings.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => loadFeed()}
              className="sg-glow-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="rounded-xl border border-white/10 bg-[#111113] px-4 py-2 text-xs font-semibold text-white hover:border-white/25"
            >
              Settings
            </button>
          </div>
        </section>
      )}

      {/* Shimmer Loading Skeletons */}
      {loading && (
        <section className="space-y-4" aria-label="Loading feed">
          <div className="sg-skeleton h-5 w-36 rounded-lg" />
          <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="sg-skeleton h-16 rounded-2xl" />
            ))}
          </div>
        </section>
      )}

      {/* Quick Picks (Official Tracks Only) */}
      {!loading && showMusic && feed && feed.quickPicks.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#FACC15]" />
              <h2 className="font-display text-lg font-bold text-white">Quick Picks</h2>
            </div>
            <button
              type="button"
              onClick={() => playQueue(feed.quickPicks, 0)}
              className="sg-glow-btn rounded-full px-4 py-1.5 text-xs font-bold"
            >
              Play All
            </button>
          </div>
          <div className="grid grid-cols-1 gap-1.5 lg:grid-cols-2">
            {feed.quickPicks.slice(0, 8).map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                contextQueue={feed.quickPicks}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        </section>
      )}

      {/* Made For You & Featured Curated Playlists */}
      {!loading && showMusic && feed && feed.featuredPlaylists.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Disc3 className="h-4 w-4 text-[#FACC15]" />
            <h2 className="font-display text-lg font-bold text-white">Made For You</h2>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {feed.featuredPlaylists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => handlePlayCurated(pl)}
                className="sg-card group flex flex-col overflow-hidden rounded-2xl text-left"
              >
                <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#111113]">
                  {pl.thumbnail && (
                    <img
                      src={pl.thumbnail}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#1A1A1F] via-transparent to-transparent" />
                  <span className="sg-glow-btn absolute bottom-3 right-3 flex h-11 w-11 items-center justify-center rounded-full">
                    <Play className="h-5 w-5 translate-x-[1px] fill-current" />
                  </span>
                </div>
                <div className="p-4">
                  <h3 className="font-display text-base font-bold text-white group-hover:text-[#FFE047]">
                    {pl.title}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#A1A1AA]">{pl.description}</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Podcasts Section with Resume Progress Bars */}
      {!loading && showPodcasts && feed && feed.podcasts && feed.podcasts.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Podcast className="h-4 w-4 text-[#FACC15]" />
              <h2 className="font-display text-lg font-bold text-white">Podcasts</h2>
            </div>
            <span className="text-xs font-medium text-[#A1A1AA]">Resume where you left off</span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {feed.podcasts.map((ep) => {
              const prog = podcastProgress[ep.id];
              const pct =
                prog && (prog.duration || ep.duration) > 0
                  ? Math.min(100, (prog.time / (prog.duration || ep.duration)) * 100)
                  : 0;
              const active = currentTrack?.id === ep.id;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onMouseEnter={() => prefetchTrack(ep)}
                  onClick={() => playTrack(ep, feed.podcasts)}
                  className="sg-card group flex flex-col overflow-hidden rounded-2xl p-3 text-left"
                >
                  <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-[#111113]">
                    <img
                      src={ep.thumbnail}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                    <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-bold text-[#FFE047] backdrop-blur-sm">
                      <Headphones className="h-2.5 w-2.5" />
                      Episode
                    </span>
                    <span
                      className={`sg-glow-btn absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full transition ${
                        active ? 'opacity-100' : 'opacity-90 group-hover:scale-105'
                      }`}
                    >
                      <Play className="h-4 w-4 translate-x-[1px] fill-current" />
                    </span>
                  </div>
                  <p className={`mt-3 line-clamp-2 text-xs font-bold leading-snug ${active ? 'text-[#FFE047]' : 'text-white'}`}>
                    {ep.title}
                  </p>
                  <p className="mt-1 truncate text-[11px] text-[#A1A1AA]">
                    {ep.showName || ep.artist} · {formatTime(ep.duration)}
                  </p>
                  <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#F59E0B] to-[#FFE047]"
                      style={{ width: `${pct > 0 ? Math.max(pct, 4) : 0}%` }}
                    />
                  </div>
                  {pct > 0 && (
                    <span className="mt-1 text-[10px] font-semibold text-[#FACC15]">
                      Resume · {formatTime(prog.time)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
