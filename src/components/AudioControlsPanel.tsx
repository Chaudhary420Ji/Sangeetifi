import React from 'react';
import {
  AudioLines,
  Bluetooth,
  Gauge,
  Moon,
  Radio,
  SlidersHorizontal,
  Sparkles,
  Waves,
} from 'lucide-react';
import { EQ_BANDS_10, EQ_PRESETS, PLAYBACK_SPEEDS } from '../audio/eqPresets';
import { usePlayer } from '../context/PlayerContext';
import type { EqPresetId } from '../types';
import { formatTime } from '../utils/format';
import { RangeSlider } from './RangeSlider';

interface AudioControlsPanelProps {
  onOpenSleepTimer: () => void;
}

const PRESET_KEYS: Exclude<EqPresetId, 'custom'>[] = [
  'flat',
  'bass',
  'vocal',
  'treble',
  'night',
  'club',
  'acoustic',
];

export const AudioControlsPanel: React.FC<AudioControlsPanelProps> = ({ onOpenSleepTimer }) => {
  const {
    eq,
    toggleEq,
    setEqPreset,
    setEqBand,
    toggleBassBoost,
    toggleVocalClarity,
    playbackRate,
    setPlaybackRate,
    crossfadeEnabled,
    setCrossfadeEnabled,
    crossfadeSeconds,
    setCrossfadeSeconds,
    autoplay,
    toggleAutoplay,
    sleepTimer,
    outputDeviceLabel,
    pickAudioOutputDevice,
    streamInfo,
  } = usePlayer();

  return (
    <div className="h-full space-y-4 overflow-y-auto px-1 py-2 pb-10 sg-scroll">
      {/* Audio Device & Stream Codec Pill */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#FACC15]/20 bg-[#1A1A1F]/90 px-4 py-3">
        <button
          type="button"
          onClick={() => pickAudioOutputDevice()}
          className="inline-flex items-center gap-2 text-xs font-semibold text-white hover:text-[#FACC15] transition"
        >
          <Bluetooth className="h-4 w-4 text-[#FACC15]" />
          <span>{outputDeviceLabel}</span>
        </button>
        {streamInfo && (
          <span className="rounded-full border border-[#FACC15]/35 bg-[#FACC15]/12 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#FFE047]">
            {streamInfo.qualityLabel}
          </span>
        )}
      </div>

      {/* Enhancement Chips */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={toggleBassBoost}
          aria-pressed={eq.bassBoost}
          className={`flex items-center justify-between rounded-2xl border px-3.5 py-3 text-left transition ${
            eq.bassBoost
              ? 'border-[#FACC15]/60 bg-[#FACC15]/15 text-[#FFE047]'
              : 'border-white/10 bg-[#1A1A1F] text-[#A1A1AA] hover:text-white'
          }`}
        >
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" />
            <span className="text-xs font-bold">Bass Boost</span>
          </div>
          <span className="text-[10px] font-bold uppercase">{eq.bassBoost ? 'On' : 'Off'}</span>
        </button>

        <button
          type="button"
          onClick={toggleVocalClarity}
          aria-pressed={eq.vocalClarity}
          className={`flex items-center justify-between rounded-2xl border px-3.5 py-3 text-left transition ${
            eq.vocalClarity
              ? 'border-[#FACC15]/60 bg-[#FACC15]/15 text-[#FFE047]'
              : 'border-white/10 bg-[#1A1A1F] text-[#A1A1AA] hover:text-white'
          }`}
        >
          <div className="flex items-center gap-2">
            <AudioLines className="h-4 w-4" />
            <span className="text-xs font-bold">Vocal Clarity</span>
          </div>
          <span className="text-[10px] font-bold uppercase">{eq.vocalClarity ? 'On' : 'Off'}</span>
        </button>
      </div>

      {/* 10-Band Equalizer */}
      <section className="rounded-2xl border border-white/10 bg-[#1A1A1F]/95 p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[#FACC15]" />
            <h3 className="font-display text-sm font-bold text-white">10-Band Equalizer</h3>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={eq.enabled}
            onClick={toggleEq}
            className={`relative h-6 w-11 rounded-full transition focus-visible:outline-2 focus-visible:outline-[#FACC15] focus-visible:outline-offset-2 ${
              eq.enabled ? 'bg-[#FACC15]' : 'bg-white/15'
            }`}
          >
            <span
              className={`block h-4 w-4 rounded-full bg-[#111113] shadow transition-transform ${
                eq.enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {PRESET_KEYS.map((key) => {
            const active = eq.enabled && eq.preset === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setEqPreset(key)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-[#FACC15] text-[#111113] shadow-[0_0_16px_rgba(250,204,21,0.3)]'
                    : 'bg-[#111113] text-[#A1A1AA] hover:text-white'
                }`}
              >
                {EQ_PRESETS[key].label}
              </button>
            );
          })}
          {eq.preset === 'custom' && eq.enabled && (
            <span className="rounded-full border border-[#FACC15]/45 bg-[#FACC15]/12 px-3 py-1.5 text-xs font-semibold text-[#FACC15]">
              Custom
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
          {EQ_BANDS_10.map((band, idx) => {
            const gain = eq.bands[idx];
            return (
              <div key={band.frequency} className="grid grid-cols-[2.6rem_1fr_2.8rem] items-center gap-2">
                <span className="text-[11px] font-semibold text-[#A1A1AA]">{band.label}</span>
                <RangeSlider
                  label={`${band.label}Hz equalizer gain`}
                  min={-12}
                  max={12}
                  step={0.5}
                  value={gain}
                  valueText={`${gain > 0 ? '+' : ''}${gain.toFixed(1)} dB`}
                  onChange={(v) => setEqBand(idx, v)}
                />
                <span className="text-right text-[11px] tabular-nums font-bold text-white">
                  {gain > 0 ? `+${gain}` : gain}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Playback Speed */}
      <section className="rounded-2xl border border-white/10 bg-[#1A1A1F]/95 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Gauge className="h-4 w-4 text-[#FACC15]" />
          <h3 className="font-display text-sm font-bold text-white">Playback Speed</h3>
        </div>
        <div className="grid grid-cols-6 gap-1.5">
          {PLAYBACK_SPEEDS.map((speed) => {
            const active = playbackRate === speed;
            return (
              <button
                key={speed}
                type="button"
                onClick={() => setPlaybackRate(speed)}
                className={`rounded-xl py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-[#FACC15] text-[#111113]'
                    : 'bg-[#111113] text-[#A1A1AA] hover:text-white'
                }`}
              >
                {speed}x
              </button>
            );
          })}
        </div>
      </section>

      {/* Crossfade */}
      <section className="rounded-2xl border border-white/10 bg-[#1A1A1F]/95 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Waves className="h-4 w-4 text-[#FACC15]" />
            <div>
              <h3 className="font-display text-sm font-bold text-white">Crossfade</h3>
              <p className="text-[11px] text-[#A1A1AA]">Seamless transitions between tracks</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={crossfadeEnabled}
            onClick={() => setCrossfadeEnabled(!crossfadeEnabled)}
            className={`relative h-6 w-11 rounded-full transition focus-visible:outline-2 focus-visible:outline-[#FACC15] focus-visible:outline-offset-2 ${
              crossfadeEnabled ? 'bg-[#FACC15]' : 'bg-white/15'
            }`}
          >
            <span
              className={`block h-4 w-4 rounded-full bg-[#111113] shadow transition-transform ${
                crossfadeEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="grid grid-cols-[1fr_2.8rem] items-center gap-3">
          <RangeSlider
            label="Crossfade duration in seconds"
            min={0}
            max={12}
            step={1}
            value={crossfadeSeconds}
            valueText={`${crossfadeSeconds} seconds`}
            onChange={(v) => {
              setCrossfadeSeconds(v);
              if (v > 0 && !crossfadeEnabled) setCrossfadeEnabled(true);
            }}
          />
          <span className="text-right text-xs tabular-nums font-bold text-[#FACC15]">
            {crossfadeSeconds}s
          </span>
        </div>
      </section>

      {/* Smart Radio & Sleep Timer */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={toggleAutoplay}
          className={`flex items-center justify-between rounded-2xl border p-4 text-left transition ${
            autoplay
              ? 'border-[#FACC15]/45 bg-[#FACC15]/12'
              : 'border-white/10 bg-[#1A1A1F] hover:border-white/20'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Radio className={`h-4 w-4 ${autoplay ? 'text-[#FACC15]' : 'text-[#A1A1AA]'}`} />
            <div>
              <p className="text-xs font-bold text-white">Smart Radio</p>
              <p className="text-[11px] text-[#A1A1AA]">{autoplay ? 'On · official tracks' : 'Off'}</p>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenSleepTimer}
          className={`flex items-center justify-between rounded-2xl border p-4 text-left transition ${
            sleepTimer.mode !== 'off'
              ? 'border-[#FACC15]/45 bg-[#FACC15]/12'
              : 'border-white/10 bg-[#1A1A1F] hover:border-white/20'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Moon className={`h-4 w-4 ${sleepTimer.mode !== 'off' ? 'text-[#FACC15]' : 'text-[#A1A1AA]'}`} />
            <div>
              <p className="text-xs font-bold text-white">Sleep Timer</p>
              <p className="text-[11px] text-[#A1A1AA]">
                {sleepTimer.mode === 'duration'
                  ? formatTime(sleepTimer.remainingSeconds ?? 0)
                  : sleepTimer.mode === 'end-of-track'
                    ? 'End of track'
                    : 'Off'}
              </p>
            </div>
          </div>
        </button>
      </div>
    </div>
  );
};
