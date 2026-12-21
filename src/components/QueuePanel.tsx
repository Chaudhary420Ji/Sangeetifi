import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  ListMusic,
  Play,
  Radio,
  Trash2,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { formatTime } from '../utils/format';

export const QueuePanel: React.FC = () => {
  const {
    queue,
    queueIndex,
    isPlaying,
    autoplay,
    toggleAutoplay,
    playQueue,
    removeFromQueue,
    reorderQueue,
    clearUpcomingQueue,
  } = usePlayer();

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const listRef = useRef<HTMLUListElement>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const announce = (msg: string) => {
    setAnnouncement('');
    window.setTimeout(() => setAnnouncement(msg), 20);
  };

  const computeDropIndex = (clientY: number): number => {
    const list = listRef.current;
    if (!list) return queue.length - 1;
    const items = Array.from(list.querySelectorAll<HTMLLIElement>('li[data-queue-idx]'));
    for (let i = 0; i < items.length; i += 1) {
      const rect = items[i].getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) return i;
    }
    return items.length - 1;
  };

  const endDrag = () => {
    activePointerIdRef.current = null;
    setDragIndex(null);
    setDropIndex(null);
    document.documentElement.classList.remove('sg-dragging');
  };

  const handlePointerDown = (idx: number, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || activePointerIdRef.current !== null) return;
    activePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragIndex(idx);
    setDropIndex(idx);
    document.documentElement.classList.add('sg-dragging');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== e.pointerId || dragIndex === null) return;
    const target = computeDropIndex(e.clientY);
    setDropIndex(target);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    if (dragIndex !== null && dropIndex !== null && dragIndex !== dropIndex) {
      const movedTrack = queue[dragIndex];
      reorderQueue(dragIndex, dropIndex);
      announce(`Moved "${movedTrack?.title}" to position ${dropIndex + 1} of ${queue.length}`);
    }
    endDrag();
  };

  const handleKeyCancel = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && dragIndex !== null) {
      e.stopPropagation();
      endDrag();
      announce('Reorder cancelled');
    }
  };

  if (queue.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center py-12 text-center text-[#A1A1AA]">
        <ListMusic className="mb-3 h-10 w-10 text-[#FACC15]/50" />
        <p className="text-sm font-medium text-white">Your queue is empty</p>
        <p className="mt-1 text-xs">Search or pick a song to start listening.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3" onKeyDown={handleKeyCancel}>
      <div className="flex items-center justify-between px-1">
        <p className="text-xs font-semibold text-[#A1A1AA]">
          {queue.length} {queue.length === 1 ? 'track' : 'tracks'} · Drag handle or use arrows
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleAutoplay}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
              autoplay
                ? 'bg-[#FACC15]/15 text-[#FACC15] ring-1 ring-[#FACC15]/40'
                : 'bg-white/10 text-[#A1A1AA]'
            }`}
          >
            <Radio className="h-3 w-3" />
            Radio {autoplay ? 'On' : 'Off'}
          </button>
          {queueIndex < queue.length - 1 && (
            <button
              type="button"
              onClick={clearUpcomingQueue}
              className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-[#A1A1AA] transition hover:text-white"
            >
              Clear Next
            </button>
          )}
        </div>
      </div>

      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <ul ref={listRef} className="relative flex-1 space-y-1 overflow-y-auto px-1 pb-6 sg-scroll">
        {queue.map((track, idx) => {
          const isCurrent = idx === queueIndex;
          const isDragging = idx === dragIndex;
          const showDropBefore = dragIndex !== null && dropIndex === idx && dragIndex !== idx && idx < dragIndex;
          const showDropAfter = dragIndex !== null && dropIndex === idx && dragIndex !== idx && idx > dragIndex;

          return (
            <li
              key={`${track.id}-${idx}`}
              data-queue-idx={idx}
              className={`relative flex items-center gap-2 rounded-xl px-2 py-2 transition ${
                isCurrent ? 'bg-[#FACC15]/12 ring-1 ring-[#FACC15]/35' : 'bg-[#1A1A1F]/80 hover:bg-[#242429]'
              } ${isDragging ? 'opacity-45 ring-2 ring-[#FACC15]' : ''}`}
            >
              {showDropBefore && (
                <span className="pointer-events-none absolute -top-1 left-2 right-2 h-0.5 rounded-full bg-[#FACC15]" />
              )}
              {showDropAfter && (
                <span className="pointer-events-none absolute -bottom-1 left-2 right-2 h-0.5 rounded-full bg-[#FACC15]" />
              )}

              <button
                type="button"
                aria-label={`Drag to reorder ${track.title}`}
                onPointerDown={(e) => handlePointerDown(idx, e)}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={endDrag}
                onLostPointerCapture={endDrag}
                className="sg-drag-handle flex h-8 w-6 shrink-0 items-center justify-center rounded text-[#71717A] hover:text-[#FACC15] focus-visible:outline-2 focus-visible:outline-[#FACC15]"
              >
                <GripVertical className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => playQueue(queue, idx)}
                className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-[#0A0A0A]"
                aria-label={`Play ${track.title}`}
              >
                <img src={track.thumbnail} alt="" className="h-full w-full object-cover" />
                {isCurrent && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/55">
                    {isPlaying ? (
                      <div className="flex h-3 items-end gap-[2px]">
                        <span className="sg-eq-bar h-full w-[2.5px] rounded-full bg-[#FACC15]" />
                        <span className="sg-eq-bar h-full w-[2.5px] rounded-full bg-[#FACC15]" style={{ animationDelay: '180ms' }} />
                        <span className="sg-eq-bar h-full w-[2.5px] rounded-full bg-[#FACC15]" style={{ animationDelay: '320ms' }} />
                      </div>
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-[#FACC15] text-[#FACC15]" />
                    )}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => playQueue(queue, idx)}
                className="min-w-0 flex-1 text-left"
              >
                <p className={`truncate text-xs font-semibold ${isCurrent ? 'text-[#FACC15]' : 'text-white'}`}>
                  {track.title}
                </p>
                <p className="truncate text-[11px] text-[#A1A1AA]">
                  {track.artist}
                  {track.duration > 0 ? ` · ${formatTime(track.duration)}` : ''}
                </p>
              </button>

              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => {
                    reorderQueue(idx, idx - 1);
                    announce(`Moved "${track.title}" up to position ${idx}`);
                  }}
                  aria-label={`Move ${track.title} up`}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-white/10 hover:text-white disabled:opacity-25"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === queue.length - 1}
                  onClick={() => {
                    reorderQueue(idx, idx + 1);
                    announce(`Moved "${track.title}" down to position ${idx + 2}`);
                  }}
                  aria-label={`Move ${track.title} down`}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-white/10 hover:text-white disabled:opacity-25"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    removeFromQueue(idx);
                    announce(`Removed "${track.title}" from queue`);
                  }}
                  aria-label={`Remove ${track.title} from queue`}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-red-500/15 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
