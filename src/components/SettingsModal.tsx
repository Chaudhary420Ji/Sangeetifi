import React, { useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  DownloadCloud,
  RefreshCw,
  Server,
  Smartphone,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { getApiBase } from '../services/api';
import type { AudioQuality } from '../types';
import { ModalDialog } from './ModalDialog';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

const QUALITY_OPTIONS: Array<{ id: AudioQuality; label: string; desc: string }> = [
  { id: 'auto', label: 'Auto / Best Available', desc: 'Adapts seamlessly up to highest bitrate Opus/AAC' },
  { id: 'ultra', label: 'Ultra High', desc: 'Prioritizes 160–256 kbps studio streams' },
  { id: 'high', label: 'High', desc: 'Balanced 128–160 kbps fidelity' },
  { id: 'saver', label: 'Data Saver', desc: 'Lighter bandwidth for mobile connections' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const {
    quality,
    setQuality,
    streamInfo,
    outputDeviceLabel,
    pickAudioOutputDevice,
    health,
    refreshHealth,
    updateApiBase,
    canInstallPwa,
    isStandalone,
    installPwa,
  } = usePlayer();

  const [apiUrl, setApiUrl] = useState(getApiBase());
  const [checking, setChecking] = useState(false);

  const handleSaveApi = async (e: React.FormEvent) => {
    e.preventDefault();
    setChecking(true);
    await updateApiBase(apiUrl);
    setChecking(false);
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="Settings & Audio">
      <div className="space-y-4">
        {/* Audio Quality Selector */}
        <section className="space-y-3 rounded-2xl border border-[#FACC15]/20 bg-[#111113] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Sparkles className="h-4 w-4 text-[#FACC15]" />
              Streaming Audio Quality
            </div>
            {streamInfo && (
              <span className="rounded-full bg-[#FACC15]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#FFE047]">
                {streamInfo.qualityLabel}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {QUALITY_OPTIONS.map((opt) => {
              const active = quality === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setQuality(opt.id)}
                  className={`rounded-xl border p-3 text-left transition ${
                    active
                      ? 'border-[#FACC15] bg-[#FACC15]/14 text-white'
                      : 'border-white/10 bg-[#1A1A1F] text-[#A1A1AA] hover:border-[#FACC15]/35 hover:text-white'
                  }`}
                >
                  <p className={`text-xs font-bold ${active ? 'text-[#FFE047]' : 'text-white'}`}>
                    {opt.label}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-snug text-[#A1A1AA]">{opt.desc}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Bluetooth / Output Device */}
        <section className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#111113] p-4">
          <div className="flex items-center gap-2.5">
            <Bluetooth className="h-4 w-4 text-[#FACC15]" />
            <div>
              <p className="text-sm font-semibold text-white">Audio Output</p>
              <p className="text-xs text-[#A1A1AA]">{outputDeviceLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => pickAudioOutputDevice()}
            className="rounded-xl border border-[#FACC15]/35 bg-[#FACC15]/10 px-3 py-1.5 text-xs font-bold text-[#FFE047] hover:bg-[#FACC15] hover:text-[#111113]"
          >
            Switch
          </button>
        </section>

        {/* Server Connection */}
        <section className="space-y-3 rounded-2xl border border-white/10 bg-[#111113] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Server className="h-4 w-4 text-[#FACC15]" />
              Streaming Engine Status
            </div>
            <button
              type="button"
              onClick={async () => {
                setChecking(true);
                await refreshHealth();
                setChecking(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#1A1A1F] px-2.5 py-1 text-xs text-[#A1A1AA] hover:text-white"
            >
              <RefreshCw className={`h-3 w-3 ${checking ? 'animate-spin' : ''}`} />
              Check
            </button>
          </div>

          {health ? (
            <div className="space-y-1 text-xs text-[#A1A1AA]">
              <p className="flex items-center gap-1.5 font-semibold text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Connected &amp; ready
              </p>
              <p>
                High-fidelity audio engine:{' '}
                <span className="font-semibold text-white">
                  {health.engineReady ? 'Active' : 'Fallback mode'}
                </span>{' '}
                · {health.fallbacksReady} backup nodes
              </p>
            </div>
          ) : (
            <p className="flex items-center gap-1.5 text-xs text-amber-400">
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              <span>
                Server unreachable. Start <code className="rounded bg-[#1A1A1F] px-1">npm run dev:server</code> or configure a custom URL below.
              </span>
            </p>
          )}

          <form onSubmit={handleSaveApi} className="space-y-2 border-t border-white/10 pt-2">
            <label htmlFor="proxy-api-url" className="block text-xs font-medium text-[#A1A1AA]">
              Custom Server URL (optional)
            </label>
            <div className="flex gap-2">
              <input
                id="proxy-api-url"
                type="url"
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="https://api.yourdomain.com"
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#1A1A1F] px-3 py-2 text-xs text-white placeholder:text-[#71717A] focus:border-[#FACC15] focus:outline-none"
              />
              <button
                type="submit"
                disabled={checking}
                className="rounded-xl bg-[#FACC15] px-3.5 py-2 text-xs font-bold text-[#111113] hover:bg-[#FFE047] disabled:opacity-50"
              >
                Save
              </button>
            </div>
          </form>
        </section>

        {/* PWA Install */}
        <section className="space-y-2.5 rounded-2xl border border-white/10 bg-[#111113] p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Smartphone className="h-4 w-4 text-[#FACC15]" />
            Install Sangeetifi
          </div>
          {isStandalone ? (
            <p className="text-xs text-emerald-400">Running as an installed standalone app.</p>
          ) : canInstallPwa ? (
            <button
              type="button"
              onClick={() => installPwa()}
              className="sg-glow-btn inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold"
            >
              <DownloadCloud className="h-4 w-4" />
              Install App
            </button>
          ) : (
            <p className="text-xs leading-relaxed text-[#A1A1AA]">
              On Android Chrome, tap menu (⋮) → <strong className="text-white">Install app</strong>. On iOS Safari, tap <strong className="text-white">Share</strong> → <strong className="text-white">Add to Home Screen</strong>.
            </p>
          )}
        </section>

        {/* Shortcuts */}
        <section className="space-y-2 rounded-2xl border border-white/10 bg-[#111113] p-4">
          <h2 className="text-sm font-semibold text-white">Keyboard Shortcuts</h2>
          <div className="grid grid-cols-2 gap-2 text-xs text-[#A1A1AA]">
            <div className="flex justify-between">
              <span>Play / Pause</span>
              <kbd className="rounded bg-[#1A1A1F] px-1.5 py-0.5 text-white">Space</kbd>
            </div>
            <div className="flex justify-between">
              <span>Synced Lyrics</span>
              <kbd className="rounded bg-[#1A1A1F] px-1.5 py-0.5 text-white">L</kbd>
            </div>
            <div className="flex justify-between">
              <span>Seek ±5s</span>
              <kbd className="rounded bg-[#1A1A1F] px-1.5 py-0.5 text-white">← / →</kbd>
            </div>
            <div className="flex justify-between">
              <span>Mute</span>
              <kbd className="rounded bg-[#1A1A1F] px-1.5 py-0.5 text-white">M</kbd>
            </div>
          </div>
        </section>
      </div>
    </ModalDialog>
  );
};
