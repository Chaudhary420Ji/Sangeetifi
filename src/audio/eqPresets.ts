import type { EqBands10, EqPresetId } from '../types';

export interface EqBandMeta {
  frequency: number;
  label: string;
  type: BiquadFilterType;
}

export const EQ_BANDS_10: EqBandMeta[] = [
  { frequency: 31, label: '31', type: 'lowshelf' },
  { frequency: 63, label: '63', type: 'peaking' },
  { frequency: 125, label: '125', type: 'peaking' },
  { frequency: 250, label: '250', type: 'peaking' },
  { frequency: 500, label: '500', type: 'peaking' },
  { frequency: 1000, label: '1k', type: 'peaking' },
  { frequency: 2000, label: '2k', type: 'peaking' },
  { frequency: 4000, label: '4k', type: 'peaking' },
  { frequency: 8000, label: '8k', type: 'peaking' },
  { frequency: 16000, label: '16k', type: 'highshelf' },
];

export const EQ_PRESETS: Record<
  Exclude<EqPresetId, 'custom'>,
  { label: string; bands: EqBands10 }
> = {
  flat: { label: 'Flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  bass: { label: 'Bass Boost', bands: [6, 5.5, 4, 2, 0, 0, 0.5, 1, 1.5, 1] },
  vocal: { label: 'Vocal', bands: [-2, -1.5, -1, 1, 3.5, 4.5, 4, 2.5, 1, 0] },
  treble: { label: 'Treble', bands: [-1, -1, 0, 0, 0.5, 1.5, 3, 4.5, 6, 6.5] },
  night: { label: 'Night', bands: [2.5, 2, 1.5, 0.5, -0.5, -1, -1.5, -1, 0.5, 1.5] },
  club: { label: 'Club', bands: [5, 4.5, 3, 1, -0.5, 0.5, 2.5, 3.5, 4, 4.5] },
  acoustic: { label: 'Acoustic', bands: [3, 2, 1, 0.5, 1.5, 2, 3, 2.5, 2, 1.5] },
};

export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export const PODCAST_SPEEDS = [1, 1.25, 1.5, 2] as const;
