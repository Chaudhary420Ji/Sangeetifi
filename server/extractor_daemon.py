"""
Sangeetifi persistent extractor daemon.
Keeps yt_dlp.YoutubeDL warm in memory so track/video extraction skips repeated
Python & module-import overhead (~4-6s saved per track) and keeps peak RAM low.
Protocol: one JSON request per line on stdin, one JSON response per line on stdout.
"""
import json
import os
import sys
import traceback

try:
    import yt_dlp
except Exception as exc:
    sys.stderr.write(f"Failed to import yt_dlp: {exc}\n")
    sys.exit(2)


def pick_audio_format(formats, tier):
    audio_only = [
        f for f in formats
        if f.get("url") and f.get("vcodec") in (None, "none") and f.get("acodec") not in (None, "none")
    ]
    if not audio_only:
        # Fallback: muxed format with audio
        audio_only = [f for f in formats if f.get("url") and f.get("acodec") not in (None, "none")]
    if not audio_only:
        return None

    def score(f):
        acodec = str(f.get("acodec") or "").lower()
        ext = str(f.get("ext") or "").lower()
        abr = float(f.get("abr") or f.get("tbr") or 0)
        is_opus = "opus" in acodec or ext == "webm"
        is_aac = "mp4a" in acodec or ext in ("m4a", "mp4")

        if tier == "saver":
            base = 300 if (0 < abr <= 96) else (180 if abr <= 128 else 0)
            return base - max(0, abr - 96)
        if tier == "high":
            if abr > 175:
                return 100 - (abr - 175)
            return (220 if is_opus else (210 if is_aac else 100)) + min(abr, 170)
        # auto / ultra: highest-bitrate Opus/AAC with zero re-encoding
        return (260 if is_opus else (250 if is_aac else 100)) + min(abr * 2, 512)

    best = max(audio_only, key=score)
    ext = str(best.get("ext") or "m4a").lower()
    acodec = str(best.get("acodec") or "").lower()
    mime = "audio/webm" if (ext in ("webm", "opus") or "opus" in acodec) else (
        "audio/mp4" if ext in ("m4a", "mp4") else "audio/mpeg"
    )
    codec = "OPUS" if ("opus" in acodec or ext == "webm") else (
        "AAC" if ("mp4a" in acodec or ext in ("m4a", "mp4")) else "MP3"
    )
    abr = int(round(float(best.get("abr") or best.get("tbr") or 0))) or None
    return {
        "url": best["url"],
        "mimeType": mime,
        "codec": codec,
        "bitrate": abr,
        "contentLength": int(best.get("filesize") or best.get("filesize_approx") or 0) or None,
        "headers": best.get("http_headers") or {},
    }


def pick_video_format(formats):
    video_only = [
        f for f in formats
        if f.get("url")
        and f.get("vcodec") not in (None, "none")
        and f.get("acodec") in (None, "none")
        and (f.get("height") or 0) <= 720
        and str(f.get("protocol") or "").startswith("http")
    ]
    pool = video_only or [
        f for f in formats
        if f.get("url")
        and f.get("vcodec") not in (None, "none")
        and (f.get("height") or 0) <= 720
        and str(f.get("protocol") or "").startswith("http")
    ]
    if not pool:
        return None

    def score(f):
        ext = str(f.get("ext") or "").lower()
        height = int(f.get("height") or 0)
        # Prefer 480p-720p MP4 for fast browser startup + crisp clarity on low bandwidth
        ext_bonus = 400 if ext == "mp4" else (250 if ext == "webm" else 100)
        h_bonus = height if height <= 720 else 720 - (height - 720)
        return ext_bonus + h_bonus

    best = max(pool, key=score)
    ext = str(best.get("ext") or "mp4").lower()
    return {
        "url": best["url"],
        "mimeType": "video/webm" if ext == "webm" else "video/mp4",
        "contentLength": int(best.get("filesize") or best.get("filesize_approx") or 0) or None,
        "resolution": f"{best.get('height')}p" if best.get("height") else "HD",
        "headers": best.get("http_headers") or {},
    }


def build_ydl(cookies_path):
    opts = {
        "skip_download": True,
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "check_formats": False,
        "extract_flat": False,
        "socket_timeout": 15,
        "extractor_args": {
            "youtube": {
                "skip": ["translated_subs", "hls", "dash"],
            }
        },
        "js_runtimes": {"node": {}},
        "remote_components": ["ejs:github"],
    }
    if cookies_path and os.path.isfile(cookies_path) and os.path.getsize(cookies_path) > 0:
        opts["cookiefile"] = cookies_path
    return yt_dlp.YoutubeDL(opts)


def main():
    ydl = None
    active_cookies = None
    active_mtime = 0

    def get_ydl(cookies_path):
        nonlocal ydl, active_cookies, active_mtime
        mtime = 0
        if cookies_path and os.path.isfile(cookies_path):
            try:
                mtime = os.path.getmtime(cookies_path)
            except OSError:
                mtime = 0
        if ydl is None or cookies_path != active_cookies or mtime != active_mtime:
            ydl = build_ydl(cookies_path)
            active_cookies = cookies_path
            active_mtime = mtime
        return ydl

    # Signal ready
    sys.stdout.write(json.dumps({"ready": True}) + "\n")
    sys.stdout.flush()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            video_id = req.get("videoId")
            cookies_path = req.get("cookiesPath") or None

            client = get_ydl(cookies_path)
            info = client.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=False)
            formats = info.get("formats") or []
            thumbs = info.get("thumbnails") or []
            thumb = thumbs[-1].get("url") if thumbs else info.get("thumbnail")

            audio_tiers = {
                tier: pick_audio_format(formats, tier)
                for tier in ("auto", "ultra", "high", "saver")
            }
            if not any(audio_tiers.values()):
                raise RuntimeError("No playable audio format found")

            video = pick_video_format(formats)
            payload = {
                "id": req_id,
                "ok": True,
                "audio": audio_tiers,
                "video": video,
                "track": {
                    "id": video_id,
                    "title": (info.get("title") or "Untitled").strip(),
                    "artist": (info.get("artist") or info.get("uploader") or info.get("channel") or "Unknown Artist").strip(),
                    "channel": (info.get("uploader") or info.get("channel") or "").strip(),
                    "duration": max(0, int(round(float(info.get("duration") or 0)))),
                    "thumbnail": thumb,
                    "views": int(info.get("view_count") or 0),
                },
            }
            sys.stdout.write(json.dumps(payload) + "\n")
            sys.stdout.flush()
        except Exception as exc:
            err_msg = str(exc).strip()[:400]
            sys.stdout.write(json.dumps({"id": req_id, "ok": False, "error": err_msg}) + "\n")
            sys.stdout.flush()
            if os.environ.get("DEBUG_DAEMON"):
                traceback.print_exc(file=sys.stderr)


if __name__ == "__main__":
    main()
