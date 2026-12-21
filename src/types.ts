export type MediaKind = 'song' | 'podcast';

export type AudioQuality = 'auto' | 'ultra' | 'high' | 'saver';

export interface Track {
  id: string;
  title: string;
  artist: string;
  channel?: string;
  duration: number; // seconds
  thumbnail: string;
  views?: number;
  source?: string;
  addedAt?: number;
  kind?: MediaKind;
  isOfficial?: boolean;
  showName?: string;
}

export interface StreamQualityInfo {
  codec: string;
  bitrate: number | null;
  qualityLabel: string;
}

export interface FollowedArtist {
  name: string;
  thumbnail: string;
  followedAt: number;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  thumbnail?: string;
  tracks: Track[];
  createdAt: number;
  updatedAt: number;
  importedFrom?: string;
}

export interface CuratedPlaylist {
  id: string;
  title: string;
  description: string;
  thumbnail: string;
  tracks: Track[];
}

export interface HomeFeed {
  quickPicks: Track[];
  madeForYou: Track[];
  featuredPlaylists: CuratedPlaylist[];
  podcasts: Track[];
  updatedAt: string;
}

export interface LyricsResponse {
  syncedLyrics: string | null;
  plainLyrics: string | null;
  source?: string;
}

export interface LyricLine {
  time: number; // seconds
  text: string;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type NavTab = 'home' | 'search' | 'library';

export type EqPresetId = 'flat' | 'bass' | 'vocal' | 'treble' | 'night' | 'club' | 'acoustic' | 'custom';

export type EqBands10 = [number, number, number, number, number, number, number, number, number, number];

export interface EqSettings {
  enabled: boolean;
  preset: EqPresetId;
  bands: EqBands10;
  bassBoost: boolean;
  vocalClarity: boolean;
}

export type SleepTimerMode = 'off' | 'duration' | 'end-of-track';

export interface SleepTimerState {
  mode: SleepTimerMode;
  endsAt: number | null;
  totalMinutes: number | null;
  remainingSeconds: number | null;
}

export interface ToastItem {
  id: string;
  message: string;
  type: 'info' | 'success' | 'error' | 'warning';
}

export interface BackendHealth {
  ok: boolean;
  engineReady: boolean;
  fallbacksReady: number;
}

export interface BackupPayload {
  app: 'Sangeetifi';
  version: 2;
  exportedAt: string;
  likedTracks: Track[];
  playlists: Playlist[];
  followedArtists?: FollowedArtist[];
  searchHistory: string[];
}
