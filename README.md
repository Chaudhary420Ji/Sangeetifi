# Sangeetifi

A high-craft, installable **Progressive Web App (PWA)** for streaming music and podcasts — built with **Vite + React + TypeScript + Tailwind CSS** and a lightweight Node.js/Express streaming engine.

---

## Highlights

- **Bold Yellow + Charcoal UI (`#111113` / `#1A1A1F` / `#242429` + `#FACC15`)**: Warm ambient mesh backdrops extracted dynamically from album art, glassmorphic surfaces with subtle gold borders, and strictly GPU-composited 60fps animations.
- **High-Fidelity Audio Engine**:
  - Prioritizes highest-bitrate **Opus / WebM** and **AAC / M4A** streams with live codec/bitrate badges.
  - **Audio Quality Selector** (`Auto / Best Available`, `Ultra High`, `High`, `Data Saver`).
  - **10-Band Equalizer** (Flat, Bass Boost, Vocal, Treble, Night, Club, Acoustic + Custom), **Bass Boost**, **Vocal Clarity**, **Playback Speed** (`0.5x`–`2x`), and **Crossfade** (`0s`–`12s`).
  - LRU stream pre-resolution + first-chunk warming for instant track skipping.
- **Now Playing, Video Mode & Synced Lyrics**:
  - Seamless **`Song | Video`** switcher inside Now Playing synced to the exact playback timestamp.
  - Live 60fps audio-reactive frequency visualizer (`AnalyserNode`).
  - True **`requestAnimationFrame` synced lyrics** (tap any line to jump instantly).
- **Official Track Filtering & Vibe Builder**:
  - Search and Smart Radio prioritize official releases and filter out mashups, slowed+reverb, covers, 8D edits, and duplicates.
  - Interactive **Mood + Artist Vibe Builder** generates curated mixes in one tap.
- **Podcasts**:
  - Dedicated Podcasts filter on Home and Search with episode cards, resume-progress bars, play-state memory, `15s`/`30s` skip buttons, and speed selector (`1x`–`2x`).
- **Bluetooth & Mobile Support**:
  - Full Media Session API lock-screen & headset controls, audio output device selector, auto-pause on output disconnect, swipe-down to collapse Now Playing, swipe left/right on mini-player to skip, and safe-area inset handling.
- **Library**: Liked Songs, custom playlists, playlist link import, followed artists, podcasts in progress, and shareable JSON export/import.

---

## Local Development

```bash
# Install dependencies
npm install
npm --prefix server install

# Optional: install yt-dlp for primary high-fidelity extraction
pip install -U yt-dlp

# Terminal 1 — Streaming engine (http://localhost:8787)
npm run dev:server

# Terminal 2 — Web app (http://localhost:5173)
npm run dev
```

---

## Keyboard Shortcuts

- `Space` — Play / Pause
- `L` — Toggle Synced Lyrics
- `←` / `→` — Seek backward / forward 5s
- `Shift + ←` / `Shift + →` — Previous / Next track
- `M` — Mute / Unmute
- `Esc` — Collapse Now Playing / close dialogs

---

## Deployment

- **Frontend (Cloudflare Pages / Netlify / Vercel):** build `npm run build`, publish `dist/`, optional env `VITE_API_BASE_URL=https://your-server.example.com`.
- **Backend (`server/`):** build and run `server/Dockerfile` on port `8787` with `ALLOWED_ORIGINS` set to your frontend domain.
