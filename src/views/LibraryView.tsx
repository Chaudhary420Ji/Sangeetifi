import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Edit3,
  FileJson,
  Headphones,
  Heart,
  Import,
  ListMusic,
  Loader2,
  Play,
  Plus,
  Shuffle,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import { ModalDialog } from '../components/ModalDialog';
import { TrackRow } from '../components/TrackRow';
import { usePlayer } from '../context/PlayerContext';
import { importPlaylistByUrl, playlistFromImport } from '../services/api';
import type { BackupPayload, Playlist, Track } from '../types';
import { formatPlaylistDuration, formatTime } from '../utils/format';

interface LibraryViewProps {
  selectedView: { type: 'root' } | { type: 'liked' } | { type: 'playlist'; id: string };
  onSelectView: (v: { type: 'root' } | { type: 'liked' } | { type: 'playlist'; id: string }) => void;
  onAddToPlaylist: (track: Track) => void;
  onSearchArtist: (artist: string) => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  selectedView,
  onSelectView,
  onAddToPlaylist,
  onSearchArtist,
}) => {
  const {
    likedTracks,
    playlists,
    recentlyPlayed,
    followedArtists,
    podcastProgress,
    playTrack,
    playQueue,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    removeTrackFromPlaylist,
    saveImportedPlaylist,
    toggleFollowArtist,
    exportBackup,
    importBackup,
    pushToast,
  } = usePlayer();

  const [section, setSection] = useState<'all' | 'playlists' | 'podcasts' | 'artists'>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');

  const [importOpen, setImportOpen] = useState(false);
  const [importUrl, setImportUrl] = useState('');
  const [importing, setImporting] = useState(false);

  const [renameTarget, setRenameTarget] = useState<Playlist | null>(null);
  const [renameText, setRenameText] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Playlist | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const savedPodcasts = recentlyPlayed.filter((t) => t.kind === 'podcast');

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const pl = createPlaylist(newName, newDesc);
    setNewName('');
    setNewDesc('');
    setCreateOpen(false);
    onSelectView({ type: 'playlist', id: pl.id });
  };

  const handleImportLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importUrl.trim()) return;
    setImporting(true);
    try {
      const data = await importPlaylistByUrl(importUrl.trim());
      const pl = playlistFromImport(data);
      saveImportedPlaylist(pl);
      setImportUrl('');
      setImportOpen(false);
      onSelectView({ type: 'playlist', id: pl.id });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Playlist import failed', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleExportJson = () => {
    const payload = exportBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sangeetifi-library-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Exported shareable library JSON', 'success');
  };

  const handleImportJsonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        importBackup(JSON.parse(String(reader.result)) as BackupPayload);
      } catch {
        pushToast('Invalid backup JSON file', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const playShuffled = (tracks: Track[]) => {
    if (tracks.length === 0) return;
    const copy = [...tracks];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    playQueue(copy, 0);
  };

  // Detail View: Liked Songs
  if (selectedView.type === 'liked') {
    return (
      <div className="space-y-6 pb-8">
        <button
          type="button"
          onClick={() => onSelectView({ type: 'root' })}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A1A1AA] hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Library
        </button>

        <div className="flex flex-col gap-5 rounded-3xl border border-[#FACC15]/30 bg-gradient-to-br from-[#342909] via-[#1A1A1F] to-[#141418] p-6 sm:flex-row sm:items-end">
          <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#FFE047] via-[#FACC15] to-[#F59E0B] text-[#111113] shadow-[0_12px_40px_rgba(250,204,21,0.35)]">
            <Heart className="h-12 w-12 fill-current" />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#FACC15]">Collection</p>
            <h1 className="font-display text-3xl font-extrabold text-white">Liked Songs</h1>
            <p className="text-xs text-[#A1A1AA]">
              {likedTracks.length} {likedTracks.length === 1 ? 'track' : 'tracks'}
              {likedTracks.length > 0 ? ` · ${formatPlaylistDuration(likedTracks)}` : ''}
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={likedTracks.length === 0}
                onClick={() => playQueue(likedTracks, 0)}
                className="sg-glow-btn inline-flex items-center gap-2 rounded-full px-5 py-2 text-xs font-bold disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Play All
              </button>
              <button
                type="button"
                disabled={likedTracks.length === 0}
                onClick={() => playShuffled(likedTracks)}
                className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#111113]/60 px-4 py-2 text-xs font-semibold text-white hover:border-[#FACC15]/50 disabled:opacity-40"
              >
                <Shuffle className="h-3.5 w-3.5" />
                Shuffle
              </button>
            </div>
          </div>
        </div>

        {likedTracks.length === 0 ? (
          <p className="py-12 text-center text-sm text-[#A1A1AA]">
            Tap the heart icon on any track to save it here.
          </p>
        ) : (
          <div className="space-y-1">
            {likedTracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                contextQueue={likedTracks}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // Detail View: Playlist
  if (selectedView.type === 'playlist') {
    const playlist = playlists.find((p) => p.id === selectedView.id);
    if (!playlist) {
      onSelectView({ type: 'root' });
      return null;
    }

    return (
      <div className="space-y-6 pb-8">
        <button
          type="button"
          onClick={() => onSelectView({ type: 'root' })}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A1A1AA] hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Library
        </button>

        <div className="flex flex-col gap-5 rounded-3xl border border-[#FACC15]/20 bg-[#1A1A1F] p-6 sm:flex-row sm:items-end">
          <div className="flex h-32 w-32 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#111113] shadow-2xl ring-1 ring-white/10">
            {playlist.thumbnail ? (
              <img src={playlist.thumbnail} alt="" className="h-full w-full object-cover" />
            ) : (
              <ListMusic className="h-12 w-12 text-[#FACC15]/70" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#FACC15]">Playlist</p>
            <h1 className="font-display truncate text-2xl font-extrabold text-white sm:text-3xl">
              {playlist.name}
            </h1>
            {playlist.description && <p className="text-xs text-[#A1A1AA]">{playlist.description}</p>}
            <p className="text-xs text-[#A1A1AA]">
              {playlist.tracks.length} {playlist.tracks.length === 1 ? 'track' : 'tracks'}
              {playlist.tracks.length > 0 ? ` · ${formatPlaylistDuration(playlist.tracks)}` : ''}
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={playlist.tracks.length === 0}
                onClick={() => playQueue(playlist.tracks, 0)}
                className="sg-glow-btn inline-flex items-center gap-2 rounded-full px-5 py-2 text-xs font-bold disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Play All
              </button>
              <button
                type="button"
                disabled={playlist.tracks.length === 0}
                onClick={() => playShuffled(playlist.tracks)}
                className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#111113]/60 px-4 py-2 text-xs font-semibold text-white hover:border-[#FACC15]/50 disabled:opacity-40"
              >
                <Shuffle className="h-3.5 w-3.5" />
                Shuffle
              </button>
              <button
                type="button"
                onClick={() => {
                  setRenameTarget(playlist);
                  setRenameText(playlist.name);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3.5 py-2 text-xs font-semibold text-[#A1A1AA] hover:text-white"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Rename
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(playlist)}
                className="inline-flex items-center gap-1.5 rounded-full border border-red-500/30 px-3.5 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
          </div>
        </div>

        {playlist.tracks.length === 0 ? (
          <p className="py-12 text-center text-sm text-[#A1A1AA]">
            Empty playlist. Add tracks using the ⋮ menu on any song.
          </p>
        ) : (
          <div className="space-y-1">
            {playlist.tracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                contextQueue={playlist.tracks}
                onAddToPlaylist={onAddToPlaylist}
                onRemove={() => removeTrackFromPlaylist(playlist.id, track.id)}
                removeLabel="Remove from playlist"
              />
            ))}
          </div>
        )}

        <ModalDialog
          open={Boolean(renameTarget)}
          onClose={() => setRenameTarget(null)}
          title="Rename Playlist"
          maxWidthClass="max-w-sm"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (renameTarget && renameText.trim()) {
                renamePlaylist(renameTarget.id, renameText);
                setRenameTarget(null);
              }
            }}
            className="space-y-4"
          >
            <input
              type="text"
              value={renameText}
              onChange={(e) => setRenameText(e.target.value)}
              autoFocus
              aria-label="Playlist name"
              className="w-full rounded-xl border border-white/10 bg-[#111113] px-3.5 py-2.5 text-sm text-white focus:border-[#FACC15] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-[#A1A1AA] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="sg-glow-btn rounded-xl px-4 py-2 text-xs font-bold"
              >
                Save Name
              </button>
            </div>
          </form>
        </ModalDialog>

        <ModalDialog
          open={Boolean(deleteTarget)}
          onClose={() => setDeleteTarget(null)}
          title="Delete Playlist?"
          maxWidthClass="max-w-sm"
        >
          <div className="space-y-4">
            <p className="text-sm text-[#A1A1AA]">
              Delete <strong className="text-white">“{deleteTarget?.name}”</strong> from your library?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
              >
                Keep
              </button>
              <button
                type="button"
                onClick={() => {
                  if (deleteTarget) {
                    deletePlaylist(deleteTarget.id);
                    setDeleteTarget(null);
                    onSelectView({ type: 'root' });
                  }
                }}
                className="rounded-xl bg-red-500 px-4 py-2 text-xs font-bold text-white hover:bg-red-400"
              >
                Delete
              </button>
            </div>
          </div>
        </ModalDialog>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-extrabold text-white sm:text-3xl">Your Library</h1>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#FACC15]/40 bg-[#FACC15]/10 px-3.5 py-2 text-xs font-bold text-[#FFE047] transition hover:bg-[#FACC15] hover:text-[#111113]"
          >
            <Import className="h-3.5 w-3.5" />
            Import Link
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="sg-glow-btn inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
          >
            <Plus className="h-3.5 w-3.5" />
            New Playlist
          </button>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex gap-2 overflow-x-auto pb-1 sg-no-scrollbar">
        {(['all', 'playlists', 'podcasts', 'artists'] as const).map((tab) => {
          const active = section === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setSection(tab)}
              className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-bold capitalize transition ${
                active
                  ? 'bg-[#FACC15] text-[#111113]'
                  : 'border border-white/10 bg-[#1A1A1F] text-[#A1A1AA] hover:text-white'
              }`}
            >
              {tab}
            </button>
          );
        })}
      </div>

      {/* Liked Songs & Playlists */}
      {(section === 'all' || section === 'playlists') && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <button
            type="button"
            onClick={() => onSelectView({ type: 'liked' })}
            className="sg-card group flex items-center gap-4 rounded-2xl border-[#FACC15]/30 bg-gradient-to-br from-[#342909] to-[#1A1A1F] p-4 text-left"
          >
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#FFE047] via-[#FACC15] to-[#F59E0B] text-[#111113] shadow-lg">
              <Heart className="h-7 w-7 fill-current" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-white">Liked Songs</h2>
              <p className="text-xs text-[#A1A1AA]">
                {likedTracks.length} {likedTracks.length === 1 ? 'track' : 'tracks'}
              </p>
            </div>
          </button>

          {playlists.map((pl) => (
            <button
              key={pl.id}
              type="button"
              onClick={() => onSelectView({ type: 'playlist', id: pl.id })}
              className="sg-card group flex items-center gap-4 rounded-2xl p-4 text-left"
            >
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#111113]">
                {pl.thumbnail ? (
                  <img src={pl.thumbnail} alt="" className="h-full w-full object-cover" />
                ) : (
                  <ListMusic className="h-6 w-6 text-[#FACC15]" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="font-display truncate text-base font-bold text-white group-hover:text-[#FFE047]">
                  {pl.name}
                </h2>
                <p className="truncate text-xs text-[#A1A1AA]">
                  {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Podcasts In Progress */}
      {(section === 'all' || section === 'podcasts') && savedPodcasts.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Headphones className="h-4 w-4 text-[#FACC15]" />
            <h2 className="font-display text-lg font-bold text-white">Podcasts</h2>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {savedPodcasts.map((ep) => {
              const prog = podcastProgress[ep.id];
              const pct =
                prog && (prog.duration || ep.duration) > 0
                  ? Math.min(100, (prog.time / (prog.duration || ep.duration)) * 100)
                  : 0;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => playTrack(ep, savedPodcasts)}
                  className="sg-card flex items-center gap-3 rounded-2xl p-3 text-left"
                >
                  <img src={ep.thumbnail} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-white">{ep.title}</p>
                    <p className="truncate text-[11px] text-[#A1A1AA]">{ep.showName || ep.artist}</p>
                    <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
                      <div className="h-full bg-[#FACC15]" style={{ width: `${pct}%` }} />
                    </div>
                    {pct > 0 && (
                      <p className="mt-0.5 text-[10px] font-semibold text-[#FACC15]">
                        {formatTime(prog.time)} played
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {section === 'podcasts' && savedPodcasts.length === 0 && (
        <p className="py-10 text-center text-sm text-[#A1A1AA]">
          Podcast episodes you start listening to will appear here with resume progress.
        </p>
      )}

      {/* Followed Artists */}
      {(section === 'all' || section === 'artists') && followedArtists.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-[#FACC15]" />
            <h2 className="font-display text-lg font-bold text-white">Followed Artists</h2>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {followedArtists.map((artist) => (
              <div
                key={artist.name}
                className="sg-card flex flex-col items-center rounded-2xl p-4 text-center"
              >
                <button
                  type="button"
                  onClick={() => onSearchArtist(artist.name)}
                  className="flex flex-col items-center gap-2.5"
                >
                  <div className="h-16 w-16 overflow-hidden rounded-full bg-[#111113] ring-2 ring-[#FACC15]/40">
                    {artist.thumbnail ? (
                      <img src={artist.thumbnail} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center font-display text-xl font-bold text-[#FACC15]">
                        {artist.name[0]}
                      </div>
                    )}
                  </div>
                  <p className="line-clamp-1 text-xs font-bold text-white hover:text-[#FFE047]">
                    {artist.name}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => toggleFollowArtist(artist.name)}
                  className="mt-2 rounded-full border border-white/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#A1A1AA] hover:text-white"
                >
                  Following
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {section === 'artists' && followedArtists.length === 0 && (
        <p className="py-10 text-center text-sm text-[#A1A1AA]">
          Follow artists from any track menu or Now Playing to keep them handy here.
        </p>
      )}

      {/* Shareable JSON Backup / Restore */}
      <section className="sg-glass-gold rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-bold text-white">Shareable Library Backup</h3>
            <p className="text-xs text-[#A1A1AA]">
              Export or import playlists, liked songs, and followed artists as JSON.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#FACC15]/30 bg-[#111113] px-3.5 py-2 text-xs font-semibold text-white hover:border-[#FACC15]"
            >
              <FileJson className="h-3.5 w-3.5 text-[#FACC15]" />
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#FACC15]/30 bg-[#111113] px-3.5 py-2 text-xs font-semibold text-white hover:border-[#FACC15]"
            >
              <Upload className="h-3.5 w-3.5 text-[#FACC15]" />
              Import JSON
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={handleImportJsonFile}
            />
          </div>
        </div>
      </section>

      {/* Create Playlist Modal */}
      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Playlist"
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleCreatePlaylist} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="pl-name" className="text-xs font-medium text-[#A1A1AA]">
              Name
            </label>
            <input
              id="pl-name"
              type="text"
              required
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Midnight Drive"
              className="w-full rounded-xl border border-white/10 bg-[#111113] px-3.5 py-2.5 text-sm text-white placeholder:text-[#71717A] focus:border-[#FACC15] focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pl-desc" className="text-xs font-medium text-[#A1A1AA]">
              Description (optional)
            </label>
            <input
              id="pl-desc"
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Mood, vibe, or notes"
              className="w-full rounded-xl border border-white/10 bg-[#111113] px-3.5 py-2.5 text-sm text-white placeholder:text-[#71717A] focus:border-[#FACC15] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-[#A1A1AA] hover:text-white"
            >
              Cancel
            </button>
            <button type="submit" className="sg-glow-btn rounded-xl px-5 py-2 text-xs font-bold">
              Create
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Import Playlist Link Modal */}
      <ModalDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Playlist from Link"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleImportLink} className="space-y-4">
          <p className="text-xs leading-relaxed text-[#A1A1AA]">
            Paste any public playlist link to bring its tracklist straight into your Sangeetifi library.
          </p>
          <input
            type="url"
            required
            autoFocus
            value={importUrl}
            onChange={(e) => setImportUrl(e.target.value)}
            placeholder="https://..."
            aria-label="Playlist link"
            className="w-full rounded-xl border border-white/10 bg-[#111113] px-3.5 py-2.5 text-sm text-white placeholder:text-[#71717A] focus:border-[#FACC15] focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-[#A1A1AA] hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={importing || !importUrl.trim()}
              className="sg-glow-btn inline-flex items-center gap-2 rounded-xl px-5 py-2 text-xs font-bold disabled:opacity-50"
            >
              {importing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {importing ? 'Importing…' : 'Import'}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
