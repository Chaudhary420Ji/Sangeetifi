import express from 'express';
import cors from 'cors';
import { Readable } from 'node:stream';
import {
  detectYtDlp,
  fetchSyncedLyrics,
  getHomeFeed,
  getPlaylist,
  getPodcastFeed,
  getRelatedTracks,
  getTrackMetadata,
  getVibeTracks,
  INVIDIOUS_INSTANCES,
  isValidVideoId,
  normalizeQuality,
  PIPED_INSTANCES,
  resolveAudioStream,
  resolveCookiesPath,
  resolveVideoStream,
  searchTracks,
  warmExtractorDaemon,
} from './extractors.js';

const app = express();
const PORT = Number(process.env.PORT || 8787);
const allowedOriginsEnv = (process.env.ALLOWED_ORIGINS || '').trim();
const allowedOrigins = allowedOriginsEnv
  ? allowedOriginsEnv.split(',').map((o) => o.trim().replace(/\/+$/, ''))
  : null;

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || !allowedOrigins) return callback(null, true);
      if (allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    exposedHeaders: [
      'Accept-Ranges',
      'Content-Range',
      'Content-Length',
      'Content-Type',
      'X-Sangeetifi-Codec',
      'X-Sangeetifi-Bitrate',
      'X-Sangeetifi-Quality',
    ],
  }),
);

app.use(express.json({ limit: '64kb' }));

const rateBuckets = new Map();
function rateLimit(req, res, next) {
  if (req.path.startsWith('/api/stream') || req.path.startsWith('/api/prepare/')) return next();
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const bucket = rateBuckets.get(ip) || { count: 0, resetAt: now + 60_000 };
  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + 60_000;
  }
  bucket.count += 1;
  rateBuckets.set(ip, bucket);
  if (bucket.count > 240) {
    return res.status(429).json({ error: 'Too many requests, please pause briefly.', code: 'RATE_LIMITED' });
  }
  return next();
}
app.use(rateLimit);

app.get('/api/health', async (_req, res) => {
  const engine = await detectYtDlp();
  res.json({
    ok: true,
    service: 'sangeetifi-engine',
    engineReady: Boolean(engine),
    cookiesConfigured: Boolean(resolveCookiesPath()),
    fallbacksReady: PIPED_INSTANCES.length + INVIDIOUS_INSTANCES.length,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/home', async (_req, res) => {
  try {
    const feed = await getHomeFeed();
    res.json(feed);
  } catch (err) {
    res.status(502).json({
      error: 'Unable to load discovery feed right now.',
      code: 'HOME_FEED_ERROR',
      details: err instanceof Error ? err.message : String(err),
    });
  }
});

app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const limit = Number(req.query.limit || 20);
  const type = req.query.type === 'podcast' ? 'podcast' : 'song';
  if (!q) return res.json({ query: '', type, tracks: [] });
  try {
    const tracks = await searchTracks(q, limit, { type, strictOfficial: type === 'song' });
    res.json({ query: q, type, tracks });
  } catch (err) {
    res.status(502).json({
      error: 'Search is temporarily unavailable. Please try again.',
      code: 'SEARCH_ERROR',
      details: err instanceof Error ? err.message : String(err),
    });
  }
});

app.get('/api/vibe', async (req, res) => {
  const mood = String(req.query.mood || '').trim();
  const artist = String(req.query.artist || '').trim();
  const limit = Number(req.query.limit || 18);
  if (!mood && !artist) {
    return res.status(400).json({ error: 'Provide a mood or artist name', code: 'MISSING_PARAMS' });
  }
  try {
    const tracks = await getVibeTracks({ mood, artist, limit });
    res.json({ mood, artist, tracks });
  } catch (err) {
    res.status(502).json({
      error: 'Could not generate vibe mix right now.',
      code: 'VIBE_ERROR',
      details: err instanceof Error ? err.message : String(err),
    });
  }
});

app.get('/api/podcasts', async (req, res) => {
  const limit = Number(req.query.limit || 12);
  try {
    const episodes = await getPodcastFeed(limit);
    res.json({ episodes });
  } catch (err) {
    res.status(502).json({
      error: 'Unable to load podcasts right now.',
      code: 'PODCAST_ERROR',
      details: err instanceof Error ? err.message : String(err),
    });
  }
});

app.get('/api/track/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidVideoId(id)) {
    return res.status(400).json({ error: 'Invalid track ID', code: 'INVALID_ID' });
  }
  try {
    const track = await getTrackMetadata(id);
    res.json(track);
  } catch (err) {
    res.status(502).json({
      error: 'Failed to load track metadata',
      code: 'TRACK_ERROR',
      details: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * Pre-resolves and caches stream metadata (codec, bitrate, contentLength)
 * so track skipping feels instantaneous.
 */
app.get('/api/prepare/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidVideoId(id)) {
    return res.status(400).json({ error: 'Invalid track ID', code: 'INVALID_ID' });
  }
  const quality = normalizeQuality(req.query.quality);
  try {
    const info = await resolveAudioStream(id, { quality });
    res.json({
      id,
      ready: true,
      codec: info.codec,
      bitrate: info.bitrate || null,
      qualityLabel: info.qualityLabel,
      mimeType: info.mimeType,
      contentLength: info.contentLength || null,
    });
  } catch (err) {
    res.status(502).json({
      id,
      ready: false,
      error: err instanceof Error ? err.message : 'Unable to prepare stream',
    });
  }
});

app.get('/api/radio/:id', async (req, res) => {
  const { id } = req.params;
  const limit = Number(req.query.limit || 12);
  if (!isValidVideoId(id)) {
    return res.status(400).json({ error: 'Invalid track ID', code: 'INVALID_ID' });
  }
  try {
    const tracks = await getRelatedTracks(id, limit);
    res.json({ seedId: id, tracks });
  } catch (err) {
    res.status(502).json({
      error: 'Could not load related tracks',
      code: 'RADIO_ERROR',
      details: err instanceof Error ? err.message : String(err),
    });
  }
});

app.get('/api/playlist', async (req, res) => {
  const url = String(req.query.url || '').trim();
  if (!url) {
    return res.status(400).json({ error: 'Please provide a playlist link or ID', code: 'MISSING_URL' });
  }
  try {
    const playlist = await getPlaylist(url);
    res.json(playlist);
  } catch (err) {
    res.status(422).json({
      error: err instanceof Error ? err.message : 'Failed to import playlist',
      code: 'PLAYLIST_IMPORT_ERROR',
    });
  }
});

app.get('/api/lyrics', async (req, res) => {
  const track = String(req.query.track || '');
  const artist = String(req.query.artist || '');
  const duration = Number(req.query.duration || 0);
  try {
    const result = await fetchSyncedLyrics({ track, artist, duration });
    res.json(result);
  } catch (err) {
    res.status(502).json({
      syncedLyrics: null,
      plainLyrics: null,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

async function proxyMediaStream(req, res, resolverFn, { isVideo = false } = {}) {
  const abortController = new AbortController();
  let activeNodeStream = null;
  const cleanup = () => {
    if (!abortController.signal.aborted) abortController.abort();
    if (activeNodeStream && !activeNodeStream.destroyed) {
      activeNodeStream.destroy();
    }
  };
  req.on('close', () => {
    if (!res.writableEnded) cleanup();
  });
  res.on('close', () => {
    if (!res.writableEnded) cleanup();
  });

  const maxAttempts = isVideo ? 2 : 3;
  const skipSources = new Set();
  if (!isVideo && req.query.fallback === '1') skipSources.add('primary');

  let lastError = null;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let resolved;
    try {
      resolved = await resolverFn({ forceRefresh: attempt > 0, skipSources });
    } catch (err) {
      lastError = err;
      break;
    }

    if (abortController.signal.aborted) return;

    // Try ALL cached format candidates (e.g. AAC 128k -> OPUS 128k -> AAC 49k) in <300ms
    // instead of re-running yt-dlp for another 30s when one format returns 403!
    const candidates =
      !isVideo && Array.isArray(resolved.candidates) && resolved.candidates.length > 0
        ? resolved.candidates
        : [resolved];

    for (const cand of candidates) {
      if (abortController.signal.aborted) return;

      const upstreamHeaders = {
        'User-Agent':
          cand.headers?.['User-Agent'] ||
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: '*/*',
        'Accept-Encoding': 'identity',
      };

      if (req.headers.range) {
        upstreamHeaders.Range = req.headers.range;
      }

      // Timeout ONLY the initial upstream header handshake so long streams aren't cut off
      const connectTimer = setTimeout(() => abortController.abort(), 14_000);
      try {
        const upstream = await fetch(cand.url, {
          method: req.method === 'HEAD' ? 'HEAD' : 'GET',
          headers: upstreamHeaders,
          signal: abortController.signal,
          redirect: 'follow',
        });
        clearTimeout(connectTimer);

        if (!upstream.ok && upstream.status !== 206) {
          lastError = new Error(`Upstream returned HTTP ${upstream.status}`);
          continue; // immediately try next cached format candidate!
        }

        // Promote the working candidate to index 0 so future Range seeks hit 206 immediately
        if (!isVideo && Array.isArray(resolved.candidates) && resolved.candidates[0]?.url !== cand.url) {
          resolved.candidates = [cand, ...resolved.candidates.filter((c) => c.url !== cand.url)];
        }

        const contentType =
          upstream.headers.get('content-type') || cand.mimeType || (isVideo ? 'video/mp4' : 'audio/mp4');
        const contentLength = upstream.headers.get('content-length');
        const contentRange = upstream.headers.get('content-range');
        const acceptRanges = upstream.headers.get('accept-ranges') || 'bytes';

        res.status(upstream.status);
        res.setHeader('Content-Type', contentType);
        res.setHeader('Accept-Ranges', acceptRanges);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (!isVideo) {
          if (cand.codec) res.setHeader('X-Sangeetifi-Codec', cand.codec);
          if (cand.bitrate) res.setHeader('X-Sangeetifi-Bitrate', String(cand.bitrate));
          if (cand.qualityLabel) {
            // HTTP headers must be pure ASCII / Latin-1 (replace Unicode bullet)
            res.setHeader('X-Sangeetifi-Quality', cand.qualityLabel.replace(/[^\x20-\x7E]/g, '|'));
          }
        }
        if (contentLength) res.setHeader('Content-Length', contentLength);
        if (contentRange) res.setHeader('Content-Range', contentRange);

        if (req.method === 'HEAD' || !upstream.body) return res.end();

        activeNodeStream = Readable.fromWeb(upstream.body);
        activeNodeStream.on('error', (err) => {
          if (!abortController.signal.aborted && !res.writableEnded) {
            res.destroy(err);
          }
        });
        res.on('error', () => cleanup());
        activeNodeStream.pipe(res);
        return;
      } catch (err) {
        clearTimeout(connectTimer);
        if (res.writableEnded || res.destroyed) return;
        if (abortController.signal.aborted) {
          lastError = new Error('Upstream connection timed out');
          break;
        }
        lastError = err;
      }
    }

    if (abortController.signal.aborted) break;
    // Never waste 30s+ re-extracting the same failed primary source unless needed
    if (resolved.source === 'primary') break;
    skipSources.add(resolved.source);
  }

  if (!res.headersSent) {
    res.status(502).json({
      error: isVideo ? 'Unable to play video for this track.' : 'Unable to stream this track right now.',
      code: 'STREAM_UNAVAILABLE',
      details: lastError instanceof Error ? lastError.message : String(lastError),
    });
  }
}

app.all('/api/stream/:id', async (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const { id } = req.params;
  if (!isValidVideoId(id)) {
    return res.status(400).json({ error: 'Invalid track ID', code: 'INVALID_ID' });
  }
  const quality = normalizeQuality(req.query.quality);
  await proxyMediaStream(
    req,
    res,
    ({ forceRefresh, skipSources }) =>
      resolveAudioStream(id, {
        quality,
        forceRefresh: forceRefresh || req.query.fallback === '1',
        skipSources,
      }),
    { isVideo: false },
  );
});

app.all('/api/stream-video/:id', async (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const { id } = req.params;
  if (!isValidVideoId(id)) {
    return res.status(400).json({ error: 'Invalid track ID', code: 'INVALID_ID' });
  }
  await proxyMediaStream(
    req,
    res,
    ({ forceRefresh }) => resolveVideoStream(id, { forceRefresh }),
    { isVideo: true },
  );
});

app.use((err, _req, res, _next) => {
  res.status(500).json({
    error: err instanceof Error ? err.message : 'Internal server error',
    code: 'SERVER_ERROR',
  });
});

app.listen(PORT, '0.0.0.0', async () => {
  const engine = await detectYtDlp();
  const hasCookies = Boolean(resolveCookiesPath());
  // Pre-warm the persistent Python yt_dlp daemon so the very first song skips startup latency
  if (engine) warmExtractorDaemon();
  console.log(`\n  Sangeetifi streaming engine listening on http://localhost:${PORT}`);
  console.log(`  Primary extractor: ${engine ? 'ready (warm daemon)' : 'fallback mode'}`);
  console.log(`  Auth cookies file: ${hasCookies ? 'detected' : 'none'}`);
  console.log(`  Fallback pool: ${PIPED_INSTANCES.length + INVIDIOUS_INSTANCES.length} nodes\n`);
});
