import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import ytSearch from 'yt-search';
import { extractBundleWithDaemon, warmExtractorDaemon } from './daemon.js';

export { warmExtractorDaemon };

const execFileAsync = promisify(execFile);

const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

const DEFAULT_PIPED_INSTANCES = [
  'https://api.piped.private.coffee',
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.tokhmi.xyz',
  'https://pipedapi.smnz.de',
];

const DEFAULT_INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
  'https://iv.datura.network',
];

function parseInstanceList(envVal, defaults) {
  if (!envVal || !envVal.trim()) return defaults;
  return envVal
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export const PIPED_INSTANCES = parseInstanceList(process.env.PIPED_INSTANCES, DEFAULT_PIPED_INSTANCES);
export const INVIDIOUS_INSTANCES = parseInstanceList(
  process.env.INVIDIOUS_INSTANCES,
  DEFAULT_INVIDIOUS_INSTANCES,
);

const REQUEST_TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS || 8500);
const STREAM_CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const SEARCH_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const HOME_CACHE_TTL_MS = 20 * 60 * 1000; // 20 minutes
const MAX_LRU_ITEMS = 200;

// Bounded LRU Maps for instant search & track switching + in-flight coalescing
const searchCache = new Map();
const streamCache = new Map();
const streamInflight = new Map();
const videoCache = new Map();
const videoInflight = new Map();
const metadataCache = new Map();
let homeCache = { expiresAt: 0, data: null };
let ytDlpRunner = undefined;

// Serialize yt-dlp invocations (concurrency=1) so 512MB free-tier containers never OOM
let ytDlpChain = Promise.resolve();
function withYtDlpLock(fn) {
  const run = ytDlpChain.then(fn, fn);
  ytDlpChain = run.catch(() => {});
  return run;
}

function lruGet(map, key) {
  const entry = map.get(key);
  if (!entry) return null;
  if (entry.expiresAt && entry.expiresAt <= Date.now()) {
    map.delete(key);
    return null;
  }
  // Touch to mark most recently used
  map.delete(key);
  map.set(key, entry);
  return entry;
}

function lruSet(map, key, value) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > MAX_LRU_ITEMS) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
}

export function isValidVideoId(id) {
  return typeof id === 'string' && VIDEO_ID_RE.test(id);
}

export function extractPlaylistId(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{12,}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    const list = u.searchParams.get('list');
    if (list && /^[a-zA-Z0-9_-]{10,}$/.test(list)) return list;
  } catch {
    const m = trimmed.match(/[?&]list=([a-zA-Z0-9_-]{10,})/);
    if (m) return m[1];
  }
  return null;
}

export function normalizeQuality(raw) {
  const q = String(raw || 'auto').toLowerCase();
  if (q === 'ultra' || q === 'high' || q === 'saver') return q;
  return 'auto';
}

export function formatQualityLabel(codec, bitrateKbps) {
  const c = (codec || 'AAC').toUpperCase();
  const br = Number(bitrateKbps) || 0;
  let tier = 'High';
  if (br >= 190) tier = 'Ultra';
  else if (br >= 120) tier = 'High';
  else if (br > 0 && br < 96) tier = 'Saver';
  return br > 0 ? `${c} • ${Math.round(br)}k • ${tier}` : `${c} • ${tier}`;
}

function detectCodecName(rawCodec, mimeType, ext) {
  const hay = `${rawCodec || ''} ${mimeType || ''} ${ext || ''}`.toLowerCase();
  if (hay.includes('opus')) return 'OPUS';
  if (hay.includes('flac')) return 'FLAC';
  if (hay.includes('alac')) return 'ALAC';
  if (hay.includes('mp4a') || hay.includes('aac') || hay.includes('m4a')) return 'AAC';
  if (hay.includes('webm')) return 'OPUS';
  if (hay.includes('mp3') || hay.includes('mpeg')) return 'MP3';
  return 'AAC';
}

export function bestThumbnail(videoId, candidate) {
  if (candidate && typeof candidate === 'string' && candidate.startsWith('http')) {
    return candidate;
  }
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export function highResThumbnail(videoId) {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

async function fetchJson(url, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Sangeetifi/2.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function detectYtDlp() {
  if (ytDlpRunner !== undefined) return ytDlpRunner;
  const candidates = [
    { cmd: 'yt-dlp', baseArgs: [] },
    { cmd: 'python', baseArgs: ['-m', 'yt_dlp'] },
    { cmd: 'python3', baseArgs: ['-m', 'yt_dlp'] },
  ];
  for (const c of candidates) {
    try {
      await execFileAsync(c.cmd, [...c.baseArgs, '--version'], { timeout: 5000 });
      ytDlpRunner = c;
      return ytDlpRunner;
    } catch {
      // try next candidate
    }
  }
  ytDlpRunner = null;
  return null;
}

const DEFAULT_COOKIES_PATH = '/etc/secrets/cookies.txt';
const TEMP_COOKIES_COPY = path.join(os.tmpdir(), 'sangeetifi-yt-cookies.txt');
let cookiesCache = { srcPath: null, mtimeMs: 0, usablePath: null };

export function resolveCookiesPath() {
  const candidate = (process.env.YTDLP_COOKIES_PATH || DEFAULT_COOKIES_PATH).trim();
  if (!candidate) return null;
  try {
    const stat = fs.statSync(candidate);
    if (!stat.isFile() || stat.size === 0) return null;

    if (
      cookiesCache.srcPath === candidate &&
      cookiesCache.mtimeMs === stat.mtimeMs &&
      cookiesCache.usablePath &&
      fs.existsSync(cookiesCache.usablePath)
    ) {
      return cookiesCache.usablePath;
    }

    // If mounted read-only (e.g. Render Secret Files at /etc/secrets/cookies.txt),
    // mirror to a private temp file so yt-dlp never fails with EROFS when writing cookies.
    try {
      fs.accessSync(candidate, fs.constants.W_OK);
      cookiesCache = { srcPath: candidate, mtimeMs: stat.mtimeMs, usablePath: candidate };
      return candidate;
    } catch {
      fs.copyFileSync(candidate, TEMP_COOKIES_COPY);
      try {
        fs.chmodSync(TEMP_COOKIES_COPY, 0o600);
      } catch {
        // ignore chmod errors on platforms without POSIX modes
      }
      cookiesCache = { srcPath: candidate, mtimeMs: stat.mtimeMs, usablePath: TEMP_COOKIES_COPY };
      return TEMP_COOKIES_COPY;
    }
  } catch {
    return null;
  }
}

async function runYtDlp(args, timeoutMs = 45000) {
  return withYtDlpLock(async () => {
    const runner = await detectYtDlp();
    if (!runner) throw new Error('Extractor engine unavailable');
    const cookiesPath = resolveCookiesPath();
    const baseFlags = ['--js-runtimes', 'node', '--remote-components', 'ejs:github', '--no-warnings'];
    const fullArgs = cookiesPath
      ? [...baseFlags, '--cookies', cookiesPath, ...args]
      : [...baseFlags, ...args];
    try {
      const { stdout } = await execFileAsync(runner.cmd, [...runner.baseArgs, ...fullArgs], {
        timeout: timeoutMs,
        maxBuffer: 14 * 1024 * 1024,
        windowsHide: true,
      });
      return stdout;
    } catch (err) {
      const stderr = err?.stderr ? String(err.stderr).trim().slice(0, 400) : '';
      const reason = err?.killed
        ? `Extractor timed out after ${Math.round(timeoutMs / 1000)}s`
        : stderr || (err instanceof Error ? err.message : String(err));
      throw new Error(reason);
    }
  });
}

function cleanArtistName(name) {
  if (!name) return 'Unknown Artist';
  return String(name)
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .trim();
}

function extractIdFromUrl(url) {
  if (!url) return null;
  const m = String(url).match(/(?:v=|\/watch\?v=|youtu\.be\/|\/vi\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

// ---------- Strict Official Track Filtering & Deduplication ----------

const JUNK_TERMS = [
  { term: 'mashup', re: /\bmashup\b|\bmedley\b/i },
  { term: 'slowed', re: /\bslowed\b|\bspeed\s*up\b|\bsped\s*up\b|\bnightcore\b|\breverb\b/i },
  { term: '8d', re: /\b8d\b|\b16d\b|\b3d\s*audio\b|\bdolby\s*edit\b/i },
  { term: 'lofi', re: /\blo[\s-]?fi\b/i },
  { term: 'remix', re: /\bdj\s*remix\b|\bclub\s*mix\b|\bflip\b|\bbootleg\b|\bedm\s*mix\b|\bremix\b/i },
  { term: 'cover', re: /\bcover\b|\bkaraoke\b|\binstrumental\s*cover\b|\bpiano\s*cover\b|\bguitar\s*cover\b/i },
  { term: 'status', re: /\bwhatsapp\s*status\b|\blyrical\s*status\b|\bstatus\s*video\b|\b#shorts\b|\bshorts\b|\breels\b/i },
  { term: 'reaction', re: /\breaction\b|\breacting\b|\breview\b/i },
  { term: 'jukebox', re: /\bjukebox\b|\bnon[\s-]?stop\b|\b1\s*hour\b|\b2\s*hour\b|\bfull\s*album\b|\bplaylist\b|\bcompilation\b|\bbest\s*songs\s*of\b|\btop\s*\d+\s*songs\b|\bbest\s*hits\b/i },
  { term: 'bass', re: /\bbass\s*boosted\b/i },
  { term: 'tiktok', re: /\btik[\s-]?tok\b/i },
];

function userAllowedTerms(query) {
  const q = String(query || '').toLowerCase();
  const allowed = new Set();
  for (const { term } of JUNK_TERMS) {
    if (q.includes(term) || (term === 'lofi' && q.includes('lo-fi'))) {
      allowed.add(term);
    }
  }
  return allowed;
}

function normalizeTitleFingerprint(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 48);
}

function scoreOfficialTrack(track, rawChannel, allowedTerms) {
  const title = String(track.title || '');
  const ch = String(rawChannel || track.channel || '');
  const combined = `${title} ${ch}`;

  // Hard-filter unwanted junk unless user explicitly asked for it
  for (const { term, re } of JUNK_TERMS) {
    if (!allowedTerms.has(term) && re.test(title)) {
      return -100;
    }
  }

  // Filter out extreme durations for standard music queries (allow jukeboxes only if requested)
  if (!allowedTerms.has('jukebox')) {
    if (track.duration > 0 && (track.duration < 70 || track.duration > 600)) {
      return -60;
    }
  }

  let score = 0;

  // Strongly reward official sources
  if (/-\s*topic$/i.test(ch)) score += 65;
  if (/vevo$/i.test(ch)) score += 60;
  if (/\bofficial\s*(audio|music\s*video|video|lyric\s*video|release)\b/i.test(title)) score += 40;
  if (/\b(records|music|entertainment|label|studio|studios|sony|universal|warner|t-series|zee\s*music|yrf|saregama|republic|atlantic|columbia|interscope)\b/i.test(ch)) {
    score += 22;
  }
  if (track.duration >= 130 && track.duration <= 360) score += 16;

  // Slight boost for real view counts
  if (track.views > 50_000_000) score += 18;
  else if (track.views > 5_000_000) score += 12;
  else if (track.views > 500_000) score += 6;

  // Penalize lyric re-uploads / fan edits
  if (/\blyrics?\b/i.test(title) && !/official/i.test(combined)) score -= 18;
  if (/\b(live|concert|festival|acoustic\s*session|unplugged)\b/i.test(title) && !allowedTerms.has('cover')) {
    score -= 10;
  }

  return score;
}

function filterAndRankOfficialTracks(tracks, query, limit) {
  const allowed = userAllowedTerms(query);
  const scored = tracks
    .map((t) => ({ track: t, score: scoreOfficialTrack(t, t.channel, allowed) }))
    .filter((entry) => entry.score > -40);

  // If strict filter wiped everything, fall back gently to original list without hard junk
  const pool =
    scored.length >= Math.min(3, tracks.length)
      ? scored
      : tracks.map((t) => ({ track: t, score: 0 }));

  pool.sort((a, b) => b.score - a.score);

  const seen = new Set();
  const deduped = [];
  for (const { track } of pool) {
    const fp = normalizeTitleFingerprint(track.title);
    if (fp && seen.has(fp)) continue;
    if (fp) seen.add(fp);
    deduped.push(track);
    if (deduped.length >= limit) break;
  }
  return deduped;
}

// ---------- Normalization Helpers ----------

function normalizeYtDlpEntry(entry, kind = 'song') {
  const id = isValidVideoId(entry?.id) ? entry.id : extractIdFromUrl(entry?.url);
  if (!id) return null;
  const duration = Number(entry?.duration) || 0;
  const thumbList = Array.isArray(entry?.thumbnails) ? entry.thumbnails : [];
  const chosenThumb =
    thumbList.length > 0 ? thumbList[thumbList.length - 1]?.url : entry?.thumbnail;
  const rawChannel = String(entry?.uploader || entry?.channel || '').trim();
  const isOfficial =
    /-\s*topic$/i.test(rawChannel) ||
    /vevo$/i.test(rawChannel) ||
    /\bofficial\s*(audio|music\s*video|video|release)\b/i.test(String(entry?.title || ''));
  return {
    id,
    title: String(entry?.title || 'Untitled').trim(),
    artist: cleanArtistName(entry?.artist || rawChannel),
    channel: rawChannel,
    duration: Math.max(0, Math.round(duration)),
    thumbnail: bestThumbnail(id, chosenThumb),
    views: Number(entry?.view_count) || 0,
    source: 'primary',
    kind,
    isOfficial,
    ...(kind === 'podcast' ? { showName: cleanArtistName(rawChannel) } : {}),
  };
}

function normalizePipedItem(item, kind = 'song') {
  const id = extractIdFromUrl(item?.url) || (isValidVideoId(item?.id) ? item.id : null);
  if (!id) return null;
  if (item?.type && item.type !== 'stream') return null;
  const duration = Number(item?.duration) || 0;
  if (duration < 0) return null;
  const rawChannel = String(item?.uploaderName || item?.author || '').trim();
  const isOfficial =
    Boolean(item?.uploaderVerified) ||
    /-\s*topic$/i.test(rawChannel) ||
    /vevo$/i.test(rawChannel) ||
    /\bofficial\s*(audio|music\s*video|video|release)\b/i.test(String(item?.title || ''));
  return {
    id,
    title: String(item?.title || 'Untitled').trim(),
    artist: cleanArtistName(rawChannel),
    channel: rawChannel,
    duration: Math.max(0, Math.round(duration)),
    thumbnail: bestThumbnail(id, item?.thumbnail),
    views: Number(item?.views) || 0,
    source: 'fallback-a',
    kind,
    isOfficial,
    ...(kind === 'podcast' ? { showName: cleanArtistName(rawChannel) } : {}),
  };
}

function normalizeInvidiousItem(item, kind = 'song') {
  const id = isValidVideoId(item?.videoId) ? item.videoId : null;
  if (!id) return null;
  const thumbs = Array.isArray(item?.videoThumbnails) ? item.videoThumbnails : [];
  const preferredThumb =
    thumbs.find((t) => t.quality === 'high' || t.quality === 'medium')?.url || thumbs[0]?.url;
  const rawChannel = String(item?.author || '').trim();
  return {
    id,
    title: String(item?.title || 'Untitled').trim(),
    artist: cleanArtistName(rawChannel),
    channel: rawChannel,
    duration: Math.max(0, Math.round(Number(item?.lengthSeconds) || 0)),
    thumbnail: bestThumbnail(id, preferredThumb),
    views: Number(item?.viewCount) || 0,
    source: 'fallback-b',
    kind,
    isOfficial: Boolean(item?.authorVerified) || /-\s*topic$/i.test(rawChannel) || /vevo$/i.test(rawChannel),
    ...(kind === 'podcast' ? { showName: cleanArtistName(rawChannel) } : {}),
  };
}

// ---------- Search ----------

function normalizeYtSearchItem(item, kind = 'song') {
  const id = isValidVideoId(item?.videoId) ? item.videoId : extractIdFromUrl(item?.url);
  if (!id) return null;
  const duration = Math.max(0, Math.round(Number(item?.seconds ?? item?.duration?.seconds) || 0));
  if (duration <= 0) return null; // skip livestreams
  const rawChannel = String(item?.author?.name || '').trim();
  const title = String(item?.title || 'Untitled').trim();
  const isOfficial =
    /-\s*topic$/i.test(rawChannel) ||
    /vevo$/i.test(rawChannel) ||
    /\bofficial\s*(audio|music\s*video|video|release)\b/i.test(title);
  return {
    id,
    title,
    artist: cleanArtistName(rawChannel),
    channel: rawChannel,
    duration,
    thumbnail: bestThumbnail(id, item?.thumbnail || item?.image),
    views: Number(item?.views) || 0,
    source: 'yt-search',
    kind,
    isOfficial,
    ...(kind === 'podcast' ? { showName: cleanArtistName(rawChannel) } : {}),
  };
}

function parseDurationText(text) {
  if (!text || typeof text !== 'string') return 0;
  const parts = text.trim().split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function parseViewsText(text) {
  if (!text || typeof text !== 'string') return 0;
  const digits = text.replace(/[^0-9]/g, '');
  return digits ? Number(digits) || 0 : 0;
}

async function searchWithInnertube(query, limit, kind = 'song') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20250101.00.00',
            hl: 'en',
            gl: 'US',
          },
        },
        query,
        params: 'EgIQAQ%3D%3D', // videos only
      }),
    });
    if (!res.ok) throw new Error(`Innertube HTTP ${res.status}`);
    const data = await res.json();
    const sections =
      data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
        ?.contents || [];
    const results = [];
    for (const section of sections) {
      const contents = section?.itemSectionRenderer?.contents || [];
      for (const c of contents) {
        const vr = c?.videoRenderer;
        if (!vr?.videoId || !isValidVideoId(vr.videoId)) continue;
        const duration = parseDurationText(vr.lengthText?.simpleText);
        if (duration <= 0) continue; // skip livestreams
        const title =
          vr.title?.runs?.map((r) => r.text).join('') || vr.title?.simpleText || 'Untitled';
        const rawChannel =
          vr.ownerText?.runs?.[0]?.text || vr.longBylineText?.runs?.[0]?.text || 'Unknown Artist';
        const badges = Array.isArray(vr.ownerBadges) ? vr.ownerBadges : [];
        const verified = badges.some((b) =>
          String(b?.metadataBadgeRenderer?.style || '').includes('VERIFIED'),
        );
        const thumbs = Array.isArray(vr.thumbnail?.thumbnails) ? vr.thumbnail.thumbnails : [];
        const thumbUrl = thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : undefined;
        const isOfficial =
          verified ||
          /-\s*topic$/i.test(rawChannel) ||
          /vevo$/i.test(rawChannel) ||
          /\bofficial\s*(audio|music\s*video|video|release)\b/i.test(title);
        results.push({
          id: vr.videoId,
          title: String(title).trim(),
          artist: cleanArtistName(rawChannel),
          channel: String(rawChannel).trim(),
          duration,
          thumbnail: bestThumbnail(vr.videoId, thumbUrl),
          views: parseViewsText(vr.viewCountText?.simpleText),
          source: 'innertube',
          kind,
          isOfficial,
          ...(kind === 'podcast' ? { showName: cleanArtistName(rawChannel) } : {}),
        });
        if (results.length >= limit) return results;
      }
    }
    return results;
  } finally {
    clearTimeout(timer);
  }
}

async function searchWithYtSearch(query, limit, kind = 'song') {
  const res = await ytSearch({ query, hl: 'en', gl: 'US' });
  const videos = Array.isArray(res?.videos) ? res.videos : [];
  return videos
    .map((v) => normalizeYtSearchItem(v, kind))
    .filter(Boolean)
    .slice(0, limit);
}

async function searchWithYtDlp(query, limit, kind = 'song') {
  const safeLimit = Math.min(Math.max(Number(limit) || 18, 1), 36);
  const stdout = await runYtDlp([
    `ytsearch${safeLimit}:${query}`,
    '--dump-json',
    '--flat-playlist',
    '--no-warnings',
    '--ignore-errors',
    '--skip-download',
  ]);
  const tracks = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line);
      const t = normalizeYtDlpEntry(entry, kind);
      if (t && t.title !== '[Deleted video]' && t.title !== '[Private video]') {
        tracks.push(t);
      }
    } catch {
      // ignore malformed line
    }
  }
  return tracks;
}

async function searchWithPiped(query, limit, kind = 'song') {
  const filters = kind === 'podcast' ? ['videos'] : ['music_songs', 'videos'];
  for (const instance of PIPED_INSTANCES) {
    for (const filter of filters) {
      try {
        const data = await fetchJson(
          `${instance}/search?q=${encodeURIComponent(query)}&filter=${filter}`,
          6500,
        );
        const items = Array.isArray(data?.items) ? data.items : [];
        const tracks = items
          .map((item) => normalizePipedItem(item, kind))
          .filter(Boolean)
          .slice(0, limit);
        if (tracks.length > 0) return tracks;
      } catch {
        // try next
      }
    }
  }
  throw new Error('All search sources failed');
}

async function searchWithInvidious(query, limit, kind = 'song') {
  for (const instance of INVIDIOUS_INSTANCES) {
    try {
      const data = await fetchJson(
        `${instance}/api/v1/search?q=${encodeURIComponent(query)}&type=video`,
        6000,
      );
      const items = Array.isArray(data) ? data : [];
      const tracks = items
        .map((item) => normalizeInvidiousItem(item, kind))
        .filter(Boolean)
        .slice(0, limit);
      if (tracks.length > 0) return tracks;
    } catch {
      // try next
    }
  }
  throw new Error('All fallback search sources failed');
}

export async function searchTracks(query, limit = 20, { type = 'song', strictOfficial = true } = {}) {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return [];
  const kind = type === 'podcast' ? 'podcast' : 'song';
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 32);

  // Instant 30-min LRU cache hit
  const cacheKey = `${kind}:${strictOfficial ? '1' : '0'}:${safeLimit}:${cleanQuery.toLowerCase()}`;
  const cached = lruGet(searchCache, cacheKey);
  if (cached?.data) return cached.data;

  // Fetch slightly more candidates so official-track filtering stays rich
  const fetchLimit = kind === 'song' && strictOfficial ? Math.min(34, Math.ceil(safeLimit * 1.6)) : safeLimit;
  const searchPrompt =
    kind === 'podcast' && !/podcast|episode/i.test(cleanQuery)
      ? `${cleanQuery} full podcast episode`
      : cleanQuery;

  // Direct Innertube JSON API first (~400-800ms, ~10MB RAM, zero HTML scraping!), then fallbacks
  const strategies = [
    () => searchWithInnertube(searchPrompt, fetchLimit, kind),
    () => searchWithYtSearch(searchPrompt, fetchLimit, kind),
    () => searchWithPiped(searchPrompt, fetchLimit, kind),
    () => searchWithInvidious(searchPrompt, fetchLimit, kind),
    () => searchWithYtDlp(searchPrompt, fetchLimit, kind),
  ];

  let lastErr = null;
  for (const strategy of strategies) {
    try {
      const rawResults = await strategy();
      if (rawResults.length > 0) {
        const finalTracks =
          kind === 'song' && strictOfficial
            ? filterAndRankOfficialTracks(rawResults, cleanQuery, safeLimit)
            : rawResults
                .filter((t) => kind !== 'podcast' || t.duration >= 180)
                .slice(0, safeLimit);
        for (const t of finalTracks) {
          lruSet(metadataCache, t.id, { ...t, cachedAt: Date.now() });
        }
        lruSet(searchCache, cacheKey, {
          data: finalTracks,
          expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
        });
        return finalTracks;
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Search failed across all sources');
}

// ---------- High-Fidelity Audio Stream Resolution ----------

function ytDlpFormatForQuality(quality) {
  switch (quality) {
    case 'saver':
      return 'bestaudio[abr<=96]/bestaudio[ext=m4a][abr<=128]/bestaudio[ext=webm]/bestaudio/best';
    case 'high':
      return 'bestaudio[acodec=opus][abr<=165]/bestaudio[ext=m4a][abr<=165]/bestaudio[ext=webm]/bestaudio/best';
    case 'ultra':
    case 'auto':
    default:
      // Prefer highest-bitrate Opus/WebM or AAC/M4A with zero re-encoding
      return 'bestaudio[acodec=opus][abr>=128]/bestaudio[ext=m4a][abr>=128]/bestaudio[acodec=opus]/bestaudio[ext=m4a]/bestaudio/best';
  }
}

function pickBestAudioStream(streams, quality = 'auto') {
  if (!Array.isArray(streams) || streams.length === 0) return null;
  const usable = streams.filter((s) => s?.url && !s.videoOnly);
  if (usable.length === 0) return null;

  const scored = usable.map((s) => {
    const mime = String(s.mimeType || s.type || '').toLowerCase();
    const bitrateKbps = Number(s.bitrate || 0) / (Number(s.bitrate || 0) > 1000 ? 1000 : 1);
    let score = 0;

    if (quality === 'saver') {
      if (bitrateKbps > 0 && bitrateKbps <= 80) score += 450;
      else if (bitrateKbps <= 128) score += 250;
      score -= Math.max(0, bitrateKbps - 128);
    } else {
      if (mime.includes('opus') || mime.includes('webm')) score += 420;
      if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('mp4a')) score += 410;
      score += Math.min(bitrateKbps * 2, 640);
    }
    return { stream: s, score, bitrateKbps };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0];
}

function cacheDaemonBundle(videoId, bundle) {
  if (!bundle?.ok) return;
  const expiresAt = Date.now() + STREAM_CACHE_TTL_MS;
  const rawTrack = bundle.track || {};
  const normTrack = {
    id: videoId,
    title: String(rawTrack.title || 'Untitled').trim(),
    artist: cleanArtistName(rawTrack.artist || rawTrack.channel),
    channel: String(rawTrack.channel || '').trim(),
    duration: Math.max(0, Math.round(Number(rawTrack.duration) || 0)),
    thumbnail: bestThumbnail(videoId, rawTrack.thumbnail),
    views: Number(rawTrack.views) || 0,
    source: 'primary',
    kind: 'song',
  };
  lruSet(metadataCache, videoId, { ...normTrack, cachedAt: Date.now() });

  // Populate ALL 4 audio quality tiers + backup candidates from the single extraction!
  for (const tier of ['auto', 'ultra', 'high', 'saver']) {
    const rawList = Array.isArray(bundle.audioCandidates?.[tier]) && bundle.audioCandidates[tier].length > 0
      ? bundle.audioCandidates[tier]
      : bundle.audio?.[tier]
        ? [bundle.audio[tier]]
        : [];
    const normalizedCandidates = rawList
      .filter((a) => a?.url)
      .map((a) => ({
        url: a.url,
        mimeType: a.mimeType,
        codec: a.codec,
        bitrate: a.bitrate || undefined,
        qualityLabel: formatQualityLabel(a.codec, a.bitrate),
        contentLength: a.contentLength || undefined,
        source: 'primary',
        headers: a.headers || {},
        track: normTrack,
      }));
    if (normalizedCandidates.length > 0) {
      lruSet(streamCache, `${videoId}:${tier}`, {
        data: {
          ...normalizedCandidates[0],
          candidates: normalizedCandidates,
        },
        expiresAt,
      });
    }
  }

  // Also cache 720p video URL so toggling Song -> Video is 0ms instant!
  if (bundle.video?.url) {
    lruSet(videoCache, videoId, {
      data: {
        url: bundle.video.url,
        mimeType: bundle.video.mimeType,
        contentLength: bundle.video.contentLength || undefined,
        resolution: bundle.video.resolution || '720p',
        headers: bundle.video.headers || {},
        source: 'primary-video',
      },
      expiresAt,
    });
  }
}

async function resolveBundleWithDaemon(videoId) {
  const cookiesPath = resolveCookiesPath();
  const bundle = await withYtDlpLock(() => extractBundleWithDaemon(videoId, cookiesPath, 45_000));
  if (!bundle) throw new Error('Daemon unavailable');
  cacheDaemonBundle(videoId, bundle);
  return bundle;
}

async function resolveWithYtDlp(videoId, quality) {
  // Prefer warm persistent daemon (skips Python/module boot & caches audio+video together)
  try {
    await resolveBundleWithDaemon(videoId);
    const cached = lruGet(streamCache, `${videoId}:${quality}`);
    if (cached?.data) return cached.data;
  } catch (daemonErr) {
    const msg = String(daemonErr?.message || '');
    if (msg.includes('Sign in to confirm') || msg.includes('timed out')) {
      throw daemonErr;
    }
  }

  const stdout = await runYtDlp(
    [
      `https://www.youtube.com/watch?v=${videoId}`,
      '-f',
      ytDlpFormatForQuality(quality),
      '-J',
      '--no-playlist',
      '--no-check-formats',
      '--extractor-args',
      'youtube:skip=translated_subs,hls,dash',
    ],
    45000,
  );
  const info = JSON.parse(stdout);
  const url = info?.url;
  if (!url) throw new Error('Stream unavailable');
  const ext = String(info?.ext || 'm4a').toLowerCase();
  const rawCodec = String(info?.acodec || '');
  const mimeType =
    ext === 'webm' || ext === 'opus'
      ? 'audio/webm'
      : ext === 'm4a' || ext === 'mp4'
        ? 'audio/mp4'
        : 'audio/mpeg';
  const bitrateKbps = Math.round(Number(info?.abr || info?.tbr || 0));
  const codec = detectCodecName(rawCodec, mimeType, ext);
  const track = normalizeYtDlpEntry(info);
  if (track) lruSet(metadataCache, videoId, { ...track, cachedAt: Date.now() });

  return {
    url,
    mimeType,
    codec,
    bitrate: bitrateKbps || undefined,
    qualityLabel: formatQualityLabel(codec, bitrateKbps),
    contentLength: Number(info?.filesize || info?.filesize_approx || 0) || undefined,
    source: 'primary',
    headers: info?.http_headers || {},
    track,
  };
}

async function resolveWithPiped(videoId, quality, skipSources = new Set()) {
  for (const instance of PIPED_INSTANCES) {
    const sourceKey = `piped:${new URL(instance).hostname}`;
    if (skipSources.has(sourceKey)) continue;
    try {
      const data = await fetchJson(`${instance}/streams/${videoId}`, 6500);
      const picked = pickBestAudioStream(data?.audioStreams, quality);
      if (!picked?.stream?.url) continue;
      const mimeType = String(picked.stream.mimeType || 'audio/mp4').split(';')[0].trim();
      const codec = detectCodecName(picked.stream.codec, mimeType, '');
      const bitrateKbps = Math.round(picked.bitrateKbps);
      const track = {
        id: videoId,
        title: String(data?.title || 'Untitled').trim(),
        artist: cleanArtistName(data?.uploader),
        channel: String(data?.uploader || '').trim(),
        duration: Math.max(0, Math.round(Number(data?.duration) || 0)),
        thumbnail: bestThumbnail(videoId, data?.thumbnailUrl),
        views: Number(data?.views) || 0,
        source: sourceKey,
        kind: 'song',
      };
      lruSet(metadataCache, videoId, { ...track, cachedAt: Date.now() });
      return {
        url: picked.stream.url,
        mimeType,
        codec,
        bitrate: bitrateKbps || undefined,
        qualityLabel: formatQualityLabel(codec, bitrateKbps),
        source: sourceKey,
        headers: {},
        track,
      };
    } catch {
      // try next
    }
  }
  throw new Error('Fallback audio sources unavailable');
}

async function resolveWithInvidious(videoId, quality, skipSources = new Set()) {
  for (const instance of INVIDIOUS_INSTANCES) {
    const sourceKey = `invidious:${new URL(instance).hostname}`;
    if (skipSources.has(sourceKey)) continue;
    try {
      const data = await fetchJson(`${instance}/api/v1/videos/${videoId}`, 6000);
      const audioFormats = (Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : []).filter(
        (f) => String(f?.type || '').startsWith('audio/'),
      );
      const picked = pickBestAudioStream(audioFormats, quality);
      if (!picked?.stream?.url) continue;
      const mimeType = String(picked.stream.type || 'audio/mp4').split(';')[0].trim();
      const codec = detectCodecName(picked.stream.encoding, mimeType, '');
      const bitrateKbps = Math.round(picked.bitrateKbps);
      const track = normalizeInvidiousItem(data);
      if (track) lruSet(metadataCache, videoId, { ...track, cachedAt: Date.now() });
      return {
        url: picked.stream.url,
        mimeType,
        codec,
        bitrate: bitrateKbps || undefined,
        qualityLabel: formatQualityLabel(codec, bitrateKbps),
        contentLength: Number(picked.stream.clen) || undefined,
        source: sourceKey,
        headers: {},
        track,
      };
    } catch {
      // try next
    }
  }
  throw new Error('Secondary fallback audio sources unavailable');
}

export async function resolveAudioStream(
  videoId,
  { quality = 'auto', forceRefresh = false, skipSources = new Set() } = {},
) {
  if (!isValidVideoId(videoId)) throw new Error('Invalid track ID');
  const normQ = normalizeQuality(quality);
  const cacheKey = `${videoId}:${normQ}`;

  const cached = lruGet(streamCache, cacheKey);
  if (!forceRefresh && cached && !skipSources.has(cached.data.source)) {
    return cached.data;
  }

  // Coalesce concurrent requests (e.g. /api/prepare + /api/stream) into one extraction
  if (!forceRefresh && skipSources.size === 0 && streamInflight.has(cacheKey)) {
    return streamInflight.get(cacheKey);
  }

  const task = (async () => {
    const resolvers = [];
    if (!skipSources.has('primary')) resolvers.push(() => resolveWithYtDlp(videoId, normQ));
    resolvers.push(() => resolveWithPiped(videoId, normQ, skipSources));
    resolvers.push(() => resolveWithInvidious(videoId, normQ, skipSources));

    let firstErr = null;
    let lastErr = null;
    for (const resolver of resolvers) {
      try {
        const result = await resolver();
        lruSet(streamCache, cacheKey, {
          data: result,
          expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
        });
        return result;
      } catch (err) {
        if (!firstErr) firstErr = err;
        lastErr = err;
      }
    }
    throw firstErr || lastErr || new Error('Could not resolve audio stream');
  })();

  if (!forceRefresh && skipSources.size === 0) {
    streamInflight.set(cacheKey, task);
    task.finally(() => streamInflight.delete(cacheKey));
  }
  return task;
}

// ---------- Official Video Stream Resolution (Synced Song | Video Mode) ----------

export async function resolveVideoStream(videoId, { forceRefresh = false } = {}) {
  if (!isValidVideoId(videoId)) throw new Error('Invalid track ID');
  const cached = lruGet(videoCache, videoId);
  if (!forceRefresh && cached) return cached.data;

  if (!forceRefresh && videoInflight.has(videoId)) {
    return videoInflight.get(videoId);
  }

  const task = (async () => {
    // Try warm persistent daemon first (usually instant hit if audio already played!)
    try {
      await resolveBundleWithDaemon(videoId);
      const hit = lruGet(videoCache, videoId);
      if (hit?.data) return hit.data;
    } catch {
      // fall through to CLI fallback
    }

    // Video mode plays muted alongside the high-fidelity Web Audio deck,
    // so adaptive video-only MP4/WebM (<=720p) gives crisp playback on every track!
    const stdout = await runYtDlp(
      [
        `https://www.youtube.com/watch?v=${videoId}`,
        '-f',
        'bestvideo[ext=mp4][height<=720]/bestvideo[ext=webm][height<=720]/bestvideo[height<=720]/best[ext=mp4]/best',
        '-J',
        '--no-playlist',
        '--no-check-formats',
        '--extractor-args',
        'youtube:skip=translated_subs,hls,dash',
      ],
      45000,
    );
    const info = JSON.parse(stdout);
    const url = info?.url;
    if (!url) throw new Error('Video stream unavailable');
    const result = {
      url,
      mimeType: info?.ext === 'webm' ? 'video/webm' : 'video/mp4',
      contentLength: Number(info?.filesize || info?.filesize_approx || 0) || undefined,
      resolution: info?.height ? `${info.height}p` : 'HD',
      headers: info?.http_headers || {},
      source: 'primary-video',
    };
    lruSet(videoCache, videoId, {
      data: result,
      expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
    });
    return result;
  })();

  if (!forceRefresh) {
    videoInflight.set(videoId, task);
    task.finally(() => videoInflight.delete(videoId));
  }
  return task;
}

// ---------- Metadata, Radio, Mood+Artist Vibe & Podcasts ----------

export async function getTrackMetadata(videoId) {
  if (!isValidVideoId(videoId)) throw new Error('Invalid track ID');
  const cached = lruGet(metadataCache, videoId);
  if (cached && Date.now() - cached.cachedAt < 60 * 60 * 1000) {
    return cached;
  }
  const streamInfo = await resolveAudioStream(videoId);
  return (
    streamInfo.track || {
      id: videoId,
      title: 'Unknown Track',
      artist: 'Unknown Artist',
      channel: '',
      duration: 0,
      thumbnail: highResThumbnail(videoId),
      views: 0,
      source: streamInfo.source,
      kind: 'song',
    }
  );
}

export async function getRelatedTracks(videoId, limit = 12) {
  if (!isValidVideoId(videoId)) throw new Error('Invalid track ID');
  const safeLimit = Math.min(Math.max(Number(limit) || 12, 1), 25);

  const meta = lruGet(metadataCache, videoId);
  const isPodcast = meta?.kind === 'podcast';

  if (PIPED_INSTANCES[0] && !isPodcast) {
    try {
      const data = await fetchJson(`${PIPED_INSTANCES[0]}/streams/${videoId}`, 4000);
      const related = (Array.isArray(data?.relatedStreams) ? data.relatedStreams : [])
        .map((r) => normalizePipedItem(r, 'song'))
        .filter((t) => t && t.id !== videoId && t.duration >= 90 && t.duration <= 600);
      const clean = filterAndRankOfficialTracks(related, meta?.title || '', safeLimit);
      if (clean.length > 0) return clean;
    } catch {
      // fall through
    }
  }

  if (meta) {
    const query = isPodcast
      ? `${meta.showName || meta.artist} podcast episode`
      : `${meta.artist !== 'Unknown Artist' ? meta.artist : meta.title} official audio`;
    const found = await searchTracks(query, safeLimit + 6, {
      type: isPodcast ? 'podcast' : 'song',
      strictOfficial: !isPodcast,
    });
    return found.filter((t) => t.id !== videoId).slice(0, safeLimit);
  }

  return [];
}

const MOOD_QUERY_MAP = {
  chill: 'chill smooth official audio',
  'late night': 'late night moody official audio',
  'high energy': 'upbeat energetic official audio',
  workout: 'workout hype gym official audio',
  focus: 'instrumental focus study official audio',
  romantic: 'romantic love song official audio',
  'road trip': 'feel good drive official audio',
  melancholic: 'emotional heartfelt ballad official audio',
  party: 'dance floor party hit official audio',
};

export async function getVibeTracks({ mood, artist, limit = 18 }) {
  const cleanMood = String(mood || '').trim().toLowerCase();
  const cleanArtist = String(artist || '').trim();
  const moodHint = MOOD_QUERY_MAP[cleanMood] || (cleanMood ? `${cleanMood} official audio` : 'official audio');
  const query = [cleanArtist, moodHint].filter(Boolean).join(' ');
  const tracks = await searchTracks(query, Math.min(limit, 24), {
    type: 'song',
    strictOfficial: true,
  });
  return tracks;
}

export async function getPodcastFeed(limit = 12) {
  const queries = [
    'technology science podcast full episode',
    'mindset creativity interview podcast episode',
  ];
  const results = await Promise.allSettled(
    queries.map((q) => searchTracks(q, Math.ceil(limit / 2) + 2, { type: 'podcast', strictOfficial: false })),
  );
  const episodes = [];
  const seen = new Set();
  for (const r of results) {
    if (r.status === 'fulfilled') {
      for (const ep of r.value) {
        if (!seen.has(ep.id)) {
          seen.add(ep.id);
          episodes.push(ep);
        }
      }
    }
  }
  return episodes.slice(0, limit);
}

// ---------- Playlists ----------

async function getPlaylistWithYtDlp(playlistId) {
  const stdout = await runYtDlp(
    [
      `https://www.youtube.com/playlist?list=${playlistId}`,
      '--flat-playlist',
      '-J',
      '--no-warnings',
      '--ignore-errors',
    ],
    35000,
  );
  const data = JSON.parse(stdout);
  const entries = Array.isArray(data?.entries) ? data.entries : [];
  const tracks = entries
    .map((e) => normalizeYtDlpEntry(e, 'song'))
    .filter((t) => t && t.title !== '[Deleted video]' && t.title !== '[Private video]');
  if (tracks.length === 0) throw new Error('Playlist returned no playable tracks');
  return {
    id: playlistId,
    title: String(data?.title || 'Imported Playlist').trim(),
    author: cleanArtistName(data?.uploader || data?.channel || 'Curator'),
    thumbnail: tracks[0]?.thumbnail || highResThumbnail(tracks[0].id),
    trackCount: tracks.length,
    tracks,
  };
}

async function getPlaylistWithPiped(playlistId) {
  for (const instance of PIPED_INSTANCES) {
    try {
      const data = await fetchJson(`${instance}/playlists/${playlistId}`, 10000);
      const tracks = (Array.isArray(data?.relatedStreams) ? data.relatedStreams : [])
        .map((item) => normalizePipedItem(item, 'song'))
        .filter(Boolean);
      if (tracks.length === 0) continue;
      return {
        id: playlistId,
        title: String(data?.name || 'Imported Playlist').trim(),
        author: cleanArtistName(data?.uploader || 'Curator'),
        thumbnail: bestThumbnail(tracks[0].id, data?.thumbnailUrl || tracks[0].thumbnail),
        trackCount: tracks.length,
        tracks,
      };
    } catch {
      // try next
    }
  }
  throw new Error('Could not load playlist');
}

export async function getPlaylist(urlOrId) {
  const playlistId = extractPlaylistId(urlOrId);
  if (!playlistId) throw new Error('Invalid playlist URL or ID');

  const strategies = [
    () => getPlaylistWithYtDlp(playlistId),
    () => getPlaylistWithPiped(playlistId),
  ];

  let lastErr = null;
  for (const strategy of strategies) {
    try {
      return await strategy();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Failed to import playlist');
}

// ---------- Home Discovery Feed ----------

export async function getHomeFeed() {
  if (homeCache.data && homeCache.expiresAt > Date.now()) {
    return homeCache.data;
  }

  const [quickRes, trendRes, madeRes, chillRes, podcastRes] = await Promise.allSettled([
    searchTracks('top global hit songs official audio 2025 2026', 10, { strictOfficial: true }),
    searchTracks('new music release official audio', 10, { strictOfficial: true }),
    searchTracks('indie pop soul essentials official audio', 10, { strictOfficial: true }),
    searchTracks('late night rnb chill official audio', 10, { strictOfficial: true }),
    getPodcastFeed(8),
  ]);

  const quickPicks = quickRes.status === 'fulfilled' ? quickRes.value : [];
  const trending = trendRes.status === 'fulfilled' ? trendRes.value : [];
  const madeForYou = madeRes.status === 'fulfilled' ? madeRes.value : [];
  const lateNight = chillRes.status === 'fulfilled' ? chillRes.value : [];
  const podcasts = podcastRes.status === 'fulfilled' ? podcastRes.value : [];

  const featuredPlaylists = [
    trending.length > 0 && {
      id: 'curated-fresh-drops',
      title: 'Fresh Releases',
      description: `${trending.length} official tracks curated daily`,
      thumbnail: trending[0]?.thumbnail || '',
      tracks: trending,
    },
    madeForYou.length > 0 && {
      id: 'curated-made-for-you',
      title: 'Made For You',
      description: `Handpicked studio essentials · ${madeForYou.length} tracks`,
      thumbnail: madeForYou[0]?.thumbnail || '',
      tracks: madeForYou,
    },
    lateNight.length > 0 && {
      id: 'curated-after-hours',
      title: 'After Hours',
      description: `Smooth late-night listening · ${lateNight.length} tracks`,
      thumbnail: lateNight[0]?.thumbnail || '',
      tracks: lateNight,
    },
  ].filter(Boolean);

  const data = {
    quickPicks,
    madeForYou,
    featuredPlaylists,
    podcasts,
    updatedAt: new Date().toISOString(),
  };

  if (data.quickPicks.length > 0 || data.featuredPlaylists.length > 0) {
    homeCache = { data, expiresAt: Date.now() + HOME_CACHE_TTL_MS };
  }
  return data;
}

// ---------- High-Accuracy Synced Lyrics (LRCLIB) ----------

const LABEL_CHANNEL_RE =
  /sonymusic|sony\s*music|t[\s-]?series|zee\s*music|\byrf\b|yash\s*raj|saregama|\btips\b|speed\s*records|vevo$|warner\s*music|universal\s*music|atlantic\s*records|republic\s*records|columbia\s*records|interscope|emi\s*music|eros\s*now|dharma|aditya\s*music|lahari|think\s*music|times\s*music|desi\s*melodies|white\s*hill|humble\s*music|jass\s*records|dm\s*desi|vyrl|\blabel\b|\brecords\b|\bentertainment\b|\bstudios?\b|\bofficial\s*channel\b|\bmusic\s*india\b/i;

const VERSION_SUFFIX_RE =
  /^(?:official\s*(?:lyric(?:al)?|audio|music\s*video|video|visualizer|release|full\s*song|hd|4k)?|lyric(?:al)?\s*(?:video|song)?|film\s*version|full\s*(?:song|video|audio)|audio\s*song|video\s*song|music\s*video|visualizer|remaster(?:ed)?|explicit|clean|version|hd|4k|hq|mv|ost|theme\s*song|unplugged|acoustic|extended|radio\s*edit|slowed|reverb|from\s+.*)/i;

const LYRICS_STOP_WORDS = new Set(['the', 'a', 'an', 'of', 'in', 'to', 'and', 'for', 'from', 'feat', 'ft']);

function isRecordLabelChannel(channel) {
  const s = String(channel || '').trim();
  if (!s || s === 'Unknown Artist') return true;
  return LABEL_CHANNEL_RE.test(s);
}

function normalizeMatchText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeTitle(str) {
  const norm = normalizeMatchText(str);
  if (!norm) return [];
  const raw = norm.split(' ').filter(Boolean);
  const meaningful = raw.filter((t) => t.length > 1 && !LYRICS_STOP_WORDS.has(t));
  return meaningful.length > 0 ? meaningful : raw;
}

function stripTrackNoise(str) {
  return String(str || '')
    .replace(/\([^)]*(?:official|audio|video|lyric|lyrics|lyrical|visualizer|hd|4k|remaster|mv|explicit|clean|prod\.?|feat\.?|ft\.?|version|from\s|film|ost|full\s*song|teaser|promo)[^)]*\)/gi, '')
    .replace(/\[[^\]]*(?:official|audio|video|lyric|lyrics|lyrical|visualizer|hd|4k|remaster|mv|explicit|clean|prod\.?|feat\.?|ft\.?|version|from\s|film|ost|full\s*song)[^\]]*\]/gi, '')
    .replace(/\s*\|\s*.*$/, '')
    .replace(/\s+(?:ft\.?|feat\.?|featuring)\s+.*$/i, '')
    .replace(/\s*[-–—]\s*(?:official|lyric|lyrical|audio|video|film\s*version|full\s*song|full\s*video|visualizer|music\s*video|remaster|hd|4k|mv|unplugged|extended).*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function parseLyricsMeta({ track, artist }) {
  const rawFull = String(track || '').trim();
  const baseArtist = cleanArtistName(artist);
  const labelChannel = isRecordLabelChannel(baseArtist);

  // Split by pipe to keep headline & artist-clue tail (e.g. "Brahmāstra | Pritam | Arijit Singh")
  const pipeParts = rawFull.split(/\s*\|\s*/).map((p) => p.trim()).filter(Boolean);
  const headline = pipeParts[0] || rawFull;
  const metaTailNorm = normalizeMatchText(pipeParts.slice(1).join(' '));

  let parsedTitle = headline;
  let parsedArtist = labelChannel ? '' : baseArtist;

  // Handle "A - B" carefully: Bollywood videos use "Song - Film Version" or "Song - Official Lyric",
  // whereas Western music videos use "Artist - Song".
  const dashMatch = headline.split(/\s+[-–—]\s+/);
  if (dashMatch.length >= 2) {
    const left = dashMatch[0].trim();
    const right = dashMatch.slice(1).join(' - ').trim();
    const rightIsSuffix = VERSION_SUFFIX_RE.test(right) || VERSION_SUFFIX_RE.test(stripTrackNoise(right));
    const leftIsSuffix = VERSION_SUFFIX_RE.test(left);

    if (rightIsSuffix && !leftIsSuffix) {
      // e.g. "Kesariya - Film Version" or "Kesariya - Official Lyric"
      parsedTitle = left;
    } else if (!rightIsSuffix && left.length <= 36) {
      // Check if left matches uploader artist name (e.g. "The Weeknd - Blinding Lights")
      const leftNorm = normalizeMatchText(left);
      const baseNorm = normalizeMatchText(baseArtist);
      const leftMatchesUploader =
        !labelChannel && baseNorm && (baseNorm.includes(leftNorm) || leftNorm.includes(baseNorm));

      if (leftMatchesUploader || labelChannel) {
        // Only treat left as artist if right looks like a real song title & left isn't the query title
        if (stripTrackNoise(right).length >= 2 && (leftMatchesUploader || leftNorm.split(' ').length >= 2)) {
          parsedArtist = parsedArtist || left;
          parsedTitle = right;
        }
      }
    }
  }

  const cleanTrack = stripTrackNoise(parsedTitle) || stripTrackNoise(headline);
  return {
    cleanTrack,
    cleanArtist: isRecordLabelChannel(parsedArtist) ? '' : parsedArtist,
    metaTailNorm,
    fullTitleNorm: normalizeMatchText(rawFull),
    isLabelChannel: labelChannel,
  };
}

function titleSimilarity(target, candidate) {
  const tNorm = normalizeMatchText(stripTrackNoise(target));
  const cNorm = normalizeMatchText(stripTrackNoise(candidate));
  if (!tNorm || !cNorm) return { pass: false, score: 0 };
  if (tNorm === cNorm) return { pass: true, score: 120 };

  const tTokens = tokenizeTitle(tNorm);
  const cTokens = tokenizeTitle(cNorm);
  if (tTokens.length === 0 || cTokens.length === 0) return { pass: false, score: 0 };

  const cSet = new Set(cTokens);
  const tSet = new Set(tTokens);
  let shared = 0;
  for (const tok of tSet) {
    if (cSet.has(tok)) shared += 1;
  }

  const recall = shared / tSet.size;
  const precision = shared / cSet.size;

  // Strict gate: reject unrelated titles (e.g. "Kesariya" vs "Castle on the Hill")
  if (tSet.size === 1) {
    // Single-word song titles (like "Kesariya") must match the candidate word AND not be a huge unrelated sentence
    const pass = shared === 1 && (cSet.size <= 3 || cNorm.startsWith(tNorm));
    return { pass, score: pass ? 85 + precision * 25 : 0 };
  }

  const pass = recall >= 0.75 && precision >= 0.5;
  return { pass, score: pass ? (recall * 0.65 + precision * 0.35) * 105 : 0 };
}

function pickBestLyricCandidate(list, { cleanTrack, cleanArtist, metaTailNorm, fullTitleNorm, targetDuration }) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const artistNorm = normalizeMatchText(cleanArtist);

  let best = null;
  let bestScore = -Infinity;

  for (const item of list) {
    if (!item || (!item.syncedLyrics && !item.plainLyrics)) continue;

    // 1. MANDATORY strict title check
    const titleCheck = titleSimilarity(cleanTrack, item.trackName || item.name || '');
    if (!titleCheck.pass) continue;

    let score = titleCheck.score;
    const candArtistNorm = normalizeMatchText(item.artistName || '');

    // 2. Artist matching (check parsed artist OR singer credits inside Bollywood pipe metadata!)
    let artistMatched = false;
    if (artistNorm && candArtistNorm) {
      if (candArtistNorm === artistNorm) {
        score += 65;
        artistMatched = true;
      } else if (candArtistNorm.includes(artistNorm) || artistNorm.includes(candArtistNorm)) {
        score += 48;
        artistMatched = true;
      } else {
        score -= 40;
      }
    } else if (candArtistNorm && (metaTailNorm || fullTitleNorm)) {
      const candWords = candArtistNorm.split(' ').filter((w) => w.length >= 3);
      const matchedCredit =
        (metaTailNorm && metaTailNorm.includes(candArtistNorm)) ||
        (candWords.length > 0 &&
          candWords.filter((w) => metaTailNorm.includes(w) || fullTitleNorm.includes(w)).length >=
            Math.min(2, candWords.length));
      if (matchedCredit) {
        score += 55;
        artistMatched = true;
      }
    }

    // 3. Duration check (hard reject >28s mismatch unless title+artist are an exact match)
    const candDur = Number(item.duration) || 0;
    if (targetDuration > 30 && candDur > 0) {
      const diff = Math.abs(candDur - targetDuration);
      if (diff > 28 && !(titleCheck.score >= 120 && artistMatched)) continue;
      if (diff <= 4) score += 28;
      else if (diff <= 10) score += 18;
      else if (diff <= 20) score += 8;
      else score -= 12;
    }

    // Slight preference for time-synced lyrics
    if (item.syncedLyrics) score += 15;

    // Require strong confidence so wrong lyrics never slip through
    if (score >= 85 && score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  return best;
}

export async function fetchSyncedLyrics({ track, artist, duration }) {
  const meta = parseLyricsMeta({ track, artist });
  const targetDuration = Number(duration) || 0;
  if (!meta.cleanTrack || meta.cleanTrack.length < 2) {
    return { syncedLyrics: null, plainLyrics: null, source: 'none' };
  }

  // Only attempt /api/get when we have a trustworthy non-label artist
  if (meta.cleanArtist) {
    const params = new URLSearchParams({
      track_name: meta.cleanTrack,
      artist_name: meta.cleanArtist,
    });
    if (targetDuration > 0) params.set('duration', String(Math.round(targetDuration)));

    try {
      const exact = await fetchJson(`https://lrclib.net/api/get?${params.toString()}`, 6500);
      const checked = pickBestLyricCandidate([exact], { ...meta, targetDuration });
      if (checked) {
        return {
          syncedLyrics: checked.syncedLyrics || null,
          plainLyrics: checked.plainLyrics || null,
          source: 'lrclib-exact',
        };
      }
    } catch {
      // fall through to verified search
    }
  }

  const queries = [
    [meta.cleanTrack, meta.cleanArtist].filter(Boolean).join(' '),
    meta.cleanTrack,
  ].filter((q, i, arr) => q && arr.indexOf(q) === i);

  for (const q of queries) {
    try {
      const list = await fetchJson(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, 6500);
      const best = pickBestLyricCandidate(list, { ...meta, targetDuration });
      if (best) {
        return {
          syncedLyrics: best.syncedLyrics || null,
          plainLyrics: best.plainLyrics || null,
          source: 'lrclib-verified',
        };
      }
    } catch {
      // try next query
    }
  }

  return { syncedLyrics: null, plainLyrics: null, source: 'none' };
}
