import type {
  AudioQuality,
  BackendHealth,
  HomeFeed,
  LyricsResponse,
  Playlist,
  StreamQualityInfo,
  Track,
} from '../types';

const DEFAULT_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
export const STORAGE_API_KEY = 'sangeetifi_api_base_v1';

// Client-side LRU cache for pre-resolved stream metadata (instant skip feel)
const preparedCache = new Map<string, { info: StreamQualityInfo; ts: number }>();
const prepareInflight = new Map<string, Promise<StreamQualityInfo | null>>();
const PREPARE_TTL_MS = 20 * 60 * 1000;

export function getApiBase(): string {
  try {
    const custom = localStorage.getItem(STORAGE_API_KEY);
    if (custom && custom.trim()) return custom.trim().replace(/\/+$/, '');
  } catch { /* ignore */ }
  return DEFAULT_API_BASE;
}

export function setCustomApiBase(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) localStorage.setItem(STORAGE_API_KEY, clean);
    else localStorage.removeItem(STORAGE_API_KEY);
  } catch { /* ignore */ }
}

export function getStreamUrl(videoId: string, quality: AudioQuality = 'auto', fallback = false): string {
  const base = getApiBase();
  const params = new URLSearchParams({ quality });
  if (fallback) params.set('fallback', '1');
  return `${base}/api/stream/${encodeURIComponent(videoId)}?${params.toString()}`;
}

export function getVideoStreamUrl(videoId: string): string {
  const base = getApiBase();
  return `${base}/api/stream-video/${encodeURIComponent(videoId)}`;
}

async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  const base = getApiBase();
  const res = await fetch(`${base}${path}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error) message = body.error;
    } catch { /* ignore */ }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export async function checkHealth(): Promise<BackendHealth> {
  return apiGet<BackendHealth>('/api/health');
}

export async function fetchHomeFeed(signal?: AbortSignal): Promise<HomeFeed> {
  return apiGet<HomeFeed>('/api/home', signal);
}

export async function searchCatalog(
  query: string,
  opts: { limit?: number; type?: 'song' | 'podcast'; signal?: AbortSignal } = {},
): Promise<Track[]> {
  const params = new URLSearchParams({
    q: query,
    limit: String(opts.limit ?? 20),
    type: opts.type ?? 'song',
  });
  const data = await apiGet<{ tracks: Track[] }>(`/api/search?${params.toString()}`, opts.signal);
  return Array.isArray(data?.tracks) ? data.tracks : [];
}

export async function fetchVibeTracks(
  mood: string,
  artist: string,
  signal?: AbortSignal,
): Promise<Track[]> {
  const params = new URLSearchParams();
  if (mood) params.set('mood', mood);
  if (artist) params.set('artist', artist);
  params.set('limit', '18');
  const data = await apiGet<{ tracks: Track[] }>(`/api/vibe?${params.toString()}`, signal);
  return Array.isArray(data?.tracks) ? data.tracks : [];
}

export async function fetchPodcastFeed(limit = 12, signal?: AbortSignal): Promise<Track[]> {
  const data = await apiGet<{ episodes: Track[] }>(`/api/podcasts?limit=${limit}`, signal);
  return Array.isArray(data?.episodes) ? data.episodes : [];
}

export async function fetchRadioTracks(videoId: string, limit = 12): Promise<Track[]> {
  const data = await apiGet<{ tracks: Track[] }>(
    `/api/radio/${encodeURIComponent(videoId)}?limit=${limit}`,
  );
  return Array.isArray(data?.tracks) ? data.tracks : [];
}

export async function importPlaylistByUrl(url: string): Promise<{
  id: string;
  title: string;
  author: string;
  thumbnail: string;
  trackCount: number;
  tracks: Track[];
}> {
  return apiGet(`/api/playlist?url=${encodeURIComponent(url)}`);
}

export function getCachedStreamQuality(videoId: string, quality: AudioQuality): StreamQualityInfo | null {
  const entry = preparedCache.get(`${videoId}:${quality}`);
  if (!entry) return null;
  if (Date.now() - entry.ts > PREPARE_TTL_MS) {
    preparedCache.delete(`${videoId}:${quality}`);
    return null;
  }
  return entry.info;
}

/**
 * Pre-resolves direct stream metadata on the backend and warms the first byte range
 * so playback starts near-instantly on track switch or hover.
 */
export async function prepareTrack(
  videoId: string,
  quality: AudioQuality = 'auto',
  warmChunk = false,
  signal?: AbortSignal,
): Promise<StreamQualityInfo | null> {
  const key = `${videoId}:${quality}`;
  const cached = getCachedStreamQuality(videoId, quality);
  if (cached) return cached;

  const existing = prepareInflight.get(key);
  if (existing && !signal) return existing;

  const task = apiGet<{
    ready: boolean;
    codec?: string;
    bitrate?: number | null;
    qualityLabel?: string;
  }>(`/api/prepare/${encodeURIComponent(videoId)}?quality=${quality}`, signal)
    .then((res) => {
      if (!res?.ready) return null;
      const info: StreamQualityInfo = {
        codec: res.codec || 'AAC',
        bitrate: res.bitrate ?? null,
        qualityLabel: res.qualityLabel || 'AAC • High',
      };
      preparedCache.set(key, { info, ts: Date.now() });
      while (preparedCache.size > 100) {
        const oldest = preparedCache.keys().next().value;
        if (oldest) preparedCache.delete(oldest);
      }

      if (warmChunk && !signal?.aborted) {
        fetch(getStreamUrl(videoId, quality), {
          headers: { Range: 'bytes=0-49151' },
          signal,
        }).catch(() => {});
      }
      return info;
    })
    .catch(() => null)
    .finally(() => {
      if (!signal) prepareInflight.delete(key);
    });

  if (!signal) prepareInflight.set(key, task);
  return task;
}

export async function fetchLyrics(track: Track, signal?: AbortSignal): Promise<LyricsResponse> {
  const params = new URLSearchParams({
    track: track.title,
    artist: track.artist,
    duration: String(Math.round(track.duration || 0)),
  });
  try {
    return await apiGet<LyricsResponse>(`/api/lyrics?${params.toString()}`, signal);
  } catch {
    const cleanTitle = track.title
      .replace(/\([^)]*(?:official|audio|video|lyric|lyrics|visualizer|hd|4k|remaster|mv)[^)]*\)/gi, '')
      .replace(/\[[^\]]*(?:official|audio|video|lyric|lyrics|visualizer|hd|4k|remaster|mv)[^\]]*\]/gi, '')
      .trim();
    const q = `${cleanTitle} ${track.artist}`.trim();
    const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, { signal });
    if (!res.ok) return { syncedLyrics: null, plainLyrics: null, source: 'none' };
    const list = (await res.json()) as Array<{ syncedLyrics?: string; plainLyrics?: string }>;
    const best = list.find((l) => l.syncedLyrics) || list.find((l) => l.plainLyrics);
    return {
      syncedLyrics: best?.syncedLyrics || null,
      plainLyrics: best?.plainLyrics || null,
      source: best ? 'lrclib-direct' : 'none',
    };
  }
}

export function playlistFromImport(data: {
  id: string;
  title: string;
  author: string;
  thumbnail: string;
  tracks: Track[];
}): Playlist {
  const now = Date.now();
  return {
    id: `pl_imp_${data.id}_${now.toString(36)}`,
    name: data.title || 'Imported Playlist',
    description: `Curated by ${data.author || 'Guest'}`,
    thumbnail: data.thumbnail || data.tracks[0]?.thumbnail || '',
    tracks: data.tracks,
    createdAt: now,
    updatedAt: now,
    importedFrom: data.id,
  };
}
