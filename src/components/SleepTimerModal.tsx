import React, { useState } from 'react';
import { Moon, TimerOff } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { formatTime } from '../utils/format';
import { ModalDialog } from './ModalDialog';

interface SleepTimerModalProps {
  open: boolean;
  onClose: () => void;
}

const PRESETS = [15, 30, 45, 60];

export const SleepTimerModal: React.FC<SleepTimerModalProps> = ({ open, onClose }) => {
  const {
    sleepTimer,
    setSleepTimerDuration,
    setSleepTimerEndOfTrack,
    cancelSleepTimer,
  } = usePlayer();
  const [customMinutes, setCustomMinutes] = useState('25');

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(customMinutes);
    if (Number.isFinite(val) && val >= 1 && val <= 480) {
      setSleepTimerDuration(val);
      onClose();
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="Sleep Timer" maxWidthClass="max-w-sm">
      <div className="space-y-4">
        {sleepTimer.mode !== 'off' && (
          <div className="flex items-center justify-between rounded-xl border border-[#FACC15]/30 bg-[#FACC15]/10 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-sm font-medium text-[#FACC15]">
              <Moon className="h-4 w-4" />
              {sleepTimer.mode === 'end-of-track'
                ? 'Stopping at end of track'
                : `Pausing in ${formatTime(sleepTimer.remainingSeconds ?? 0)}`}
            </div>
            <button
              type="button"
              onClick={() => {
                cancelSleepTimer();
                onClose();
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0A0A0A]/80 px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#0A0A0A]"
            >
              <TimerOff className="h-3.5 w-3.5" />
              Off
            </button>
          </div>
        )}

        <p className="text-xs text-[#A1A1AA]">
          Volume gently fades out during the final 10 seconds before pausing playback.
        </p>

        <div className="grid grid-cols-2 gap-2">
          {PRESETS.map((mins) => (
            <button
              key={mins}
              type="button"
              onClick={() => {
                setSleepTimerDuration(mins);
                onClose();
              }}
              className={`rounded-xl border px-3 py-3 text-sm font-semibold transition ${
                sleepTimer.mode === 'duration' && sleepTimer.totalMinutes === mins
                  ? 'border-[#FACC15] bg-[#FACC15] text-[#0A0A0A]'
                  : 'border-white/10 bg-[#1E1E1E] text-white hover:border-[#FACC15]/50'
              }`}
            >
              {mins} minutes
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            setSleepTimerEndOfTrack();
            onClose();
          }}
          className={`w-full rounded-xl border px-3 py-3 text-sm font-semibold transition ${
            sleepTimer.mode === 'end-of-track'
              ? 'border-[#FACC15] bg-[#FACC15] text-[#0A0A0A]'
              : 'border-white/10 bg-[#1E1E1E] text-white hover:border-[#FACC15]/50'
          }`}
        >
          End of current track
        </button>

        <form onSubmit={handleCustomSubmit} className="space-y-2 border-t border-white/10 pt-3">
          <label htmlFor="custom-sleep-mins" className="block text-xs font-medium text-[#A1A1AA]">
            Custom duration (minutes)
          </label>
          <div className="flex gap-2">
            <input
              id="custom-sleep-mins"
              type="number"
              min={1}
              max={480}
              value={customMinutes}
              onChange={(e) => setCustomMinutes(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0A0A0A] px-3 py-2 text-sm text-white focus:border-[#FACC15] focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#FACC15] px-4 py-2 text-sm font-bold text-[#0A0A0A] transition hover:bg-[#FDE047]"
            >
              Start
            </button>
          </div>
        </form>
      </div>
    </ModalDialog>
  );
};
