import React, { useState } from 'react';
import { ListMusic, Plus } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import type { Track } from '../types';
import { ModalDialog } from './ModalDialog';

interface AddToPlaylistModalProps {
  track: Track | null;
  onClose: () => void;
}

export const AddToPlaylistModal: React.FC<AddToPlaylistModalProps> = ({ track, onClose }) => {
  const { playlists, createPlaylist, addTrackToPlaylist } = usePlayer();
  const [newName, setNewName] = useState('');

  const handleCreateAndAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!track || !newName.trim()) return;
    const pl = createPlaylist(newName.trim());
    addTrackToPlaylist(pl.id, track);
    setNewName('');
    onClose();
  };

  return (
    <ModalDialog open={Boolean(track)} onClose={onClose} title="Add to Playlist" maxWidthClass="max-w-md">
      {track && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-xl bg-[#0A0A0A] p-2.5">
            <img src={track.thumbnail} alt="" className="h-11 w-11 rounded-lg object-cover" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{track.title}</p>
              <p className="truncate text-xs text-[#A1A1AA]">{track.artist}</p>
            </div>
          </div>

          <form onSubmit={handleCreateAndAdd} className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New playlist name…"
              aria-label="New playlist name"
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0A0A0A] px-3 py-2 text-sm text-white placeholder:text-[#71717A] focus:border-[#FACC15] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newName.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#FACC15] px-3.5 py-2 text-sm font-bold text-[#0A0A0A] transition hover:bg-[#FDE047] disabled:opacity-40"
            >
              <Plus className="h-4 w-4" />
              Create
            </button>
          </form>

          <div className="space-y-1.5">
            {playlists.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#A1A1AA]">
                No custom playlists yet. Create one above.
              </p>
            ) : (
              playlists.map((pl) => {
                const exists = pl.tracks.some((t) => t.id === track.id);
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      addTrackToPlaylist(pl.id, track);
                      onClose();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl bg-[#1E1E1E]/80 px-3 py-2.5 text-left transition hover:bg-[#1E1E1E]"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#0A0A0A]">
                      {pl.thumbnail ? (
                        <img src={pl.thumbnail} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <ListMusic className="h-4 w-4 text-[#FACC15]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white">{pl.name}</p>
                      <p className="text-xs text-[#A1A1AA]">
                        {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                        {exists ? ' · Already added' : ''}
                      </p>
                    </div>
                    <Plus className="h-4 w-4 shrink-0 text-[#FACC15]" />
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </ModalDialog>
  );
};
