#!/usr/bin/env python3
"""
record-demo.py — Deterministic 1920x1080 @ 60 fps Playwright frame-by-frame
demo recorder + HyperFrames compositor + Web Audio WAV muxer -> MP4.

Produces:
  demo/nbt-style-swap.mp4 (post-clearance) or demo/dry-run-placeholder.mp4 (with --allow-placeholders)
  H.264 High, yuv420p, CRF >= 20 [auto-raised to stay < 40 MB], +faststart,
  AAC synthesized Web Audio, 1920x1080 @ 60 fps, ~25-28 s.

Usage:
  /home/artem/.local/share/uv/tools/playwright/bin/python scripts/record-demo.py \
      --url http://127.0.0.1:5415 \
      --out demo/nbt-style-swap.mp4
"""

from __future__ import annotations

import argparse
import base64
import json
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
WIDTH = 1920
HEIGHT = 1080
FPS = 60
DT_MS = 1000.0 / FPS
MAX_GAMEPLAY_SECONDS = 26.5
ENDCARD_SECONDS = 3.2
MAX_GAMEPLAY_FRAMES = int(round(MAX_GAMEPLAY_SECONDS * FPS))  # 1590 max frames
ENDCARD_FRAMES = int(round(ENDCARD_SECONDS * FPS))            # 192 frames
MAX_SIZE_BYTES = 40 * 1024 * 1024                             # 40 MB standing rule limit


class RootStaticHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format: str, *args: Any) -> None:
        pass


def start_static_server() -> tuple[ThreadingHTTPServer, int]:
    server = ThreadingHTTPServer(("127.0.0.1", 0), RootStaticHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def run_visual_audit_strict() -> None:
    cmd = ["node", str(ROOT / "scripts" / "generate-visual-audit.mjs"), "--strict"]
    proc = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True)
    if proc.stdout:
        print(proc.stdout.strip())
    if proc.returncode != 0:
        if proc.stderr:
            print(proc.stderr.strip(), file=sys.stderr)
        raise SystemExit(
            "[record-demo] Refusing to record final demo: VISUAL-AUDIT strict check failed.\n"
            "Pass --allow-placeholders for a dry-run test capture to demo/dry-run-placeholder.mp4."
        )


def resolve_demo_style_ids(page: Any) -> dict[str, str]:
    """Detect the exact style IDs loaded by the app (handles comic-halftone vs comic-panel)."""
    available: list[str] = page.evaluate(
        """() => {
            const bridge = window.__STYLE_SWAP__;
            if (!bridge) return [];
            const st = bridge.getState ? bridge.getState() : {};
            if (Array.isArray(st.availableStyleIds)) return st.availableStyleIds;
            if (typeof bridge.listStyles === 'function') return bridge.listStyles();
            return [];
        }"""
    )

    def pick(candidates: list[str], default: str) -> str:
        for c in candidates:
            if c in available:
                return c
        return default

    return {
        "boot": pick(["ballpoint-doodle"], "ballpoint-doodle"),
        "delft": pick(["delft-porcelain", "delft-mug"], "delft-porcelain"),
        "comic": pick(["comic-halftone", "comic-panel"], "comic-halftone"),
        "felt": pick(["felt-patch", "stitched-felt"], "felt-patch"),
        "desk": pick(["desk-platformer"], "desk-platformer"),
    }


def choreography_for_frame(
    frame: int,
    styles: dict[str, str],
    hero_x: float,
    hero_y: float,
    hero_vy: float,
    grounded: bool,
    prev_jump: bool,
    swaps_done: set[str],
    goal_reached: bool,
) -> dict[str, Any]:
    """
    Position-aware + beat-timed rapid style-swap choreography for DEFAULT_LEVEL (width=7580, goal x=7060).
    Runs continuously rightward (~22-23 s total) and showcases ALL 5 NB3 styles twice with
    10 rapid mid-jump swaps (~every 1.9-2.2 s, zero physics pause):
      - 0.00 s: Boot live in Ballpoint Doodle
      - Swap #1 (~0.85 s, mid-jump): Delft Porcelain
      - Swap #2 (~2.7 s, mid-jump):  Comic Halftone
      - Swap #3 (~4.6 s, mid-jump):  Stitched Felt
      - Swap #4 (~6.6 s, mid-jump):  Desk Platformer  (all 5 styles shown inside 7 s!)
      - Swap #5 (~8.7 s, mid-jump):  Ballpoint Doodle
      - Swap #6 (~11.0 s, mid-jump): Delft Porcelain
      - Swap #7 (~13.2 s, mid-jump): Comic Halftone
      - Swap #8 (~15.5 s, mid-jump): Stitched Felt
      - Swap #9 (~17.3 s, mid-jump): Desk Platformer
      - Swap #10 (~19.8 s, mid-jump): Delft Porcelain -> Goal Pedestal hit-stop!
    """
    if goal_reached:
        return {"input": {"left": False, "right": False, "jump": False}, "trigger_drop": None}

    moving_right = True
    moving_left = False

    # Position-aware jump initiation windows aligned strictly ahead of DEFAULT_LEVEL arcs,
    # patrolling hazards (hz-1..hz-8), and the final p-felt-step -> p-goal climb.
    jump_trigger_zones = [
        (240, 315),    # Leap onto p-arc-0 (mid-jump swap #1 -> Delft!)
        (760, 835),    # Over hz-1 onto p-delft-hi-1 (mid-jump swap #2 -> Comic!)
        (1310, 1385),  # Over hz-2 onto p-delft-hi-2 (mid-jump swap #3 -> Felt!)
        (1900, 1975),  # Over hz-3 onto p-delft-hi-3 (mid-jump swap #4 -> Desk!)
        (2535, 2625),  # Onto p-delft-hi-4 (mid-jump swap #5 -> Ballpoint!)
        (3205, 3295),  # Over hz-4 onto p-comic-hi-1 (mid-jump swap #6 -> Delft!)
        (3850, 3940),  # Over hz-5 onto p-comic-hi-2 (mid-jump swap #7 -> Comic!)
        (4500, 4590),  # Over hz-6 onto p-comic-hi-3 (mid-jump swap #8 -> Felt!)
        (4970, 5060),  # Onto p-comic-hi-4 (mid-jump swap #9 -> Desk!)
        (5705, 5795),  # Over hz-7 onto p-felt-hi-1 (mid-jump swap #10 -> Delft!)
        (6280, 6370),  # Over hz-8 onto p-felt-hi-2
        (6665, 6765),  # Finale: climb onto p-felt-step (6780..7000, y=408) -> p-goal (x=7000)
        (6870, 6975),  # Safety leap onto p-goal if still below y=408
    ]
    in_trigger_zone = any(lo <= hero_x <= hi for lo, hi in jump_trigger_zones)

    # Edge-triggered jump with full arc hold
    if grounded:
        jumping = in_trigger_zone and not prev_jump
    else:
        jumping = prev_jump and hero_vy < -140.0

    # Extra guard: if hero is ever right against the solid p-goal wall on the lower floor, hop up
    if grounded and hero_x >= 6860 and hero_y > 380 and not prev_jump:
        jumping = True

    # Rapid mid-jump style swap schedule across ALL 5 styles (10 swaps total, ~every 2 s)
    swap_schedule: list[tuple[str, str, float, int, int]] = [
        # (slot, style_key, min_x, min_frame, fallback_frame)
        ("drop1",  "delft",  280.0,   38,   64),
        ("drop2",  "comic",  800.0,  140,  195),
        ("drop3",  "felt",  1345.0,  245,  325),
        ("drop4",  "desk",  1935.0,  360,  465),
        ("drop5",  "boot",  2570.0,  480,  605),
        ("drop6",  "delft", 3240.0,  615,  745),
        ("drop7",  "comic", 3885.0,  750,  890),
        ("drop8",  "felt",  4535.0,  885, 1035),
        ("drop9",  "desk",  5005.0, 1005, 1165),
        ("drop10", "delft", 5740.0, 1140, 1320),
    ]

    trigger_drop = None
    for slot, style_key, min_x, min_frame, fallback_frame in swap_schedule:
        if slot not in swaps_done:
            if (not grounded and frame >= min_frame and hero_x >= min_x) or frame >= fallback_frame:
                trigger_drop = (slot, styles[style_key])
                swaps_done.add(slot)
            break

    return {
        "input": {"left": moving_left, "right": moving_right, "jump": jumping},
        "trigger_drop": trigger_drop,
    }


def spawn_ffmpeg_png_pipe(out_path: Path, *, alpha: bool = False) -> subprocess.Popen[bytes]:
    if alpha:
        cmd = [
            "ffmpeg", "-y",
            "-f", "image2pipe", "-vcodec", "png", "-framerate", str(FPS), "-i", "-",
            "-c:v", "png", "-pix_fmt", "rgba",
            str(out_path),
        ]
    else:
        cmd = [
            "ffmpeg", "-y",
            "-f", "image2pipe", "-vcodec", "png", "-framerate", str(FPS), "-i", "-",
            "-c:v", "libx264", "-preset", "medium", "-crf", "16",
            "-pix_fmt", "yuv420p", "-r", str(FPS),
            str(out_path),
        ]
    return subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)


def finish_ffmpeg(proc: subprocess.Popen[bytes], label: str) -> None:
    assert proc.stdin is not None
    proc.stdin.close()
    _, err = proc.communicate()
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg ({label}) failed with code {proc.returncode}:\n{err.decode(errors='replace')}")


def capture_gameplay(page: Any, out_video: Path, out_wav: Path) -> dict[str, Any]:
    page.wait_for_function("() => Boolean(window.__STYLE_SWAP__)", timeout=20000)
    # Wait for /assets/styles/index.json & UI manifest hydration + images + web fonts
    page.wait_for_function(
        """() => {
            const b = window.__STYLE_SWAP__;
            if (!b || !b.listStyles) return false;
            const ids = b.listStyles();
            const imgs = Array.from(document.querySelectorAll('img'));
            return ids.length >= 5 && imgs.every((img) => img.complete);
        }""",
        timeout=15000,
    )
    page.evaluate("() => document.fonts ? document.fonts.ready : Promise.resolve()")
    styles = resolve_demo_style_ids(page)
    print(f"[record-demo] Resolved demo styles: {styles}")

    # Deterministic start at t = 0.000 s (exact 1:1 sync with OfflineAudioContext event log!)
    page.evaluate(
        """(bootStyle) => {
            const b = window.__STYLE_SWAP__;
            if (b.setDeterministicClock) b.setDeterministicClock(true);
            if (b.swapStyle && bootStyle) b.swapStyle(bootStyle, { staged: false });
            if (b.resetLevel) b.resetLevel();
            if (b.clearAudioLog) b.clearAudioLog();
            if (b.setInput) b.setInput({ left: false, right: true, jump: false });
        }""",
        styles["boot"],
    )

    ff = spawn_ffmpeg_png_pipe(out_video, alpha=False)
    assert ff.stdin is not None

    swaps_done: set[str] = set()
    swap_log: list[dict[str, Any]] = []
    hero_x = 110.0
    hero_y = 400.0
    hero_vy = 0.0
    grounded = False
    prev_jump = False
    goal_reached = False
    goal_frame: int | None = None
    goal_frames_after = 0
    captured_frames = 0

    for frame in range(MAX_GAMEPLAY_FRAMES):
        cue = choreography_for_frame(
            frame=frame,
            styles=styles,
            hero_x=hero_x,
            hero_y=hero_y,
            hero_vy=hero_vy,
            grounded=grounded,
            prev_jump=prev_jump,
            swaps_done=swaps_done,
            goal_reached=goal_reached,
        )
        drop_tuple = cue["trigger_drop"]
        drop_slot = drop_tuple[0] if drop_tuple else None
        drop_style = drop_tuple[1] if drop_tuple else None

        if drop_style is not None:
            swap_log.append(
                {
                    "slot": drop_slot,
                    "styleId": drop_style,
                    "frame": frame,
                    "timeSec": round(frame / FPS, 3),
                    "midJump": not grounded,
                    "heroX": round(hero_x, 1),
                    "heroY": round(hero_y, 1),
                }
            )
            print(
                f"[record-demo] Triggered {drop_slot} -> {drop_style} at frame {frame} "
                f"({frame / FPS:.2f}s, midJump={not grounded}, heroX={hero_x:.0f})"
            )

        snap = page.evaluate(
            """({ inp, dropStyle, dtMs }) => {
                const b = window.__STYLE_SWAP__;
                if (b.setInput) b.setInput(inp);
                if (dropStyle) {
                    if (typeof b.dropFileMock === 'function') {
                        b.dropFileMock(dropStyle, { staged: false });
                    } else if (typeof b.swapStyle === 'function') {
                        b.swapStyle(dropStyle, { staged: false });
                    }
                }
                b.stepFrame(dtMs);
                const st = b.getState ? b.getState() : {};
                const h = st.hero || {};
                return {
                    heroX: typeof h.x === 'number' ? h.x : 110,
                    heroY: typeof h.y === 'number' ? h.y : 400,
                    heroVy: typeof h.vy === 'number' ? h.vy : 0,
                    grounded: Boolean(h.grounded),
                    goalReached: Boolean(st.goalReached || st.won || st.levelComplete),
                    activeStyleId: st.activeStyleId || '',
                };
            }""",
            {"inp": cue["input"], "dropStyle": drop_style, "dtMs": DT_MS},
        )
        hero_x = float(snap["heroX"])
        hero_y = float(snap["heroY"])
        hero_vy = float(snap["heroVy"])
        grounded = bool(snap["grounded"])
        prev_jump = bool(cue["input"]["jump"])
        now_goal = bool(snap["goalReached"])
        if now_goal and not goal_reached:
            goal_frame = frame
            print(f"[record-demo] GOAL REACHED at frame {frame} ({frame / FPS:.2f}s, heroX={hero_x:.0f})!")
        goal_reached = now_goal

        png_bytes = page.screenshot(type="png", full_page=False)
        ff.stdin.write(png_bytes)
        captured_frames += 1

        if frame % 180 == 0 or frame == MAX_GAMEPLAY_FRAMES - 1:
            print(
                f"[record-demo] Gameplay frame {frame + 1}/{MAX_GAMEPLAY_FRAMES} "
                f"({(frame + 1) / FPS:.1f}s, heroX={hero_x:.0f}, style={snap['activeStyleId']}, goal={goal_reached})"
            )

        if goal_reached:
            goal_frames_after += 1
            # Keep ~0.95 s celebration hold after hitting the goal totem (total >= 22 s with end card)
            if goal_frames_after >= 57 and captured_frames >= int(19.0 * FPS):
                print(
                    f"[record-demo] Goal celebration hold complete at frame {captured_frames} "
                    f"({captured_frames / FPS:.2f}s)"
                )
                break

    finish_ffmpeg(ff, "gameplay-raw")

    actual_gameplay_sec = captured_frames / FPS
    # Export exact-sync synthesized Web Audio WAV via OfflineAudioContext
    wav_b64: str | None = page.evaluate(
        """async (totalDurSec) => {
            const b = window.__STYLE_SWAP__;
            if (typeof b.renderRecordedAudioWav === 'function') {
                return await b.renderRecordedAudioWav(totalDurSec);
            }
            if (typeof b.renderAudioWav === 'function') {
                return await b.renderAudioWav(totalDurSec * 1000);
            }
            return null;
        }""",
        actual_gameplay_sec + ENDCARD_SECONDS,
    )

    audio_events = page.evaluate(
        """() => {
            const b = window.__STYLE_SWAP__;
            return typeof b.getAudioLog === 'function' ? b.getAudioLog() : [];
        }"""
    )

    if wav_b64:
        if "," in wav_b64:
            wav_b64 = wav_b64.split(",", 1)[1]
        out_wav.write_bytes(base64.b64decode(wav_b64))
        print(
            f"[record-demo] Exported Web Audio WAV: {out_wav.stat().st_size / 1024:.1f} KB "
            f"({len(audio_events)} audio events)"
        )
    else:
        print("[record-demo] WARNING: renderRecordedAudioWav unavailable; generating silent fallback track.")
        subprocess.run(
            [
                "ffmpeg", "-y", "-f", "lavfi",
                "-i", f"anullsrc=r=48000:cl=stereo:d={actual_gameplay_sec + ENDCARD_SECONDS:.2f}",
                str(out_wav),
            ],
            check=True,
            capture_output=True,
        )

    final_state = page.evaluate("() => window.__STYLE_SWAP__.getState()")
    return {
        "styles": styles,
        "swaps": swap_log,
        "goalReached": goal_reached,
        "goalFrame": goal_frame,
        "goalTimeSec": round(goal_frame / FPS, 3) if goal_frame is not None else None,
        "audioEventCount": len(audio_events),
        "capturedFrames": captured_frames,
        "gameplayDurationSec": round(actual_gameplay_sec, 3),
        "finalState": final_state,
    }


def build_synced_overlay_cues(capture_meta: dict[str, Any]) -> list[dict[str, Any]]:
    swaps_list: list[dict[str, Any]] = capture_meta.get("swaps", [])
    gameplay_sec = float(capture_meta.get("gameplayDurationSec", 24.0))
    goal_t = capture_meta.get("goalTimeSec")
    goal_start = float(goal_t) if goal_t is not None else max(0.0, gameplay_sec - 1.4)

    style_meta = {
        "ballpoint-doodle": ("Ballpoint", "#1D4ED8", "Notebook ink + lo-fi click"),
        "delft-porcelain":  ("Delft Mug", "#1B4793", "Mid-jump porcelain + ceramic bell"),
        "comic-halftone":   ("Comic Ink", "#E11D48", "Halftone pop + arcade synth"),
        "felt-patch":       ("Craft Felt", "#D97706", "Stitched plush + warm marimba"),
        "desk-platformer":  ("Desk Photo", "#B45309", "Real desk repainted live"),
    }

    first_swap_t = float(swaps_list[0]["timeSec"]) if swaps_list else 0.90
    cues: list[dict[str, Any]] = [
        {
            "start": 0.04,
            "end": max(0.32, first_swap_t - 0.06),
            "tag": "01 · Ballpoint",
            "text": "Live play — zero pause",
            "accent": "#1D4ED8",
        }
    ]

    for idx, sw in enumerate(swaps_list):
        t_start = float(sw["timeSec"])
        next_t = float(swaps_list[idx + 1]["timeSec"]) if idx + 1 < len(swaps_list) else goal_start
        t_end = min(next_t - 0.14, t_start + 1.55)
        if t_end <= t_start + 0.25:
            t_end = min(next_t - 0.04, t_start + 0.85)
        sid = str(sw.get("styleId", ""))
        label, accent, desc = style_meta.get(sid, (sid, "#1D4ED8", "Mid-jump live swap"))
        num = idx + 2
        if num <= 5:
            tag = f"0{num} · {label}"
            text = desc
        else:
            tag = f"Swap #{idx + 1} · {label}"
            text = "Mid-jump reskin · 60 fps"
        cues.append({
            "start": round(t_start, 3),
            "end": round(t_end, 3),
            "tag": tag,
            "text": text,
            "accent": accent,
        })

    cues.append({
        "start": round(goal_start, 3),
        "end": round(max(goal_start + 0.45, gameplay_sec - 0.05), 3),
        "tag": "Stage clear",
        "text": f"5 styles · {len(swaps_list)} live swaps · 1 run",
        "accent": "#18181B",
    })
    return cues


def capture_hyperframes(
    page: Any,
    url: str,
    frames: int,
    out_path: Path,
    *,
    transparent: bool,
    custom_cues: list[dict[str, Any]] | None = None,
    verify_images: bool = False,
) -> list[dict[str, Any]]:
    page.add_init_script("window.__HF_DETERMINISTIC__ = true;")
    page.goto(url, wait_until="networkidle")
    page.wait_for_function("() => typeof window.__hyperframesSeek === 'function'", timeout=15000)
    page.evaluate("() => document.fonts ? document.fonts.ready : Promise.resolve()")

    if verify_images:
        page.wait_for_function(
            "() => window.__HF_ASSETS_LOADED__ === true || typeof window.__HF_READY__ === 'undefined'",
            timeout=15000,
        )
        img_status: list[dict[str, Any]] = page.evaluate(
            """() => {
                if (Array.isArray(window.__HF_IMAGE_STATUS__)) return window.__HF_IMAGE_STATUS__;
                return Array.from(document.querySelectorAll('img')).map((img) => ({
                    alt: img.alt,
                    src: img.currentSrc || img.src,
                    complete: img.complete,
                    naturalWidth: img.naturalWidth,
                    naturalHeight: img.naturalHeight,
                }));
            }"""
        )
        broken = [i for i in img_status if not i.get("complete") or int(i.get("naturalWidth", 0)) <= 0]
        if broken:
            raise RuntimeError(f"HyperFrames composition {url} has broken images: {broken}")
    else:
        img_status = []

    if custom_cues is not None:
        page.evaluate(
            "(cues) => { if (typeof window.__setHyperframesCues === 'function') window.__setHyperframesCues(cues); }",
            custom_cues,
        )

    ff = spawn_ffmpeg_png_pipe(out_path, alpha=transparent)
    assert ff.stdin is not None

    for f in range(frames):
        t = f / FPS
        page.evaluate("(sec) => window.__hyperframesSeek(sec)", t)
        png_bytes = page.screenshot(type="png", omit_background=transparent, full_page=False)
        ff.stdin.write(png_bytes)

    finish_ffmpeg(ff, f"hyperframes-{out_path.stem}")
    print(f"[record-demo] Rendered HyperFrames {out_path.name} ({frames} frames @ {FPS} fps)")
    return img_status


def measure_audio_volume(mp4_path: Path) -> dict[str, float | None]:
    proc = subprocess.run(
        ["ffmpeg", "-i", str(mp4_path), "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True,
        text=True,
    )
    stderr = proc.stderr or ""
    mean_match = re.search(r"mean_volume:\s*([-\d.]+)\s*dB", stderr)
    max_match = re.search(r"max_volume:\s*([-\d.]+)\s*dB", stderr)
    return {
        "meanVolumeDb": float(mean_match.group(1)) if mean_match else None,
        "maxVolumeDb": float(max_match.group(1)) if max_match else None,
    }


def mux_final_mp4(
    gameplay_raw: Path,
    overlay_mov: Path,
    endcard_mp4: Path,
    audio_wav: Path,
    out_mp4: Path,
) -> dict[str, Any]:
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    chosen_crf = 20

    for crf in (20, 22, 24, 26, 28):
        chosen_crf = crf
        filter_complex = (
            "[0:v][1:v]overlay=0:0:shortest=1:format=auto[mainv];"
            "[mainv][2:v]concat=n=2:v=1:a=0[vout]"
        )
        cmd = [
            "ffmpeg", "-y",
            "-i", str(gameplay_raw),
            "-i", str(overlay_mov),
            "-i", str(endcard_mp4),
            "-i", str(audio_wav),
            "-filter_complex", filter_complex,
            "-map", "[vout]",
            "-map", "3:a:0",
            "-c:v", "libx264",
            "-profile:v", "high",
            "-level:v", "4.2",
            "-pix_fmt", "yuv420p",
            "-r", str(FPS),
            "-crf", str(crf),
            "-movflags", "+faststart",
            "-c:a", "aac",
            "-b:a", "192k",
            "-ar", "48000",
            "-shortest",
            str(out_mp4),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True)
        if proc.returncode != 0:
            raise RuntimeError(f"Final ffmpeg mux failed:\n{proc.stderr}")

        size_bytes = out_mp4.stat().st_size
        print(f"[record-demo] Muxed CRF {crf}: {size_bytes / (1024 * 1024):.2f} MB")
        if size_bytes < MAX_SIZE_BYTES:
            break

    probe = subprocess.run(
        [
            "ffprobe", "-v", "error", "-print_format", "json",
            "-show_format", "-show_streams", str(out_mp4),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    info = json.loads(probe.stdout)
    vstream = next((s for s in info.get("streams", []) if s.get("codec_type") == "video"), {})
    astream = next((s for s in info.get("streams", []) if s.get("codec_type") == "audio"), {})
    vol = measure_audio_volume(out_mp4)
    return {
        "path": str(out_mp4),
        "sizeBytes": out_mp4.stat().st_size,
        "sizeMB": round(out_mp4.stat().st_size / (1024 * 1024), 2),
        "crf": chosen_crf,
        "durationSec": round(float(info.get("format", {}).get("duration", 0)), 2),
        "width": vstream.get("width"),
        "height": vstream.get("height"),
        "fps": vstream.get("r_frame_rate"),
        "pixFmt": vstream.get("pix_fmt"),
        "vCodec": vstream.get("codec_name"),
        "vProfile": vstream.get("profile"),
        "aCodec": astream.get("codec_name"),
        "audioVolume": vol,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Record 1920x1080 @ 60 fps demo MP4 for nbt-style-swap")
    parser.add_argument("--url", default="http://127.0.0.1:5415", help="Running Vite app URL")
    parser.add_argument("--out", default=str(ROOT / "demo" / "nbt-style-swap.mp4"), help="Output MP4 path")
    parser.add_argument(
        "--allow-placeholders",
        action="store_true",
        help="Allow HOLD dry-run recording (forces output to demo/dry-run-placeholder.mp4 unless overridden)",
    )
    args = parser.parse_args()

    out_path = Path(args.out).resolve()
    if not args.allow_placeholders:
        run_visual_audit_strict()
    else:
        if out_path.name == "nbt-style-swap.mp4":
            out_path = ROOT / "demo" / "dry-run-placeholder.mp4"
        print(f"[record-demo] HOLD DRY-RUN MODE: writing to {out_path}")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    static_server, static_port = start_static_server()
    tmpdir = Path(tempfile.mkdtemp(dir=str(ROOT / "demo"), prefix=".tmp-rec-"))
    try:
        gameplay_raw = tmpdir / "gameplay.mp4"
        overlay_mov = tmpdir / "hf-overlay.mov"
        endcard_mp4 = tmpdir / "hf-endcard.mp4"
        audio_wav = tmpdir / "webaudio.wav"

        with sync_playwright() as p:
            browser = p.chromium.launch(
                headless=True,
                args=[
                    "--no-sandbox",
                    "--disable-gpu-sandbox",
                    "--autoplay-policy=no-user-gesture-required",
                ],
            )
            context = browser.new_context(
                viewport={"width": WIDTH, "height": HEIGHT},
                device_scale_factor=1,
            )

            # 1. Gameplay capture
            game_page = context.new_page()
            game_page.goto(args.url, wait_until="networkidle")
            capture_meta = capture_gameplay(game_page, gameplay_raw, audio_wav)
            game_page.close()

            # 2. HyperFrames kinetic overlay (transparent RGBA, matched to gameplay frame count & exact swap times)
            ov_page = context.new_page()
            overlay_cues = build_synced_overlay_cues(capture_meta)
            capture_hyperframes(
                ov_page,
                f"http://127.0.0.1:{static_port}/hyperframes/kinetic-overlay/index.html",
                int(capture_meta.get("capturedFrames", MAX_GAMEPLAY_FRAMES)),
                overlay_mov,
                transparent=True,
                custom_cues=overlay_cues,
            )
            ov_page.close()

            # 3. HyperFrames end card (opaque 3.2 s)
            ec_page = context.new_page()
            endcard_images = capture_hyperframes(
                ec_page,
                f"http://127.0.0.1:{static_port}/hyperframes/end-card/index.html?appOrigin={args.url}",
                ENDCARD_FRAMES,
                endcard_mp4,
                transparent=False,
                verify_images=True,
            )
            ec_page.close()

            browser.close()

        summary = mux_final_mp4(gameplay_raw, overlay_mov, endcard_mp4, audio_wav, out_path)
        capture_meta["endCardImages"] = endcard_images
        capture_meta["overlayCues"] = overlay_cues
        summary["captureMeta"] = capture_meta
        report_path = out_path.with_suffix(".json")
        report_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
        print("\n=== DEMO RECORDING SUMMARY ===")
        print(json.dumps(summary, indent=2))
    finally:
        static_server.shutdown()
        shutil.rmtree(tmpdir, ignore_errors=True)


if __name__ == "__main__":
    main()
