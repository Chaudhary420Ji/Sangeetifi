import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Import,
  Loader2,
  Podcast,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { TrackRow } from '../components/TrackRow';
import { usePlayer } from '../context/PlayerContext';
import {
  fetchVibeTracks,
  importPlaylistByUrl,
  playlistFromImport,
  searchCatalog,
} from '../services/api';
import type { Track } from '../types';
import { isYouTubePlaylistUrl } from '../utils/format';

interface SearchViewProps {
  initialQuery?: string;
  onInitialQueryConsumed?: () => void;
  onAddToPlaylist: (track: Track) => void;
}

const VIBE_MOODS = [
  'Chill',
  'Late Night',
  'High Energy',
  'Workout',
  'Focus',
  'Romantic',
  'Road Trip',
  'Melancholic',
  'Party',
];

const BROWSE_CATEGORIES = [
  { label: 'Pop Essentials', query: 'pop hits official audio' },
  { label: 'Hip-Hop & Rap', query: 'hip hop official audio' },
  { label: 'Electronic', query: 'electronic dance official audio' },
  { label: 'Indie & Alt', query: 'indie alternative official audio' },
  { label: 'R&B & Soul', query: 'rnb soul official audio' },
  { label: 'Rock Classics', query: 'classic rock official audio' },
  { label: 'Bollywood', query: 'hindi romantic official audio' },
  { label: 'Acoustic', query: 'acoustic official audio' },
];

export const SearchView: React.FC<SearchViewProps> = ({
  initialQuery,
  onInitialQueryConsumed,
  onAddToPlaylist,
}) => {
  const {
    searchHistory,
    addSearchHistory,
    removeSearchHistory,
    clearSearchHistory,
    saveImportedPlaylist,
    playQueue,
    pushToast,
  } = usePlayer();

  const [query, setQuery] = useState('');
  const [searchType, setSearchType] = useState<'song' | 'podcast'>('song');
  const [results, setResults] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  // Mood + Artist Vibe Builder
  const [selectedMood, setSelectedMood] = useState('');
  const [artistInput, setArtistInput] = useState('');
  const [vibeLabel, setVibeLabel] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialQuery) {
      if (VIBE_MOODS.includes(initialQuery)) {
        setSelectedMood(initialQuery);
        runVibeMix(initialQuery, '');
      } else {
        setQuery(initialQuery);
      }
      onInitialQueryConsumed?.();
    }
  }, [initialQuery, onInitialQueryConsumed]);

  const isPlaylistPaste = isYouTubePlaylistUrl(query);

  // Debounced live search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || isYouTubePlaylistUrl(trimmed)) {
      if (!trimmed && !vibeLabel) {
        setResults([]);
        setError(null);
        setHasSearched(false);
      }
      return;
    }

    setVibeLabel(null);
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      setHasSearched(true);
      try {
        const tracks = await searchCatalog(trimmed, {
          limit: 22,
          type: searchType,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setResults(tracks);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Search failed');
          setResults([]);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 340);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, searchType]);

  const runVibeMix = async (mood: string, artist: string) => {
    if (!mood && !artist.trim()) return;
    setLoading(true);
    setError(null);
    setHasSearched(true);
    setQuery('');
    const label = [mood, artist.trim()].filter(Boolean).join(' · ');
    setVibeLabel(label);
    try {
      const tracks = await fetchVibeTracks(mood, artist.trim());
      setResults(tracks);
      if (label) addSearchHistory(label);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not build vibe mix');
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    if (isYouTubePlaylistUrl(trimmed)) {
      handleImportFromSearch(trimmed);
      return;
    }
    addSearchHistory(trimmed);
    inputRef.current?.blur();
  };

  const handleImportFromSearch = async (url: string) => {
    setImporting(true);
    try {
      const data = await importPlaylistByUrl(url);
      saveImportedPlaylist(playlistFromImport(data));
      setQuery('');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to import playlist', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-extrabold text-white sm:text-3xl">Search</h1>
          <div className="inline-flex rounded-full border border-[#FACC15]/25 bg-[#1A1A1F] p-1">
            <button
              type="button"
              onClick={() => setSearchType('song')}
              className={`rounded-full px-3.5 py-1 text-xs font-bold transition ${
                searchType === 'song' ? 'bg-[#FACC15] text-[#111113]' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              Music
            </button>
            <button
              type="button"
              onClick={() => setSearchType('podcast')}
              className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1 text-xs font-bold transition ${
                searchType === 'podcast' ? 'bg-[#FACC15] text-[#111113]' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              <Podcast className="h-3 w-3" />
              Podcasts
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#FACC15]" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              searchType === 'podcast'
                ? 'Search podcast shows, hosts, or topics…'
                : 'Search official songs, artists, or paste a playlist link…'
            }
            aria-label="Search music or podcasts"
            className="w-full rounded-2xl border border-[#FACC15]/20 bg-[#1A1A1F] py-3.5 pl-11 pr-11 text-sm text-white placeholder:text-[#71717A] transition focus:border-[#FACC15] focus:bg-[#242429] focus:outline-none focus:shadow-[0_0_24px_rgba(250,204,21,0.12)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[#A1A1AA] hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </form>

        {/* Smart Playlist URL Banner */}
        {isPlaylistPaste && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FACC15]/40 bg-[#FACC15]/12 px-4 py-3">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
              <Import className="h-4 w-4 text-[#FACC15]" />
              Playlist link detected
            </div>
            <button
              type="button"
              disabled={importing}
              onClick={() => handleImportFromSearch(query.trim())}
              className="sg-glow-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-50"
            >
              {importing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Import to Library
            </button>
          </div>
        )}
      </div>

      {/* Interactive Mood + Artist Vibe Builder */}
      {searchType === 'song' && (
        <section className="sg-glass-gold space-y-3 rounded-2xl p-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#FACC15]" />
            <h2 className="font-display text-sm font-bold text-white">Mood + Artist Vibe Builder</h2>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {VIBE_MOODS.map((mood) => {
              const active = selectedMood === mood;
              return (
                <button
                  key={mood}
                  type="button"
                  onClick={() => setSelectedMood(active ? '' : mood)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? 'bg-[#FACC15] text-[#111113] shadow-[0_0_14px_rgba(250,204,21,0.3)]'
                      : 'border border-white/10 bg-[#111113] text-[#A1A1AA] hover:border-[#FACC15]/45 hover:text-white'
                  }`}
                >
                  {mood}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runVibeMix(selectedMood, artistInput);
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              value={artistInput}
              onChange={(e) => setArtistInput(e.target.value)}
              placeholder="Any artist or singer (optional)…"
              aria-label="Artist for mood mix"
              className="min-w-[12rem] flex-1 rounded-xl border border-white/10 bg-[#111113] px-3.5 py-2 text-xs text-white placeholder:text-[#71717A] focus:border-[#FACC15] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!selectedMood && !artistInput.trim()}
              className="sg-glow-btn rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-40"
            >
              Build Mix
            </button>
          </form>
        </section>
      )}

      {/* History & Browse Categories */}
      {!query.trim() && !vibeLabel && (
        <div className="space-y-6">
          {searchHistory.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-white">Recent Searches</h2>
                <button
                  type="button"
                  onClick={clearSearchHistory}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#A1A1AA] hover:text-white"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.map((item) => (
                  <div
                    key={item}
                    className="inline-flex items-center rounded-full border border-white/10 bg-[#1A1A1F] text-xs text-white"
                  >
                    <button
                      type="button"
                      onClick={() => setQuery(item)}
                      className="inline-flex items-center gap-1.5 py-1.5 pl-3 pr-2 hover:text-[#FACC15]"
                    >
                      <Clock className="h-3 w-3 text-[#A1A1AA]" />
                      {item}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSearchHistory(item)}
                      aria-label={`Remove ${item}`}
                      className="rounded-r-full py-1.5 pl-1 pr-2.5 text-[#71717A] hover:text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-white">Explore Genres</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {BROWSE_CATEGORIES.map((cat) => (
                <button
                  key={cat.label}
                  type="button"
                  onClick={() => {
                    setSearchType('song');
                    setQuery(cat.query);
                    addSearchHistory(cat.label);
                  }}
                  className="sg-card group flex h-24 items-end rounded-2xl bg-gradient-to-br from-[#242429] to-[#16161B] p-4 text-left"
                >
                  <span className="font-display text-sm font-bold text-white group-hover:text-[#FFE047]">
                    {cat.label}
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div className="space-y-2 py-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="sg-skeleton h-16 rounded-2xl" />
          ))}
        </div>
      )}

      {/* Error */}
      {!loading && error && (
        <div className="rounded-2xl border border-red-500/30 bg-[#1A1A1F] px-4 py-6 text-center text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Results */}
      {!loading && !error && hasSearched && !isPlaylistPaste && (
        <section className="space-y-3">
          {results.length > 0 ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#A1A1AA]">
                  {vibeLabel ? (
                    <>
                      Curated mix for <span className="text-[#FFE047]">{vibeLabel}</span> ({results.length} official tracks)
                    </>
                  ) : (
                    `${results.length} official ${searchType === 'podcast' ? 'episodes' : 'results'}`
                  )}
                </p>
                <div className="flex gap-2">
                  {vibeLabel && (
                    <button
                      type="button"
                      onClick={() => {
                        setVibeLabel(null);
                        setResults([]);
                        setHasSearched(false);
                      }}
                      className="rounded-full border border-white/15 px-3 py-1 text-xs font-semibold text-[#A1A1AA] hover:text-white"
                    >
                      Reset
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (query.trim()) addSearchHistory(query.trim());
                      playQueue(results, 0);
                    }}
                    className="sg-glow-btn rounded-full px-4 py-1 text-xs font-bold"
                  >
                    Play All
                  </button>
                </div>
              </div>
              <div className="space-y-1">
                {results.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    index={idx}
                    contextQueue={results}
                    onAddToPlaylist={(t) => {
                      if (query.trim()) addSearchHistory(query.trim());
                      onAddToPlaylist(t);
                    }}
                  />
                ))}
              </div>
            </>
          ) : (
            <p className="py-12 text-center text-sm text-[#A1A1AA]">
              No matching official releases found. Try another keyword.
            </p>
          )}
        </section>
      )}
    </div>
  );
};
