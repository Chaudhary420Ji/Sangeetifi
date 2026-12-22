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

const LABEL_CHANNEL_RE =
  /sonymusic|sony\s*music|t[\s-]?series|zee\s*music|\byrf\b|yash\s*raj|saregama|\btips\b|speed\s*records|vevo$|warner\s*music|universal\s*music|atlantic\s*records|republic\s*records|columbia\s*records|interscope|\blabel\b|\brecords\b|\bentertainment\b|\bstudios?\b|\bmusic\s*india\b/i;

const VERSION_SUFFIX_RE =
  /^(?:official\s*(?:lyric(?:al)?|audio|music\s*video|video|visualizer|release|full\s*song|hd|4k)?|lyric(?:al)?\s*(?:video|song)?|film\s*version|full\s*(?:song|video|audio)|audio\s*song|video\s*song|music\s*video|visualizer|remaster(?:ed)?|hd|4k|mv|ost|unplugged|acoustic|extended|from\s+.*)/i;

const LYRICS_STOP_WORDS = new Set(['the', 'a', 'an', 'of', 'in', 'to', 'and', 'for', 'from', 'feat', 'ft']);

function normText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripNoise(s: string): string {
  return s
    .replace(/\([^)]*(?:official|audio|video|lyric|lyrics|lyrical|visualizer|hd|4k|remaster|mv|explicit|clean|prod\.?|feat\.?|ft\.?|version|from\s|film|ost|full\s*song)[^)]*\)/gi, '')
    .replace(/\[[^\]]*(?:official|audio|video|lyric|lyrics|lyrical|visualizer|hd|4k|remaster|mv|explicit|clean|prod\.?|feat\.?|ft\.?|version|from\s|film|ost|full\s*song)[^\]]*\]/gi, '')
    .replace(/\s*\|\s*.*$/, '')
    .replace(/\s+(?:ft\.?|feat\.?|featuring)\s+.*$/i, '')
    .replace(/\s*[-–—]\s*(?:official|lyric|lyrical|audio|video|film\s*version|full\s*song|full\s*video|visualizer|music\s*video|remaster|hd|4k|mv|unplugged|extended).*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function matchDirectLyricsCandidate(
  list: Array<{ trackName?: string; artistName?: string; duration?: number; syncedLyrics?: string; plainLyrics?: string }>,
  track: Track,
) {
  const pipeParts = track.title.split(/\s*\|\s*/).map((p) => p.trim()).filter(Boolean);
  const headline = pipeParts[0] || track.title;
  const metaTailNorm = normText(pipeParts.slice(1).join(' '));
  const labelChannel = LABEL_CHANNEL_RE.test(track.artist || '');

  let titlePart = headline;
  let artistPart = labelChannel ? '' : track.artist || '';
  const dashParts = headline.split(/\s+[-–—]\s+/);
  if (dashParts.length >= 2) {
    const left = dashParts[0].trim();
    const right = dashParts.slice(1).join(' - ').trim();
    if (VERSION_SUFFIX_RE.test(right) || VERSION_SUFFIX_RE.test(stripNoise(right))) {
      titlePart = left;
    } else if (!VERSION_SUFFIX_RE.test(left) && left.length <= 36) {
      titlePart = right;
      if (!artistPart) artistPart = left;
    }
  }

  const cleanTitle = stripNoise(titlePart) || stripNoise(headline);
  const tNorm = normText(cleanTitle);
  const tRaw = tNorm.split(' ').filter(Boolean);
  const tTokens = tRaw.filter((w) => w.length > 1 && !LYRICS_STOP_WORDS.has(w));
  const targetTokens = new Set(tTokens.length > 0 ? tTokens : tRaw);
  const artistNorm = normText(LABEL_CHANNEL_RE.test(artistPart) ? '' : artistPart);
  const targetDur = Number(track.duration) || 0;

  let best: (typeof list)[number] | null = null;
  let bestScore = -Infinity;

  for (const item of list) {
    if (!item?.syncedLyrics && !item?.plainLyrics) continue;
    const cNorm = normText(stripNoise(item.trackName || ''));
    if (!tNorm || !cNorm) continue;

    let score = 0;
    if (tNorm === cNorm) {
      score = 120;
    } else {
      const cRaw = cNorm.split(' ').filter(Boolean);
      const cTokens = new Set(cRaw.filter((w) => w.length > 1 && !LYRICS_STOP_WORDS.has(w)));
      let shared = 0;
      for (const tok of targetTokens) if (cTokens.has(tok)) shared += 1;
      const recall = shared / Math.max(1, targetTokens.size);
      const precision = shared / Math.max(1, cTokens.size);
      if (targetTokens.size === 1) {
        if (!(shared === 1 && (cTokens.size <= 3 || cNorm.startsWith(tNorm)))) continue;
        score = 85 + precision * 25;
      } else {
        if (!(recall >= 0.75 && precision >= 0.5)) continue;
        score = (recall * 0.65 + precision * 0.35) * 105;
      }
    }

    const candArtist = normText(item.artistName || '');
    if (artistNorm && candArtist) {
      if (candArtist === artistNorm) score += 65;
      else if (candArtist.includes(artistNorm) || artistNorm.includes(candArtist)) score += 48;
      else score -= 40;
    } else if (candArtist && metaTailNorm && metaTailNorm.includes(candArtist)) {
      score += 55;
    }

    const candDur = Number(item.duration) || 0;
    if (targetDur > 30 && candDur > 0) {
      const diff = Math.abs(candDur - targetDur);
      if (diff > 28) continue;
      if (diff <= 5) score += 25;
      else if (diff <= 15) score += 12;
    }
    if (item.syncedLyrics) score += 15;
    if (score >= 85 && score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return best;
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
    const cleanTitle = stripNoise(track.title.split(/\s*\|\s*/)[0] || track.title);
    const artistHint = LABEL_CHANNEL_RE.test(track.artist || '') ? '' : track.artist;
    const q = [cleanTitle, artistHint].filter(Boolean).join(' ').trim();
    if (!q) return { syncedLyrics: null, plainLyrics: null, source: 'none' };
    const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, { signal });
    if (!res.ok) return { syncedLyrics: null, plainLyrics: null, source: 'none' };
    const list = (await res.json()) as Array<{
      trackName?: string;
      artistName?: string;
      duration?: number;
      syncedLyrics?: string;
      plainLyrics?: string;
    }>;
    const best = matchDirectLyricsCandidate(list, track);
    return {
      syncedLyrics: best?.syncedLyrics || null,
      plainLyrics: best?.plainLyrics || null,
      source: best ? 'lrclib-direct-verified' : 'none',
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
