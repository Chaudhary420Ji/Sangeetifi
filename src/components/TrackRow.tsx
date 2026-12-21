import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Heart,
  ListEnd,
  ListPlus,
  MoreVertical,
  Pause,
  Play,
  SkipForward,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import type { Track } from '../types';
import { formatTime } from '../utils/format';

interface TrackRowProps {
  track: Track;
  index?: number;
  contextQueue?: Track[];
  onAddToPlaylist?: (track: Track) => void;
  onRemove?: () => void;
  removeLabel?: string;
  showDuration?: boolean;
  compact?: boolean;
}

export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  index,
  contextQueue,
  onAddToPlaylist,
  onRemove,
  removeLabel = 'Remove',
  showDuration = true,
  compact = false,
}) => {
  const {
    currentTrack,
    isPlaying,
    isLiked,
    isArtistFollowed,
    playTrack,
    prefetchTrack,
    togglePlay,
    toggleLike,
    toggleFollowArtist,
    queueNext,
    addToQueue,
  } = usePlayer();

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const isCurrent = currentTrack?.id === track.id;
  const liked = isLiked(track.id);
  const followed = isArtistFollowed(track.artist);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [menuOpen]);

  const handlePrimaryPlay = () => {
    if (isCurrent) togglePlay();
    else playTrack(track, contextQueue);
  };

  return (
    <div
      onMouseEnter={() => {
        if (!isCurrent) prefetchTrack(track);
      }}
      className={`group flex items-center gap-3 rounded-2xl px-2.5 transition ${
        compact ? 'py-1.5' : 'py-2'
      } ${
        isCurrent
          ? 'bg-[#242429] ring-1 ring-[#FACC15]/40 shadow-[0_0_24px_rgba(250,204,21,0.08)]'
          : 'hover:bg-[#1A1A1F]'
      }`}
    >
      {index !== undefined && (
        <div className="hidden w-6 shrink-0 items-center justify-center text-xs font-semibold text-[#A1A1AA] sm:flex">
          {isCurrent && isPlaying ? (
            <div className="flex h-3.5 items-end gap-[2px]" aria-label="Playing">
              <span className="sg-eq-bar h-full w-[3px] rounded-full bg-[#FACC15]" style={{ animationDelay: '0ms' }} />
              <span className="sg-eq-bar h-full w-[3px] rounded-full bg-[#FACC15]" style={{ animationDelay: '180ms' }} />
              <span className="sg-eq-bar h-full w-[3px] rounded-full bg-[#FACC15]" style={{ animationDelay: '340ms' }} />
            </div>
          ) : (
            <span className={isCurrent ? 'text-[#FACC15]' : ''}>{index + 1}</span>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={handlePrimaryPlay}
        aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
        className={`relative shrink-0 overflow-hidden rounded-xl bg-[#111113] focus-visible:outline-2 focus-visible:outline-[#FACC15] ${
          compact ? 'h-10 w-10' : 'h-12 w-12'
        } ${isCurrent ? 'ring-1 ring-[#FACC15]/45' : ''}`}
      >
        <img src={track.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover" />
        <span
          className={`absolute inset-0 flex items-center justify-center bg-black/55 transition ${
            isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {isCurrent && isPlaying ? (
            <Pause className="h-4 w-4 fill-[#FACC15] text-[#FACC15]" />
          ) : (
            <Play className="h-4 w-4 translate-x-[1px] fill-[#FACC15] text-[#FACC15]" />
          )}
        </span>
      </button>

      <button
        type="button"
        onClick={handlePrimaryPlay}
        className="min-w-0 flex-1 rounded text-left focus-visible:outline-2 focus-visible:outline-[#FACC15] focus-visible:outline-offset-2"
      >
        <p className={`truncate text-sm font-semibold ${isCurrent ? 'text-[#FFE047]' : 'text-white'}`}>
          {track.title}
        </p>
        <p className="flex items-center gap-1 truncate text-xs text-[#A1A1AA]">
          {track.isOfficial && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#FACC15]" aria-label="Official release" />}
          <span className="truncate">{track.kind === 'podcast' ? track.showName || track.artist : track.artist}</span>
        </p>
      </button>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => toggleLike(track)}
          aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
          className={`flex h-8 w-8 items-center justify-center rounded-full transition focus-visible:outline-2 focus-visible:outline-[#FACC15] ${
            liked
              ? 'text-[#FACC15]'
              : 'text-[#A1A1AA] opacity-100 hover:text-white sm:opacity-0 sm:group-hover:opacity-100'
          }`}
        >
          <Heart className={`h-4 w-4 ${liked ? 'fill-[#FACC15]' : ''}`} />
        </button>

        {showDuration && (
          <span className="hidden w-12 text-right text-xs tabular-nums text-[#A1A1AA] sm:inline">
            {track.duration > 0 ? formatTime(track.duration) : '--:--'}
          </span>
        )}

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label={`More actions for ${track.title}`}
            aria-expanded={menuOpen}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#A1A1AA] transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-[#FACC15]"
          >
            <MoreVertical className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-9 z-40 w-48 overflow-hidden rounded-xl border border-[#FACC15]/20 bg-[#242429] py-1 shadow-2xl"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  queueNext(track);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-white transition hover:bg-white/10"
              >
                <SkipForward className="h-3.5 w-3.5 text-[#FACC15]" />
                Play Next
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  addToQueue(track);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-white transition hover:bg-white/10"
              >
                <ListEnd className="h-3.5 w-3.5 text-[#A1A1AA]" />
                Add to Queue
              </button>
              {onAddToPlaylist && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onAddToPlaylist(track);
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-white transition hover:bg-white/10"
                >
                  <ListPlus className="h-3.5 w-3.5 text-[#A1A1AA]" />
                  Add to Playlist
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  toggleFollowArtist(track.artist, track.thumbnail);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-white transition hover:bg-white/10"
              >
                <UserPlus className={`h-3.5 w-3.5 ${followed ? 'text-[#FACC15]' : 'text-[#A1A1AA]'}`} />
                {followed ? 'Unfollow Artist' : 'Follow Artist'}
              </button>
              {onRemove && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onRemove();
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 border-t border-white/10 px-3.5 py-2 text-left text-xs font-medium text-red-400 transition hover:bg-red-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {removeLabel}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
