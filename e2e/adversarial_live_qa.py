#!/usr/bin/env python3
"""Reusable Adversarial Live QA Runner for Precious (ORIGINAL_REQUEST.md §5).

Executes all 4 mandatory dynamic browser validations on Desktop (1280x720) & Mobile (390x844):
  1. Multi-frame skeletal animation capture (6 frames @ 0.3s) in Desktop Iso, Desktop 3P, Mobile Iso
     + Pillow contact sheets + limb-angle deltas & frozenLod2NpcCount (KS-A).
  2. Continuous simulation traffic & pedestrian telemetry (default 60s @ 0.5s = 120 samples)
     + optional WebM recording & FFmpeg/Pillow frame sheet (KS-B, KS-C).
  3. Multi-hour (08:30, 12:30, 16:00, 22:30) interior & population occupancy audit across
     commercial establishments & residential homes (KS-D).
  4. Full camera, cutaway (KS-G), 3P interior framing (KS-E), Chase Cam 360° orbit + INV-ARCH-06 lock,
     1P on-foot (KS-F, reticle, raycast, Pointer Lock), Cockpit, Mobile 390x844 ergonomics,
     Audio AnalyserNode RMS/peak + pause-gate, Perf breakdown, Pause 0.0% pixel-diff freeze,
     Console 0 errors/0 warnings, and optional --check-ci (KS-H).

Strictly opaque-box. Never hardcodes pass/fail results. Gracefully reports NOT_YET_IMPLEMENTED
on pre-fix epochs where M1+ telemetry hooks are absent.
"""
from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import argparse
import datetime
import json
import math
import time
from pathlib import Path
from typing import Any

# Ensure repo root is on sys.path when executed directly as `python3 -B e2e/adversarial_live_qa.py`
_THIS_DIR = Path(__file__).resolve().parent
_REPO_ROOT = _THIS_DIR.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from e2e.harness import (
    DEFAULT_OUT_ROOT,
    FIXED_VENUES,
    EphemeralViteServer,
    PlaywrightSession,
    analyze_frame_entropy,
    audit_touch_targets,
    build_contact_sheet,
    compute_image_diff_ratio,
    dev_set_time,
    dev_teleport,
    extract_webm_frames,
    get_audio_debug,
    get_perf_debug,
    get_qa_debug,
    goto_menu,
    install_signal_cleanup_handlers,
    probe_capabilities,
    read_hud_state,
    run_all_ci_gates,
    safe_screenshot,
    set_camera_mode,
    set_speed,
    start_new_life,
    strict_bool,
    strict_int,
    strict_num,
    toggle_car,
    wait_raf,
    write_json_report,
)

_LIVE_QA_STORAGE: dict[str, str] = {
    "precious:onboardingDismissed": "true",
    "precious:devMode": "true",
}
_FIXED_VENUE_BY_ID: dict[str, dict[str, Any]] = {v["id"]: v for v in FIXED_VENUES}


def _log(msg: str) -> None:
    print(f"[LiveQA] {msg}", file=sys.stderr, flush=True)


def _limb_delta(samples: list[dict[str, Any]]) -> dict[str, Any]:
    """Computes observed limb-angle deltas from multi-frame qaDebug.characters snapshots."""
    by_npc: dict[str, list[dict[str, float]]] = {}
    player_angles: list[dict[str, float]] = []
    frozen_vals: list[int] = []
    player_skinned_vals: list[bool] = []
    skinned_npc_counts: list[int] = []

    for snap in samples:
        if not snap or not isinstance(snap, dict):
            continue
        chars = snap.get("characters")
        if not isinstance(chars, dict):
            continue
        fr = strict_int(chars, "frozenLod2NpcCount")
        if fr is not None:
            frozen_vals.append(fr)
        ps = strict_bool(chars, "playerSkinned")
        if ps is not None:
            player_skinned_vals.append(ps)
        sc = strict_int(chars, "skinnedNpcCount")
        if sc is not None:
            skinned_npc_counts.append(sc)
        pl = chars.get("playerLimbSampleRad")
        if isinstance(pl, dict):
            parsed_pl: dict[str, float] = {}
            for k in ("lHip", "rHip", "lShoulder", "rShoulder"):
                fv = strict_num(pl, k)
                if fv is not None:
                    parsed_pl[k] = fv
            if parsed_pl:
                player_angles.append(parsed_pl)
        for npc in chars.get("animatedNpcSamples") or []:
            if not isinstance(npc, dict):
                continue
            nid = str(npc.get("id", "unknown"))
            entry: dict[str, float] = {}
            for k in ("lHipRad", "rHipRad", "lShoulderRad", "rShoulderRad", "speed", "distM"):
                fv = strict_num(npc, k)
                if fv is not None:
                    entry[k] = fv
            if entry:
                by_npc.setdefault(nid, []).append(entry)

    npc_max_delta = 0.0
    moving_npcs_seen = 0
    moving_npcs_articulating = 0
    for _nid, series in by_npc.items():
        if len(series) < 2:
            continue
        max_spd = max((s.get("speed", 0.0) for s in series), default=0.0)
        deltas = []
        for key in ("lHipRad", "rHipRad", "lShoulderRad", "rShoulderRad"):
            vals = [s[key] for s in series if key in s]
            if len(vals) >= 2:
                deltas.append(max(vals) - min(vals))
        best = max(deltas, default=0.0)
        npc_max_delta = max(npc_max_delta, best)
        if max_spd > 0.05:
            moving_npcs_seen += 1
            if best > 0.01:
                moving_npcs_articulating += 1

    player_max_delta = 0.0
    if len(player_angles) >= 2:
        for key in ("lHip", "rHip", "lShoulder", "rShoulder"):
            vals = [s[key] for s in player_angles if key in s]
            if len(vals) >= 2:
                player_max_delta = max(player_max_delta, max(vals) - min(vals))

    return {
        "max_frozen_lod2_npc_count": max(frozen_vals) if frozen_vals else None,
        "has_frozen_field": len(frozen_vals) > 0,
        "player_skinned": all(player_skinned_vals) if player_skinned_vals else None,
        "has_player_skinned": len(player_skinned_vals) > 0,
        "player_limb_samples_seen": len(player_angles),
        "max_skinned_npc_count": max(skinned_npc_counts) if skinned_npc_counts else None,
        "unique_npcs_sampled": len(by_npc),
        "moving_npcs_seen": moving_npcs_seen,
        "moving_npcs_articulating": moving_npcs_articulating,
        "npc_max_limb_delta_rad": round(npc_max_delta, 4),
        "player_max_limb_delta_rad": round(player_max_delta, 4),
    }


def _capture_multiframe_sequence(
    page: Any,
    frame_dir: Path,
    sheet_path: Path,
    *,
    prefix: str,
    frame_count: int = 5,
    interval_s: float = 0.3,
    move_key: str | None = "KeyD",
    thumb_size: tuple[int, int] = (426, 240),
) -> dict[str, Any]:
    """Captures N spaced frames with real movement between shots and stitches a Pillow contact sheet."""
    frame_dir.mkdir(parents=True, exist_ok=True)
    paths: list[Path] = []
    labels: list[str] = []
    qa_samples: list[dict[str, Any]] = []

    for i in range(frame_count):
        t_mark = round(i * interval_s, 2)
        fpath = frame_dir / f"{prefix}_f{i:02d}.png"
        _log(f"Capturing {prefix} frame {i + 1}/{frame_count}")
        safe_screenshot(page, fpath)
        paths.append(fpath)
        qa = get_qa_debug(page)
        if qa:
            qa_samples.append(qa)
        hud = read_hud_state(page)
        labels.append(f"{prefix} t={t_mark:.2f}s | {hud.get('camera_text') or '?'} | {hud.get('time') or ''}")
        if i < frame_count - 1:
            if move_key:
                page.keyboard.down(move_key)
                try:
                    time.sleep(interval_s)
                    wait_raf(page, 1)
                finally:
                    page.keyboard.up(move_key)
            else:
                time.sleep(interval_s)
                wait_raf(page, 1)

    diffs: list[dict[str, Any]] = []
    for i in range(len(paths) - 1):
        diffs.append(compute_image_diff_ratio(paths[i], paths[i + 1]))

    max_changed_ratio = max((d["changed_pixel_ratio"] for d in diffs), default=0.0)
    avg_changed_ratio = sum(d["changed_pixel_ratio"] for d in diffs) / max(1, len(diffs))
    first_entropy = analyze_frame_entropy(paths[0]) if paths else {}

    build_contact_sheet(paths, labels, sheet_path, cols=3, thumb_size=thumb_size)

    return {
        "frame_count": len(paths),
        "interval_s": interval_s,
        "contact_sheet": str(sheet_path),
        "first_frame_entropy": first_entropy,
        "inter_frame_diffs": diffs,
        "max_changed_pixel_ratio": round(max_changed_ratio, 6),
        "avg_changed_pixel_ratio": round(avg_changed_ratio, 6),
        "qa_telemetry_present": len(qa_samples) > 0,
        "limb_metrics": _limb_delta(qa_samples) if qa_samples else None,
    }


def _run_p1_desktop(
    page_d: Any,
    logs_d: Any,
    frames_dir: Path,
    sheets_dir: Path,
    *,
    frame_count: int = 5,
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], dict[str, Any]]:
    caps = probe_capabilities(page_d)
    if caps.get("has_dev_actions"):
        # Open Avenida Aurora south sidewalk (20,18): unobstructed SE Iso view with 6+ walking NPCs
        dev_set_time(page_d, 9, 0)
        dev_teleport(page_d, {"tx": 20, "ty": 18})
        set_speed(page_d, 1)
        set_camera_mode(page_d, "isometric")
        time.sleep(0.8)
        wait_raf(page_d, 3)
        iso_move_key = "KeyW"
    else:
        # Pre-M1A fallback: walk SE (KeyS) away from player_home roof onto open sidewalk/road
        dev_teleport(page_d, "vila_aurora")
        set_speed(page_d, 1)
        set_camera_mode(page_d, "isometric")
        wait_raf(page_d, 3)
        iso_move_key = "KeyS"

    desktop_iso = _capture_multiframe_sequence(
        page_d,
        frames_dir,
        sheets_dir / "anim_desktop_iso.png",
        prefix="desk_iso",
        frame_count=frame_count,
        interval_s=0.3,
        move_key=iso_move_key,
        thumb_size=(426, 240),
    )

    if caps.get("has_dev_actions"):
        # Re-center on (20,18) and orient player facing NW toward Avenida Aurora & walking NPCs
        dev_teleport(page_d, {"tx": 20, "ty": 18})
        page_d.keyboard.down("KeyW")
        try:
            time.sleep(0.15)
            wait_raf(page_d, 1)
        finally:
            page_d.keyboard.up("KeyW")

    set_camera_mode(page_d, "third_person")
    wait_raf(page_d, 3)
    desktop_3p = _capture_multiframe_sequence(
        page_d,
        frames_dir,
        sheets_dir / "anim_desktop_3p.png",
        prefix="desk_3p",
        frame_count=frame_count,
        interval_s=0.3,
        move_key="KeyW",
        thumb_size=(426, 240),
    )
    return caps, desktop_iso, desktop_3p, logs_d.summary()


def _run_p1_mobile(
    page_m: Any,
    logs_m: Any,
    frames_dir: Path,
    sheets_dir: Path,
    *,
    frame_count: int = 5,
) -> tuple[dict[str, Any], dict[str, Any]]:
    mob_caps = probe_capabilities(page_m)
    if mob_caps.get("has_dev_actions"):
        dev_set_time(page_m, 9, 0)
        dev_teleport(page_m, {"tx": 20, "ty": 18})
        set_speed(page_m, 1)
        set_camera_mode(page_m, "isometric")
        time.sleep(0.8)
        wait_raf(page_m, 3)
        # Tap open NW sidewalk in front of player on Avenida Aurora
        page_m.mouse.click(160, 360)
    else:
        dev_teleport(page_m, "vila_aurora")
        set_speed(page_m, 1)
        set_camera_mode(page_m, "isometric")
        wait_raf(page_m, 3)
        # Tap open SE sidewalk away from house roof
        page_m.mouse.click(240, 460)
    wait_raf(page_m, 1)
    mobile_iso = _capture_multiframe_sequence(
        page_m,
        frames_dir,
        sheets_dir / "anim_mobile_iso.png",
        prefix="mob_iso",
        frame_count=frame_count,
        interval_s=0.3,
        move_key=None,
        thumb_size=(220, 476),
    )
    return mobile_iso, logs_m.summary()


def _eval_ks_a(caps: dict[str, Any], desktop_iso: dict[str, Any], desktop_3p: dict[str, Any], mobile_iso: dict[str, Any]) -> dict[str, Any]:
    if not caps.get("has_qa_debug"):
        return {
            "status": "NOT_YET_IMPLEMENTED",
            "reason": "window.__preciousQaDebug() is absent on this epoch; cannot certify zero frozen LOD2 NPCs or skeletal limb deltas.",
        }
    seqs = [
        desktop_iso.get("limb_metrics"),
        desktop_3p.get("limb_metrics"),
        mobile_iso.get("limb_metrics"),
    ]
    if any(
        not isinstance(lm, dict)
        or lm.get("max_frozen_lod2_npc_count") is None
        or lm.get("player_skinned") is None
        for lm in seqs
    ):
        return {
            "status": "NOT_YET_IMPLEMENTED",
            "reason": "Missing frozenLod2NpcCount or playerSkinned telemetry in one or more multi-frame sequences.",
        }

    frozen_total = sum(int(lm["max_frozen_lod2_npc_count"]) for lm in seqs)
    all_player_skinned = all(lm["player_skinned"] is True for lm in seqs)
    unique_sampled = sum(int(lm.get("unique_npcs_sampled") or 0) for lm in seqs)
    moving_seen = sum(int(lm.get("moving_npcs_seen") or 0) for lm in seqs)
    moving_art = sum(int(lm.get("moving_npcs_articulating") or 0) for lm in seqs)
    max_player_delta = max(float(lm.get("player_max_limb_delta_rad") or 0.0) for lm in seqs)

    if frozen_total > 0:
        return {
            "status": "ACTIVE",
            "reason": f"Detected frozenLod2NpcCount={frozen_total} > 0 across Desktop Iso/3P & Mobile Iso (KS-A violated).",
        }
    if not all_player_skinned:
        return {
            "status": "ACTIVE",
            "reason": "playerSkinned is not True across all captured sequences (non-skinned primitive character).",
        }
    if unique_sampled == 0:
        return {
            "status": "ACTIVE",
            "reason": "0 NPCs sampled across Desktop Iso/3P & Mobile Iso; cannot certify zero frozen NPCs.",
        }
    if moving_seen > 0 and moving_art < moving_seen:
        return {
            "status": "ACTIVE",
            "reason": f"{moving_seen - moving_art}/{moving_seen} moving NPCs had 0 limb articulation delta across Iso/3P/Mobile.",
        }
    if moving_seen == 0 and max_player_delta <= 0.01:
        return {
            "status": "ACTIVE",
            "reason": f"0 moving NPCs observed and player limb delta={max_player_delta:.4f} rad <= 0.01; cannot certify skeletal articulation.",
        }
    return {
        "status": "PASS",
        "reason": (
            f"0 frozen LOD2 NPCs across Iso/3P/Mobile; playerSkinned=True; "
            f"{moving_art}/{moving_seen} moving NPCs articulating, unique_npcs={unique_sampled}, "
            f"player_max_limb_delta={max_player_delta:.4f} rad."
        ),
    }


def run_protocol_1_multiframe_animation(
    session: PlaywrightSession,
    base_url: str,
    out_dir: Path,
    *,
    seed: str = "qa-anim-1",
    desk_pair: tuple[Any, Any] | None = None,
    mob_pair: tuple[Any, Any] | None = None,
) -> dict[str, Any]:
    """Protocol 1: Multi-frame skeletal animation capture in Desktop Iso, Desktop 3P, Mobile Iso."""
    frames_dir = out_dir / "frames_anim"
    sheets_dir = out_dir / "contact_sheets"
    sheets_dir.mkdir(parents=True, exist_ok=True)

    owns_d = desk_pair is None
    if owns_d:
        ctx_d, page_d, logs_d = session.new_desktop_context(init_local_storage=_LIVE_QA_STORAGE)
    else:
        ctx_d = None
        page_d, logs_d = desk_pair
    try:
        if owns_d:
            goto_menu(page_d, base_url)
            start_new_life(page_d, seed=seed)
        caps, desktop_iso, desktop_3p, desk_logs = _run_p1_desktop(page_d, logs_d, frames_dir, sheets_dir)
    finally:
        if owns_d and ctx_d is not None:
            session.close_context(ctx_d)

    owns_m = mob_pair is None
    if owns_m:
        ctx_m, page_m, logs_m = session.new_mobile_context(init_local_storage=_LIVE_QA_STORAGE)
    else:
        ctx_m = None
        page_m, logs_m = mob_pair
    try:
        if owns_m:
            goto_menu(page_m, base_url)
            start_new_life(page_m, seed=seed)
        mobile_iso, mob_logs = _run_p1_mobile(page_m, logs_m, frames_dir, sheets_dir)
    finally:
        if owns_m and ctx_m is not None:
            session.close_context(ctx_m)

    return {
        "capabilities": caps,
        "desktop_iso": desktop_iso,
        "desktop_3p": desktop_3p,
        "mobile_iso": mobile_iso,
        "desktop_logs": desk_logs,
        "mobile_logs": mob_logs,
        "ks_a": _eval_ks_a(caps, desktop_iso, desktop_3p, mobile_iso),
    }


def run_protocol_2_continuous_traffic_pedestrians(
    session: PlaywrightSession,
    base_url: str,
    out_dir: Path,
    *,
    sim_seconds: float = 60.0,
    sample_interval_s: float = 0.5,
    record_video: bool = False,
    seed: str = "qa-traffic-1",
    desk_pair: tuple[Any, Any] | None = None,
) -> dict[str, Any]:
    """Protocol 2: Continuous traffic & pedestrian telemetry (default 60s @ 0.5s = 120 samples)."""
    videos_dir = out_dir / "videos" if record_video else None
    sheets_dir = out_dir / "contact_sheets"
    sheets_dir.mkdir(parents=True, exist_ok=True)

    owns_ctx = record_video or desk_pair is None
    if owns_ctx:
        ctx, page, logs = session.new_desktop_context(
            record_video_dir=videos_dir,
            init_local_storage=_LIVE_QA_STORAGE,
        )
    else:
        ctx = None
        page, logs = desk_pair
    video_path: Path | None = None
    try:
        if owns_ctx:
            goto_menu(page, base_url)
            start_new_life(page, seed=seed)
        caps = probe_capabilities(page)
        dev_teleport(page, "vila_aurora")
        set_camera_mode(page, "isometric")
        set_speed(page, 2)
        wait_raf(page, 3)

        target_samples = max(4, int(round(sim_seconds / sample_interval_s)))
        samples_recorded = 0
        qa_samples_count = 0
        traffic_schema_seen = False
        ped_schema_seen = False
        crosswalk_err_observed = False

        # Traffic accumulators
        total_vehicle_obs = 0
        crabbing_obs = 0
        sideways_stopped_obs = 0
        on_sidewalk_obs = 0
        deadlock_obs = 0
        max_lateral_ratio = 0.0
        max_stuck_seconds = 0.0

        # Pedestrian accumulators
        ped_compliant_total = 0
        ped_jaywalk_total = 0
        crosswalk_max_err_m = 0.0

        # Memory / perf series
        geoms: list[int] = []
        textures: list[int] = []
        programs: list[int] = []
        fps_samples: list[float] = []

        t_start = time.monotonic()
        for idx in range(target_samples):
            qa = get_qa_debug(page)
            perf = get_perf_debug(page)
            samples_recorded += 1

            if perf:
                g_val = strict_int(perf, "geometries")
                if g_val is not None:
                    geoms.append(g_val)
                t_val = strict_int(perf, "textures")
                if t_val is not None:
                    textures.append(t_val)
                p_val = strict_int(perf, "programCount")
                if p_val is not None:
                    programs.append(p_val)
                if isinstance(perf.get("frameMs"), dict):
                    avg_ms = strict_num(perf["frameMs"], "avg")
                    if avg_ms is not None and avg_ms > 0:
                        fps_samples.append(round(1000.0 / avg_ms, 2))

            if qa and isinstance(qa, dict):
                qa_samples_count += 1
                traffic = qa.get("traffic")
                if isinstance(traffic, dict) and isinstance(traffic.get("vehicles"), list):
                    traffic_schema_seen = True
                    for v in traffic["vehicles"]:
                        if not isinstance(v, dict):
                            continue
                        total_vehicle_obs += 1
                        lat_ratio = strict_num(v, "lateralRatio")
                        spd = strict_num(v, "speed")
                        stuck = strict_num(v, "stuckSeconds")
                        if lat_ratio is not None:
                            max_lateral_ratio = max(max_lateral_ratio, lat_ratio)
                        if stuck is not None:
                            max_stuck_seconds = max(max_stuck_seconds, stuck)
                        if strict_bool(v, "movingSidewaysWhileStopped") is True:
                            sideways_stopped_obs += 1
                        if spd is not None and lat_ratio is not None and spd > 0.2 and lat_ratio > 0.25:
                            crabbing_obs += 1
                        if strict_bool(v, "onSidewalk") is True:
                            on_sidewalk_obs += 1
                        if stuck is not None and stuck > 8.0:
                            deadlock_obs += 1

                peds = qa.get("pedestrians")
                if isinstance(peds, dict):
                    on_sw = strict_int(peds, "onSidewalkOrPlaza")
                    in_int = strict_int(peds, "inInterior")
                    on_cw = strict_int(peds, "onCrosswalk")
                    on_road = strict_int(peds, "onRoadOutsideCrosswalk")
                    cw_err = strict_num(peds, "crosswalkAlignmentMaxErrM")
                    if None not in (on_sw, in_int, on_cw, on_road):
                        ped_schema_seen = True
                        ped_compliant_total += int(on_sw) + int(in_int) + int(on_cw)
                        ped_jaywalk_total += int(on_road)
                    if cw_err is not None:
                        crosswalk_err_observed = True
                        crosswalk_max_err_m = max(crosswalk_max_err_m, cw_err)

            elapsed = time.monotonic() - t_start
            if samples_recorded >= 6 and elapsed >= sim_seconds:
                break
            next_due = (idx + 1) * sample_interval_s
            sleep_for = next_due - elapsed
            if sleep_for > 0.02 and idx < target_samples - 1:
                time.sleep(min(sleep_for, sample_interval_s))
            if idx < target_samples - 1:
                wait_raf(page, 1)

        elapsed_total = round(time.monotonic() - t_start, 2)
        if record_video and page.video:
            video_path = Path(page.video.path())
        set_speed(page, 1)
        log_summary = logs.summary()
    finally:
        if owns_ctx and ctx is not None:
            session.close_context(ctx)

    video_sheet: str | None = None
    if record_video and video_path and video_path.exists():
        extracted = extract_webm_frames(video_path, out_dir / "frames_video", scale="1280:720", max_frames=6)
        if extracted:
            sheet_dst = sheets_dir / "traffic_video_sheet.png"
            build_contact_sheet(
                extracted,
                [f"video frame {i+1}/{len(extracted)}" for i in range(len(extracted))],
                sheet_dst,
                cols=3,
            )
            video_sheet = str(sheet_dst)

    ped_total = ped_compliant_total + ped_jaywalk_total
    ped_compliant_ratio = (ped_compliant_total / ped_total) if ped_total > 0 else None

    # Evaluate KS-B & KS-C strictly (never coerce empty/missing telemetry to PASS!)
    if qa_samples_count == 0 or not traffic_schema_seen:
        ks_b = {
            "status": "NOT_YET_IMPLEMENTED",
            "reason": "window.__preciousQaDebug().traffic.vehicles absent on this epoch; cannot certify 0% crabbing/sidewalk climbs.",
        }
    elif total_vehicle_obs == 0:
        ks_b = {
            "status": "ACTIVE",
            "reason": f"0 vehicle observations recorded across {samples_recorded} samples; cannot certify 0% crabbing/sidewalk climbs.",
        }
    elif sideways_stopped_obs > 0 or crabbing_obs > 0 or on_sidewalk_obs > 0 or deadlock_obs > 0:
        ks_b = {
            "status": "ACTIVE",
            "reason": (
                f"Traffic violations over {samples_recorded} samples ({total_vehicle_obs} vehicle obs): "
                f"sideways_stopped={sideways_stopped_obs}, crabbing={crabbing_obs}, "
                f"on_sidewalk={on_sidewalk_obs}, deadlocks={deadlock_obs}"
            ),
        }
    else:
        ks_b = {
            "status": "PASS",
            "reason": f"0% crabbing, 0% sideways-stopped, 0% sidewalk climbs, 0 deadlocks across {total_vehicle_obs} vehicle samples.",
        }

    if qa_samples_count == 0 or not ped_schema_seen or not crosswalk_err_observed:
        ks_c = {
            "status": "NOT_YET_IMPLEMENTED",
            "reason": "window.__preciousQaDebug().pedestrians telemetry absent on this epoch; cannot certify >=95% sidewalk compliance.",
        }
    elif ped_total == 0 or ped_compliant_ratio is None:
        ks_c = {
            "status": "ACTIVE",
            "reason": f"0 pedestrian observations recorded across {samples_recorded} samples; cannot certify >=95% sidewalk compliance.",
        }
    elif ped_compliant_ratio < 0.95:
        ks_c = {
            "status": "ACTIVE",
            "reason": f"Pedestrian sidewalk/crosswalk compliance {ped_compliant_ratio*100:.1f}% < 95.0% ({ped_compliant_total}/{ped_total}).",
        }
    elif crosswalk_max_err_m > 0.5:
        ks_c = {
            "status": "ACTIVE",
            "reason": f"Core vs 3D crosswalk misalignment {crosswalk_max_err_m:.2f}m > 0.5m.",
        }
    else:
        ks_c = {
            "status": "PASS",
            "reason": f"Pedestrian compliance {ped_compliant_ratio*100:.1f}% >= 95% ({ped_compliant_total}/{ped_total}), crosswalk max err {crosswalk_max_err_m:.3f}m.",
        }

    return {
        "sim_seconds_requested": sim_seconds,
        "elapsed_wall_s": elapsed_total,
        "samples_recorded": samples_recorded,
        "qa_samples_count": qa_samples_count,
        "traffic": {
            "total_vehicle_obs": total_vehicle_obs,
            "crabbing_obs": crabbing_obs,
            "sideways_stopped_obs": sideways_stopped_obs,
            "on_sidewalk_obs": on_sidewalk_obs,
            "deadlock_obs": deadlock_obs,
            "max_lateral_ratio": round(max_lateral_ratio, 4),
            "max_stuck_seconds": round(max_stuck_seconds, 2),
        },
        "pedestrians": {
            "total_obs": ped_total,
            "compliant_obs": ped_compliant_total,
            "jaywalk_obs": ped_jaywalk_total,
            "compliant_ratio": round(ped_compliant_ratio, 4) if ped_compliant_ratio is not None else None,
            "crosswalk_alignment_max_err_m": round(crosswalk_max_err_m, 4) if crosswalk_err_observed else None,
        },
        "perf_stability": {
            "geometries_min": min(geoms) if geoms else None,
            "geometries_max": max(geoms) if geoms else None,
            "textures_min": min(textures) if textures else None,
            "textures_max": max(textures) if textures else None,
            "programs_max": max(programs) if programs else None,
            "fps_samples": len(fps_samples),
        },
        "video_path": str(video_path) if video_path else None,
        "video_contact_sheet": video_sheet,
        "logs": log_summary,
        "ks_b": ks_b,
        "ks_c": ks_c,
    }


def _teleport_venue(page: Any, venue_id: str) -> dict[str, Any]:
    """Teleports inside a venue by building ID, falling back to its FIXED_VENUES (tx,ty)."""
    res = dev_teleport(page, venue_id)
    if res.get("applied"):
        return res
    info = _FIXED_VENUE_BY_ID.get(venue_id)
    if info is not None:
        return dev_teleport(page, {"tx": info["tx"], "ty": info["ty"]})
    return res


def run_protocol_3_four_hour_interiors(
    session: PlaywrightSession,
    base_url: str,
    out_dir: Path,
    *,
    seed: str = "qa-interiors-1",
    desk_pair: tuple[Any, Any] | None = None,
) -> dict[str, Any]:
    """Protocol 3: Multi-hour (08:30, 12:30, 16:00, 22:30) interior & occupancy audit (KS-D)."""
    hours = [(8, 30, "08:30"), (12, 30, "12:30"), (16, 0, "16:00"), (22, 30, "22:30")]
    hour_venues: dict[str, list[str]] = {
        "08:30": ["market_building:16,4", "bakery:24,6", "cafe:18,27", "civic_hall:31,7", "gas_station:42,11"],
        "12:30": ["work_building:232,26", "clinic:249,23", "office_plaza:258,24", "market_building:232,44", "cafe:258,56"],
        "16:00": ["bookstore:122,202", "cafe:156,218", "civic_hall:164,218", "market_building:158,240", "gas_station:190,174"],
        "22:30": ["home_interior"],
    }
    frames_dir = out_dir / "frames_interiors"
    frames_dir.mkdir(parents=True, exist_ok=True)
    sheets_dir = out_dir / "contact_sheets"
    sheets_dir.mkdir(parents=True, exist_ok=True)

    owns_ctx = desk_pair is None
    if owns_ctx:
        ctx, page, logs = session.new_desktop_context(init_local_storage=_LIVE_QA_STORAGE)
    else:
        ctx = None
        page, logs = desk_pair
    hour_reports: dict[str, Any] = {}
    shot_paths: list[Path] = []
    shot_labels: list[str] = []
    try:
        if owns_ctx:
            goto_menu(page, base_url)
            start_new_life(page, seed=seed)
        caps = probe_capabilities(page)
        set_camera_mode(page, "isometric")

        for h, m, label in hours:
            t_res = dev_set_time(page, h, m)
            visited_venues: list[dict[str, Any]] = []
            merged_by_building: dict[str, Any] = {}
            max_empty_open: int | None = None
            interiors: dict[str, Any] | None = None

            if caps.get("has_dev_actions"):
                venues_for_hour = hour_venues[label]
                primary_venue = venues_for_hour[0]
                for v_idx, venue_id in enumerate(venues_for_hour):
                    tp_res = _teleport_venue(page, venue_id)
                    wait_raf(page, 3)
                    qa_v = get_qa_debug(page)
                    inter_v = (qa_v or {}).get("interiors") if isinstance(qa_v, dict) else None
                    v_bldg_info = None
                    if isinstance(inter_v, dict):
                        e_cnt = strict_int(inter_v, "openCommercialEmptyCount")
                        if e_cnt is not None:
                            max_empty_open = e_cnt if max_empty_open is None else max(max_empty_open, e_cnt)
                        by_b = inter_v.get("byBuilding")
                        if isinstance(by_b, dict):
                            for bid, binfo in by_b.items():
                                if isinstance(binfo, dict):
                                    merged_by_building[bid] = binfo
                            v_bldg_info = by_b.get(venue_id)
                    visited_venues.append({"venue_id": venue_id, "teleport": tp_res, "occupancy": v_bldg_info})
                    if v_idx == 0:
                        hud = read_hud_state(page)
                        shot = frames_dir / f"interior_{h:02d}{m:02d}.png"
                        _log(f"P3 4-hour interior capture {label} @ {primary_venue}")
                        safe_screenshot(page, shot)
                        shot_paths.append(shot)
                        shot_labels.append(f"Audit {label} {primary_venue} (HUD {hud.get('time') or '?'})")
                if merged_by_building or max_empty_open is not None:
                    interiors = {
                        "openCommercialEmptyCount": max_empty_open,
                        "byBuilding": merged_by_building,
                    }
            else:
                if h == 22:
                    dev_teleport(page, "home_interior")
                elif h == 8:
                    dev_teleport(page, "vila_aurora")
                elif h == 12:
                    dev_teleport(page, "porto_sol")
                else:
                    dev_teleport(page, "serra_verde")
                wait_raf(page, 4)
                hud = read_hud_state(page)
                qa = get_qa_debug(page)
                shot = frames_dir / f"interior_{h:02d}{m:02d}.png"
                _log(f"P3 4-hour interior capture {label}")
                safe_screenshot(page, shot)
                shot_paths.append(shot)
                shot_labels.append(f"Audit {label} (HUD {hud.get('time') or '?'})")
                interiors = (qa or {}).get("interiors") if isinstance(qa, dict) else None

            hour_reports[label] = {
                "time_set": t_res,
                "hud_time": hud.get("time"),
                "visited_venues": visited_venues,
                "interiors": interiors,
                "screenshot": str(shot),
                "entropy": analyze_frame_entropy(shot),
            }

        sheet_path = sheets_dir / "interiors_4hour_audit.png"
        build_contact_sheet(shot_paths, shot_labels, sheet_path, cols=2)
        log_summary = logs.summary()
    finally:
        if owns_ctx and ctx is not None:
            session.close_context(ctx)

    # Evaluate KS-D strictly (never coerce missing/None fields to 0/PASS!)
    if not caps.get("has_qa_debug"):
        ks_d = {
            "status": "NOT_YET_IMPLEMENTED",
            "reason": "window.__preciousQaDebug().interiors absent on this epoch; cannot certify staffed open commercial venues or night residents.",
        }
    else:
        missing_telemetry: list[str] = []
        empty_open_violations: list[str] = []
        visited_empty_venues: list[str] = []
        for label in ("08:30", "12:30", "16:00"):
            inter = hour_reports[label].get("interiors")
            if not isinstance(inter, dict):
                missing_telemetry.append(f"{label}:interiors")
                continue
            empty_cnt = strict_int(inter, "openCommercialEmptyCount")
            by_b = inter.get("byBuilding")
            if empty_cnt is None or not isinstance(by_b, dict) or len(by_b) == 0:
                missing_telemetry.append(f"{label}:openCommercialEmptyCount/byBuilding")
                continue
            if empty_cnt > 0:
                empty_open_violations.append(f"{label}: openCommercialEmptyCount={empty_cnt}")
            for vv in hour_reports[label].get("visited_venues") or []:
                occ = vv.get("occupancy")
                if isinstance(occ, dict):
                    w_cnt = strict_int(occ, "workers")
                    if w_cnt is not None and w_cnt <= 0:
                        visited_empty_venues.append(f"{label}:{vv['venue_id']}(workers={w_cnt})")

        inter_night = hour_reports["22:30"].get("interiors")
        night_by_b = inter_night.get("byBuilding") if isinstance(inter_night, dict) else None
        night_residents = 0
        night_res_field_seen = False
        if isinstance(night_by_b, dict) and len(night_by_b) > 0:
            for _bid, info in night_by_b.items():
                if isinstance(info, dict):
                    r_cnt = strict_int(info, "residents")
                    if r_cnt is not None:
                        night_res_field_seen = True
                        night_residents += r_cnt
        else:
            missing_telemetry.append("22:30:byBuilding")

        if missing_telemetry or not night_res_field_seen:
            ks_d = {
                "status": "NOT_YET_IMPLEMENTED",
                "reason": f"Incomplete qaDebug.interiors telemetry: missing={missing_telemetry}, night_residents_field={night_res_field_seen}.",
            }
        elif empty_open_violations or visited_empty_venues:
            reasons = empty_open_violations + ([f"Unstaffed visited venues: {visited_empty_venues[:8]}"] if visited_empty_venues else [])
            ks_d = {"status": "ACTIVE", "reason": "; ".join(reasons)}
        elif night_residents == 0:
            ks_d = {"status": "ACTIVE", "reason": "0 residents observed inside residential buildings at 22:30."}
        else:
            ks_d = {
                "status": "PASS",
                "reason": f"0 empty open commercial venues across 08:30/12:30/16:00; {night_residents} residents home at 22:30.",
            }

    return {
        "hours": hour_reports,
        "venues_catalog_count": len(FIXED_VENUES),
        "contact_sheet": str(sheet_path),
        "logs": log_summary,
        "ks_d": ks_d,
    }


def run_protocol_4_cameras_controls_mobile_audio_perf(
    session: PlaywrightSession,
    base_url: str,
    out_dir: Path,
    *,
    check_ci: bool = False,
    seed: str = "qa-cam-1",
    desk_pair: tuple[Any, Any] | None = None,
    mob_pair: tuple[Any, Any] | None = None,
    pre_menu_audio: dict[str, Any] | None = None,
    pre_menu_perf: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Protocol 4: Cameras, Cutaway (KS-G), 3P interior (KS-E), Chase Cam 360° + INV-ARCH-06,
    1P (KS-F, reticle, raycast), Cockpit, Mobile 390x844 ergonomics, Audio RMS & pause-gate,
    Pause 0.0% pixel-diff freeze, Perf breakdown, Console 0 errors/0 warnings, optional CI (KS-H).
    """
    frames_dir = out_dir / "frames_cameras"
    frames_dir.mkdir(parents=True, exist_ok=True)
    sheets_dir = out_dir / "contact_sheets"
    sheets_dir.mkdir(parents=True, exist_ok=True)

    # --- Desktop Camera, Cutaway, Driving, Audio & Pause Audit ---
    owns_d = desk_pair is None
    if owns_d:
        ctx_d, page_d, logs_d = session.new_desktop_context(init_local_storage=_LIVE_QA_STORAGE)
    else:
        ctx_d = None
        page_d, logs_d = desk_pair
    cam_shots: list[Path] = []
    cam_labels: list[str] = []
    qa_iso_comm: dict[str, Any] | None = None
    try:
        if owns_d:
            goto_menu(page_d, base_url)
            menu_audio = get_audio_debug(page_d)
            menu_perf = get_perf_debug(page_d)
            start_new_life(page_d, seed=seed)
        else:
            menu_audio = pre_menu_audio
            menu_perf = pre_menu_perf
        caps = probe_capabilities(page_d)

        # 1. Iso cutaway inside player_home AND commercial storefront (KS-G)
        dev_teleport(page_d, "home_interior")
        set_camera_mode(page_d, "isometric")
        wait_raf(page_d, 4)
        qa_iso_int = get_qa_debug(page_d)
        p_iso_int = frames_dir / "cam_iso_interior.png"
        _log("P4 capturing Iso interior cutaway (home)")
        safe_screenshot(page_d, p_iso_int)
        cam_shots.append(p_iso_int)
        cam_labels.append("Iso Home Cutaway")

        if caps.get("has_dev_actions"):
            _teleport_venue(page_d, "market_building:16,4")
            set_camera_mode(page_d, "isometric")
            wait_raf(page_d, 4)
            qa_iso_comm = get_qa_debug(page_d)
            p_iso_comm = frames_dir / "cam_iso_commercial_cutaway.png"
            _log("P4 capturing Iso commercial cutaway (market_building:16,4)")
            safe_screenshot(page_d, p_iso_comm)
            cam_shots.append(p_iso_comm)
            cam_labels.append("Iso Market Cutaway")
            dev_teleport(page_d, "home_interior")
            wait_raf(page_d, 2)

        # 2. 3P inside interior + pointer drag (KS-E)
        set_camera_mode(page_d, "third_person")
        wait_raf(page_d, 3)
        page_d.mouse.move(640, 360)
        page_d.mouse.down()
        page_d.mouse.move(780, 340, steps=6)
        page_d.mouse.up()
        wait_raf(page_d, 3)
        qa_3p_int = get_qa_debug(page_d)
        p_3p_int = frames_dir / "cam_3p_interior.png"
        _log("P4 capturing 3P interior framing")
        safe_screenshot(page_d, p_3p_int)
        cam_shots.append(p_3p_int)
        cam_labels.append("3P Interior Framing")

        # 3. 1P on foot outdoors (KS-F)
        dev_teleport(page_d, "home_outside")
        set_camera_mode(page_d, "first_person")
        wait_raf(page_d, 3)
        hud_1p = read_hud_state(page_d)
        qa_1p = get_qa_debug(page_d)
        p_1p = frames_dir / "cam_1p_onfoot.png"
        _log("P4 capturing 1P on-foot reticle")
        safe_screenshot(page_d, p_1p)
        cam_shots.append(p_1p)
        cam_labels.append("1P On-Foot Reticle")

        # 4. Car boarding, INV-ARCH-06 strict Iso lock, Chase Cam 360° orbit & Cockpit
        dev_teleport(page_d, "car")
        set_camera_mode(page_d, "isometric")
        wait_raf(page_d, 2)
        toggle_car(page_d)
        wait_raf(page_d, 3)
        hud_car_initial = read_hud_state(page_d)

        # Cycle V 5 times in car and ensure Iso NEVER appears
        in_car_modes_seen: list[str] = []
        for _ in range(5):
            h = read_hud_state(page_d)
            if h.get("camera_text"):
                in_car_modes_seen.append(str(h["camera_text"]))
            page_d.keyboard.press("KeyV")
            wait_raf(page_d, 2)
        inv_arch_06_ok = bool(hud_car_initial.get("in_car")) and all(
            "iso" not in m.lower() for m in in_car_modes_seen
        )

        # Chase Cam 360° orbit probe
        set_camera_mode(page_d, "third_person")
        wait_raf(page_d, 3)
        qa_chase_before = get_qa_debug(page_d)
        p_chase_before = frames_dir / "cam_chase_before.png"
        _log("P4 capturing 3P Chase Cam before/after orbit")
        safe_screenshot(page_d, p_chase_before)
        page_d.mouse.move(640, 360)
        page_d.mouse.down()
        page_d.mouse.move(880, 350, steps=10)
        page_d.mouse.up()
        wait_raf(page_d, 3)
        qa_chase_after = get_qa_debug(page_d)
        p_chase_after = frames_dir / "cam_chase_after.png"
        safe_screenshot(page_d, p_chase_after)
        chase_drag_diff = compute_image_diff_ratio(p_chase_before, p_chase_after)
        cam_shots.append(p_chase_after)
        cam_labels.append("3P Chase Cam Orbit")

        yaw_before = ((qa_chase_before or {}).get("camera") or {}).get("yawRad")
        yaw_after = ((qa_chase_after or {}).get("camera") or {}).get("yawRad")
        chase_yaw_delta = (
            abs(float(yaw_after) - float(yaw_before))
            if isinstance(yaw_before, (int, float)) and isinstance(yaw_after, (int, float))
            else None
        )

        # Cockpit capture
        set_camera_mode(page_d, "first_person")
        wait_raf(page_d, 3)
        hud_cockpit = read_hud_state(page_d)
        p_cockpit = frames_dir / "cam_cockpit.png"
        _log("P4 capturing 1P Cockpit")
        safe_screenshot(page_d, p_cockpit)
        cam_shots.append(p_cockpit)
        cam_labels.append("1P Cockpit Mirrors")

        # 5. Audio signal, Radio & Pause-Gate + Pause 0.0% pixel-diff freeze
        audio_active = get_audio_debug(page_d)
        qa_audio = get_qa_debug(page_d)
        # Toggle radio on (KeyM) while in car, then pause (speed 0)
        page_d.keyboard.press("KeyM")
        wait_raf(page_d, 2)
        set_speed(page_d, 0)
        time.sleep(0.35)
        wait_raf(page_d, 3)
        audio_paused = get_audio_debug(page_d)
        qa_audio_paused = get_qa_debug(page_d)
        perf_paused = get_perf_debug(page_d)
        p_freeze_a = frames_dir / "pause_freeze_a.png"
        p_freeze_b = frames_dir / "pause_freeze_b.png"
        _log("P4 capturing paused freeze frames")
        safe_screenshot(page_d, p_freeze_a)
        time.sleep(0.35)
        safe_screenshot(page_d, p_freeze_b)
        pause_freeze_diff = compute_image_diff_ratio(p_freeze_a, p_freeze_b)

        # Exit car and inspect active-frame perf breakdown & desktop touch audit
        set_speed(page_d, 1)
        toggle_car(page_d)
        wait_raf(page_d, 4)
        perf_breakdown = get_perf_debug(page_d, breakdown=True)
        desktop_touch_audit = audit_touch_targets(page_d, min_px=44.0)

        build_contact_sheet(cam_shots, cam_labels, sheets_dir / "cameras_and_cutaway.png", cols=3)
        desk_logs = logs_d.summary()
    finally:
        if owns_d and ctx_d is not None:
            session.close_context(ctx_d)

    # --- Mobile 390x844 @2x Touch Ergonomics Audit ---
    if mob_pair is not None and mob_pair[0] == "SKIP_MOBILE":
        mob_audit_iso = {}
        mob_audit_3p = {}
        mob_hud_3p = {}
        mob_audit_car = {}
        mob_hud_car = {}
        mob_logs = {"console_error_count": 0, "console_warning_count": 0, "pageerror_count": 0, "http_error_count": 0}
    else:
        owns_m = mob_pair is None
        if owns_m:
            ctx_m, page_m, logs_m = session.new_mobile_context(init_local_storage=_LIVE_QA_STORAGE)
        else:
            ctx_m = None
            page_m, logs_m = mob_pair
        mob_shots: list[Path] = []
        mob_labels: list[str] = []
        try:
            if owns_m:
                goto_menu(page_m, base_url)
                start_new_life(page_m, seed=seed)
            set_camera_mode(page_m, "isometric")
            wait_raf(page_m, 3)
            mob_audit_iso = audit_touch_targets(page_m, min_px=44.0)
            p_m_iso = frames_dir / "mob_iso.png"
            _log("P4 Mobile: capturing Iso HUD")
            safe_screenshot(page_m, p_m_iso)
            mob_shots.append(p_m_iso)
            mob_labels.append("Mobile Iso HUD")

            set_camera_mode(page_m, "third_person")
            wait_raf(page_m, 3)
            mob_hud_3p = read_hud_state(page_m)
            mob_audit_3p = audit_touch_targets(page_m, min_px=44.0)
            p_m_3p = frames_dir / "mob_3p.png"
            _log("P4 Mobile: capturing 3P Joystick")
            safe_screenshot(page_m, p_m_3p)
            mob_shots.append(p_m_3p)
            mob_labels.append("Mobile 3P Joystick")

            dev_teleport(page_m, "car")
            toggle_car(page_m)
            wait_raf(page_m, 3)
            mob_hud_car = read_hud_state(page_m)
            mob_audit_car = audit_touch_targets(page_m, min_px=44.0)
            p_m_car = frames_dir / "mob_car.png"
            _log("P4 Mobile: capturing Driving Pedals")
            safe_screenshot(page_m, p_m_car)
            mob_shots.append(p_m_car)
            mob_labels.append("Mobile Driving Pedals")
            toggle_car(page_m)

            build_contact_sheet(mob_shots, mob_labels, sheets_dir / "mobile_ergonomics.png", cols=3, thumb_size=(220, 476))
            mob_logs = logs_m.summary()
        finally:
            if owns_m and ctx_m is not None:
                session.close_context(ctx_m)

    # Evaluate KS-E, KS-F, KS-G, KS-H strictly (zero null/None coercion!)
    if not caps.get("has_qa_debug"):
        ks_e = {"status": "NOT_YET_IMPLEMENTED", "reason": "qaDebug.camera.wallClipDetected absent on this epoch."}
        ks_f = {"status": "NOT_YET_IMPLEMENTED", "reason": "qaDebug.camera.fpHandsVisible absent on this epoch."}
        ks_g = {"status": "NOT_YET_IMPLEMENTED", "reason": "qaDebug.camera.cutawayFloatingExteriorMeshes absent on this epoch."}
    else:
        raw_wall_clip = strict_bool((qa_3p_int or {}).get("camera"), "wallClipDetected")
        if raw_wall_clip is None:
            ks_e = {"status": "NOT_YET_IMPLEMENTED", "reason": "qaDebug.camera.wallClipDetected missing or non-boolean."}
        elif raw_wall_clip is True:
            ks_e = {"status": "ACTIVE", "reason": "3P interior camera wallClipDetected === true."}
        else:
            ks_e = {"status": "PASS", "reason": "3P interior framing has wallClipDetected === false."}

        raw_fp_hands = strict_bool((qa_1p or {}).get("camera"), "fpHandsVisible")
        if raw_fp_hands is None:
            ks_f = {"status": "NOT_YET_IMPLEMENTED", "reason": "qaDebug.camera.fpHandsVisible missing or non-boolean."}
        elif raw_fp_hands is True:
            ks_f = {"status": "ACTIVE", "reason": "1P empty-handed shows fpHandsVisible === true (zombie hands)."}
        elif not hud_1p.get("fp_reticle_visible"):
            ks_f = {"status": "ACTIVE", "reason": "1P on-foot missing .fp-reticle."}
        else:
            ks_f = {"status": "PASS", "reason": "1P empty-handed fpHandsVisible === false and .fp-reticle visible."}

        raw_fl_home = strict_int((qa_iso_int or {}).get("camera"), "cutawayFloatingExteriorMeshes")
        raw_fl_comm = strict_int((qa_iso_comm or {}).get("camera"), "cutawayFloatingExteriorMeshes") if qa_iso_comm is not None else None
        if raw_fl_home is None or (caps.get("has_dev_actions") and raw_fl_comm is None):
            ks_g = {
                "status": "NOT_YET_IMPLEMENTED",
                "reason": f"qaDebug.camera.cutawayFloatingExteriorMeshes missing (home={raw_fl_home}, commercial={raw_fl_comm}).",
            }
        elif raw_fl_home > 0 or (raw_fl_comm is not None and raw_fl_comm > 0):
            ks_g = {
                "status": "ACTIVE",
                "reason": f"Iso cutaway floating exterior meshes: home={raw_fl_home}, commercial(market)={raw_fl_comm}.",
            }
        else:
            ks_g = {
                "status": "PASS",
                "reason": f"Iso cutaway cutawayFloatingExteriorMeshes === 0 (home=0, commercial={raw_fl_comm}).",
            }

    ci_result = None
    if check_ci:
        ci_result = run_all_ci_gates(_REPO_ROOT)
        ks_h = (
            {"status": "PASS", "reason": "All 4 CI gates (typecheck/lint/test/build) passed."}
            if ci_result["all_passed"]
            else {"status": "ACTIVE", "reason": "One or more CI gates failed."}
        )
    else:
        ks_h = {
            "status": "NOT_RUN",
            "reason": "CI gates not executed (--check-ci omitted); re-run with --check-ci to certify KS-H.",
        }

    audio_sig = ((qa_audio or {}).get("audioSignal") or {}) if isinstance(qa_audio, dict) else {}
    audio_sig_paused = ((qa_audio_paused or {}).get("audioSignal") or {}) if isinstance(qa_audio_paused, dict) else {}

    return {
        "capabilities": caps,
        "cameras": {
            "inv_arch_06_vehicle_iso_lock_ok": inv_arch_06_ok,
            "in_car_modes_seen": in_car_modes_seen,
            "chase_cam_yaw_delta_rad": round(chase_yaw_delta, 4) if chase_yaw_delta is not None else None,
            "chase_cam_drag_pixel_diff": chase_drag_diff,
            "fp_reticle_visible": hud_1p.get("fp_reticle_visible"),
            "cockpit_label": hud_cockpit.get("camera_text"),
            "qa_iso_interior": (qa_iso_int or {}).get("camera"),
            "qa_iso_commercial": (qa_iso_comm or {}).get("camera") if qa_iso_comm else None,
            "qa_3p_interior": (qa_3p_int or {}).get("camera"),
            "qa_1p_onfoot": (qa_1p or {}).get("camera"),
            "contact_sheet": str(sheets_dir / "cameras_and_cutaway.png"),
        },
        "mobile": {
            "iso_touch_audit": mob_audit_iso,
            "tp_touch_audit": mob_audit_3p,
            "tp_joystick_visible": mob_hud_3p.get("joystick_visible"),
            "car_touch_audit": mob_audit_car,
            "car_controls_visible": mob_hud_car.get("driving_mobile_visible"),
            "contact_sheet": str(sheets_dir / "mobile_ergonomics.png"),
        },
        "desktop_touch_audit": desktop_touch_audit,
        "audio": {
            "menu_context_state": (menu_audio or {}).get("contextState"),
            "active_initialized": (audio_active or {}).get("initialized"),
            "active_context_state": (audio_active or {}).get("contextState"),
            "active_acoustic_space": (audio_active or {}).get("acousticSpace"),
            "paused_gate_gain_target": (audio_paused or {}).get("pauseGateGainTarget"),
            "paused_radio_gain_target": ((audio_paused or {}).get("radio") or {}).get("gainTarget"),
            "analyser_signal": audio_sig if audio_sig else None,
            "paused_analyser_signal": audio_sig_paused if audio_sig_paused else None,
        },
        "perf": {
            "menu_target_fps": (menu_perf or {}).get("targetFps"),
            "paused_target_fps": (perf_paused or {}).get("targetFps"),
            "paused_calls": (perf_paused or {}).get("calls"),
            "pause_freeze_diff": pause_freeze_diff,
            "active_calls": (perf_breakdown or {}).get("calls"),
            "active_main_calls": (perf_breakdown or {}).get("mainCalls"),
            "active_triangles": (perf_breakdown or {}).get("triangles"),
            "active_main_tris": (perf_breakdown or {}).get("mainTris"),
            "breakdown_categories": len((perf_breakdown or {}).get("breakdown") or []),
            "geometries": (perf_breakdown or {}).get("geometries"),
            "textures": (perf_breakdown or {}).get("textures"),
            "program_count": (perf_breakdown or {}).get("programCount"),
        },
        "desktop_logs": desk_logs,
        "mobile_logs": mob_logs,
        "ci": ci_result,
        "ks_e": ks_e,
        "ks_f": ks_f,
        "ks_g": ks_g,
        "ks_h": ks_h,
    }


def _render_live_qa_summary_md(report: dict[str, Any]) -> str:
    lines = [
        f"# Adversarial Live QA Summary — Epoch `{report['epoch']}`",
        "",
        f"- **Timestamp (UTC):** `{report['timestamp_utc']}`",
        f"- **Base URL:** `{report['base_url']}`",
        f"- **Sim Seconds:** `{report['sim_seconds']}`",
        f"- **Protocols Completed:** `{sorted(report.get('protocols_completed') or [])}`",
        f"- **Overall Verdict:** `{report['overall_status']}`",
        "",
        "## Kill-Switch Verdict Matrix (`KS-A`–`KS-H`)",
        "",
        "| Kill-Switch | Status | Evidence / Reason |",
        "|---|---|---|",
    ]
    for ks_id, info in report["kill_switches"].items():
        lines.append(f"| `{ks_id}` | **{info['status']}** | {info['reason']} |")

    protos = report["protocols"]
    p1 = protos.get("p1_multiframe_animation")
    p2 = protos.get("p2_continuous_traffic_pedestrians")
    p3 = protos.get("p3_four_hour_interiors")
    p4 = protos.get("p4_cameras_mobile_audio_perf")
    lines.extend(["", "## Dynamic Protocol Highlights", ""])
    if p1:
        lines.append(
            f"- **P1 Multi-Frame Animation:** Desk Iso diff max `{p1['desktop_iso']['max_changed_pixel_ratio']}`, "
            f"Desk 3P diff max `{p1['desktop_3p']['max_changed_pixel_ratio']}`, "
            f"Mobile Iso diff max `{p1['mobile_iso']['max_changed_pixel_ratio']}`"
        )
    if p2:
        lines.append(
            f"- **P2 Continuous Traffic/Pedestrians:** `{p2['samples_recorded']}` samples in `{p2['elapsed_wall_s']}s` "
            f"(QA telemetry samples: `{p2['qa_samples_count']}`, "
            f"vehicle obs: `{p2['traffic']['total_vehicle_obs']}`, ped obs: `{p2['pedestrians']['total_obs']}`)"
        )
    if p3:
        lines.append(f"- **P3 4-Hour Interiors (`08:30`, `12:30`, `16:00`, `22:30`):** Contact sheet `{p3['contact_sheet']}`")
    if p4:
        lines.append(
            f"- **P4 Cameras/Mobile/Audio/Perf:** `INV-ARCH-06` lock=`{p4['cameras']['inv_arch_06_vehicle_iso_lock_ok']}`, "
            f"1P reticle=`{p4['cameras']['fp_reticle_visible']}`, "
            f"Audio ctx=`{p4['audio']['active_context_state']}`, "
            f"Pause freeze diff=`{p4['perf']['pause_freeze_diff']['changed_pixel_ratio']}`, "
            f"Console errors (D/M)=`{p4['desktop_logs']['console_error_count']}/{p4['mobile_logs']['console_error_count']}`"
        )

    lines.extend(["", "## Contact Sheets & Artifacts", ""])
    if p1:
        lines.append(f"- `{p1['desktop_iso']['contact_sheet']}`")
        lines.append(f"- `{p1['desktop_3p']['contact_sheet']}`")
        lines.append(f"- `{p1['mobile_iso']['contact_sheet']}`")
    if p3:
        lines.append(f"- `{p3['contact_sheet']}`")
    if p4:
        lines.append(f"- `{p4['cameras']['contact_sheet']}`")
        lines.append(f"- `{p4['mobile']['contact_sheet']}`")
    if p2 and p2.get("video_contact_sheet"):
        lines.append(f"- `{p2['video_contact_sheet']}`")
    lines.append("")
    return "\n".join(lines)


def _parse_protocols(raw: str) -> set[int]:
    out: set[int] = set()
    for part in raw.split(","):
        p = part.strip()
        if p in {"1", "2", "3", "4"}:
            out.add(int(p))
        else:
            raise ValueError(f"Invalid protocol {p!r}; expected comma-separated subset of 1,2,3,4")
    return out


def run_adversarial_live_qa(
    *,
    epoch: str = "live_qa",
    out_dir: Path | None = None,
    base_url: str | None = None,
    sim_seconds: float = 60.0,
    frame_count: int = 5,
    protocols: set[int] | None = None,
    record_video: bool = False,
    check_ci: bool = False,
) -> dict[str, Any]:
    resolved_out = Path(out_dir) if out_dir else (DEFAULT_OUT_ROOT / epoch)
    resolved_out.mkdir(parents=True, exist_ok=True)
    selected_protos = protocols if protocols is not None else {1, 2, 3, 4}

    # Load any existing partial report in out_dir so split protocol runs merge seamlessly
    report_path = resolved_out / "live_qa_report.json"
    existing_protos: dict[str, Any] = {}
    prev_meta: dict[str, Any] = {}
    if report_path.exists():
        try:
            prev = json.loads(report_path.read_text(encoding="utf-8"))
            if isinstance(prev, dict) and prev.get("epoch") == epoch and isinstance(prev.get("protocols"), dict):
                existing_protos = dict(prev["protocols"])
                prev_meta = prev
        except Exception:
            pass

    p1 = existing_protos.get("p1_multiframe_animation")
    p2 = existing_protos.get("p2_continuous_traffic_pedestrians")
    p3 = existing_protos.get("p3_four_hour_interiors")
    p4 = existing_protos.get("p4_cameras_mobile_audio_perf")

    need_desktop = bool(selected_protos & {1, 2, 3, 4})
    need_mobile = bool(selected_protos & {1, 4})

    server: EphemeralViteServer | None = None
    try:
        if not base_url:
            _log("Starting ephemeral Vite dev server...")
            server = EphemeralViteServer(log_path=resolved_out / "vite_live_qa.log")
            base_url = server.start()
            _log(f"Vite ready at {base_url}")

        with PlaywrightSession(headless=True) as session:
            frames_anim = resolved_out / "frames_anim"
            sheets_dir = resolved_out / "contact_sheets"
            sheets_dir.mkdir(parents=True, exist_ok=True)

            p1_caps = p1_desk_iso = p1_desk_3p = p1_desk_logs = None

            # Phase A: Desktop protocols on 1 warm context, closed BEFORE Mobile opens
            if need_desktop and (selected_protos != {2} or not record_video):
                _log(f"Phase A: Booting Desktop 1280x720 context for protocols {sorted(selected_protos)}...")
                ctx_d, page_d, logs_d = session.new_desktop_context(init_local_storage=_LIVE_QA_STORAGE)
                try:
                    goto_menu(page_d, base_url)
                    pre_menu_audio = get_audio_debug(page_d)
                    pre_menu_perf = get_perf_debug(page_d)
                    start_new_life(page_d, seed="qa-live-desk")

                    if 1 in selected_protos:
                        p1_caps, p1_desk_iso, p1_desk_3p, p1_desk_logs = _run_p1_desktop(
                            page_d, logs_d, frames_anim, sheets_dir, frame_count=frame_count
                        )

                    if 2 in selected_protos and not record_video:
                        _log(f"P2: Continuous traffic & pedestrian telemetry ({sim_seconds}s)...")
                        p2 = run_protocol_2_continuous_traffic_pedestrians(
                            session,
                            base_url,
                            resolved_out,
                            sim_seconds=sim_seconds,
                            record_video=False,
                            desk_pair=(page_d, logs_d),
                        )

                    if 3 in selected_protos:
                        _log("P3: 4-hour interior occupancy audit...")
                        p3 = run_protocol_3_four_hour_interiors(
                            session, base_url, resolved_out, desk_pair=(page_d, logs_d)
                        )

                    if 4 in selected_protos:
                        _log("P4: Desktop cameras, cutaway, driving, audio, pause-freeze & perf...")
                        p4 = run_protocol_4_cameras_controls_mobile_audio_perf(
                            session,
                            base_url,
                            resolved_out,
                            check_ci=check_ci,
                            desk_pair=(page_d, logs_d),
                            mob_pair=("SKIP_MOBILE", None),
                            pre_menu_audio=pre_menu_audio,
                            pre_menu_perf=pre_menu_perf,
                        )
                finally:
                    session.close_context(ctx_d)

            if 2 in selected_protos and record_video:
                _log(f"P2 (video): Recording continuous simulation ({sim_seconds}s)...")
                p2 = run_protocol_2_continuous_traffic_pedestrians(
                    session,
                    base_url,
                    resolved_out,
                    sim_seconds=sim_seconds,
                    record_video=True,
                    desk_pair=None,
                )

            # Phase B: Mobile protocols on 1 warm Mobile context with 100% SwiftShader CPU
            if need_mobile:
                _log("Phase B: Booting Mobile 390x844 @2x context...")
                ctx_m, page_m, logs_m = session.new_mobile_context(init_local_storage=_LIVE_QA_STORAGE)
                try:
                    goto_menu(page_m, base_url)
                    start_new_life(page_m, seed="qa-live-mob")

                    if 1 in selected_protos:
                        p1_mob_iso, p1_mob_logs = _run_p1_mobile(
                            page_m, logs_m, frames_anim, sheets_dir, frame_count=frame_count
                        )
                        assert p1_caps is not None and p1_desk_iso is not None and p1_desk_3p is not None
                        p1 = {
                            "capabilities": p1_caps,
                            "desktop_iso": p1_desk_iso,
                            "desktop_3p": p1_desk_3p,
                            "mobile_iso": p1_mob_iso,
                            "desktop_logs": p1_desk_logs,
                            "mobile_logs": p1_mob_logs,
                            "ks_a": _eval_ks_a(p1_caps, p1_desk_iso, p1_desk_3p, p1_mob_iso),
                        }

                    if 4 in selected_protos and p4 is not None:
                        frames_cam = resolved_out / "frames_cameras"
                        frames_cam.mkdir(parents=True, exist_ok=True)
                        mob_shots: list[Path] = []
                        mob_labels: list[str] = []
                        set_camera_mode(page_m, "isometric")
                        wait_raf(page_m, 3)
                        mob_audit_iso = audit_touch_targets(page_m, min_px=44.0)
                        p_m_iso = frames_cam / "mob_iso.png"
                        _log("P4 Mobile: capturing Iso HUD")
                        safe_screenshot(page_m, p_m_iso)
                        mob_shots.append(p_m_iso)
                        mob_labels.append("Mobile Iso HUD")

                        set_camera_mode(page_m, "third_person")
                        wait_raf(page_m, 3)
                        mob_hud_3p = read_hud_state(page_m)
                        mob_audit_3p = audit_touch_targets(page_m, min_px=44.0)
                        p_m_3p = frames_cam / "mob_3p.png"
                        _log("P4 Mobile: capturing 3P Joystick")
                        safe_screenshot(page_m, p_m_3p)
                        mob_shots.append(p_m_3p)
                        mob_labels.append("Mobile 3P Joystick")

                        dev_teleport(page_m, "car")
                        toggle_car(page_m)
                        wait_raf(page_m, 3)
                        mob_hud_car = read_hud_state(page_m)
                        mob_audit_car = audit_touch_targets(page_m, min_px=44.0)
                        p_m_car = frames_cam / "mob_car.png"
                        _log("P4 Mobile: capturing Driving Pedals")
                        safe_screenshot(page_m, p_m_car)
                        mob_shots.append(p_m_car)
                        mob_labels.append("Mobile Driving Pedals")
                        toggle_car(page_m)

                        build_contact_sheet(mob_shots, mob_labels, sheets_dir / "mobile_ergonomics.png", cols=3, thumb_size=(220, 476))
                        p4["mobile"] = {
                            "iso_touch_audit": mob_audit_iso,
                            "tp_touch_audit": mob_audit_3p,
                            "tp_joystick_visible": mob_hud_3p.get("joystick_visible"),
                            "car_touch_audit": mob_audit_car,
                            "car_controls_visible": mob_hud_car.get("driving_mobile_visible"),
                            "contact_sheet": str(sheets_dir / "mobile_ergonomics.png"),
                        }
                        p4["mobile_logs"] = logs_m.summary()
                finally:
                    session.close_context(ctx_m)
    finally:
        if server is not None:
            server.stop()

    not_run = {"status": "NOT_RUN", "reason": "Protocol not executed yet in this run."}
    kill_switches = {
        "KS-A": p1["ks_a"] if p1 else not_run,
        "KS-B": p2["ks_b"] if p2 else not_run,
        "KS-C": p2["ks_c"] if p2 else not_run,
        "KS-D": p3["ks_d"] if p3 else not_run,
        "KS-E": p4["ks_e"] if p4 else not_run,
        "KS-F": p4["ks_f"] if p4 else not_run,
        "KS-G": p4["ks_g"] if p4 else not_run,
        "KS-H": p4["ks_h"] if p4 else not_run,
    }

    log_buckets = []
    if p1:
        log_buckets.extend([p1["desktop_logs"], p1["mobile_logs"]])
    if p2:
        log_buckets.append(p2["logs"])
    if p3:
        log_buckets.append(p3["logs"])
    if p4:
        log_buckets.extend([p4["desktop_logs"], p4["mobile_logs"]])

    total_console_errors = sum(int(b.get("console_error_count") or 0) for b in log_buckets)
    total_console_warnings = sum(int(b.get("console_warning_count") or 0) for b in log_buckets)
    total_pageerrors = sum(int(b.get("pageerror_count") or 0) for b in log_buckets)
    total_http_errors = sum(int(b.get("http_error_count") or 0) for b in log_buckets)

    # Gate on all P4 non-KS checks as well
    p4_failures: list[str] = []
    if isinstance(p4, dict):
        cams = p4.get("cameras") or {}
        if not cams.get("inv_arch_06_vehicle_iso_lock_ok"):
            p4_failures.append("INV-ARCH-06 vehicle Iso lock failed")
        p_diff = ((p4.get("perf") or {}).get("pause_freeze_diff") or {}).get("changed_pixel_ratio")
        if isinstance(p_diff, (int, float)) and float(p_diff) > 0.0:
            p4_failures.append(f"Pause freeze pixel diff > 0.0% ({p_diff})")
        d_touch = p4.get("desktop_touch_audit") or {}
        if isinstance(d_touch, dict) and d_touch and not d_touch.get("passed"):
            p4_failures.append("Desktop >=44px touch/overlap audit failed")
        mob = p4.get("mobile") or {}
        for m_key in ("iso_touch_audit", "tp_touch_audit", "car_touch_audit"):
            aud = mob.get(m_key)
            if isinstance(aud, dict) and aud and not aud.get("passed"):
                p4_failures.append(f"Mobile {m_key} failed")
        p4_caps = p4.get("capabilities") or {}
        if p4_caps.get("has_qa_debug"):
            dyaw = cams.get("chase_cam_yaw_delta_rad")
            if dyaw is None or float(dyaw) < 0.05:
                p4_failures.append(f"Chase Cam 360° orbit failed (dyaw={dyaw})")
        if p4_caps.get("has_analyser_signal"):
            audio_sec = p4.get("audio") or {}
            sig = audio_sec.get("analyser_signal") or {}
            rms = strict_num(sig, "masterRms")
            peak = strict_num(sig, "masterPeak")
            if rms is None or peak is None or (rms <= 0.0 and peak <= 0.0):
                p4_failures.append(f"Active audio AnalyserNode RMS/peak <= 0 (rms={rms}, peak={peak})")
            if audio_sec.get("paused_gate_gain_target") != 0:
                p4_failures.append(f"Audio pauseGateGainTarget != 0 when paused ({audio_sec.get('paused_gate_gain_target')})")

    any_active = any(v["status"] == "ACTIVE" for v in kill_switches.values())
    any_nyi = any(v["status"] in ("NOT_YET_IMPLEMENTED", "NOT_RUN") for v in kill_switches.values())
    if (
        any_active
        or total_console_errors > 0
        or total_console_warnings > 0
        or total_pageerrors > 0
        or total_http_errors > 0
        or bool(p4_failures)
    ):
        overall_status = "FAIL"
    elif any_nyi:
        overall_status = "NOT_YET_IMPLEMENTED"
    else:
        overall_status = "PASS"

    # Preserve accurate metadata across split-protocol runs
    merged_sim_seconds = sim_seconds if 2 in selected_protos else prev_meta.get("sim_seconds", sim_seconds)
    merged_frame_count = frame_count if 1 in selected_protos else prev_meta.get("frame_count", frame_count)
    merged_record_video = record_video if 2 in selected_protos else bool(prev_meta.get("record_video", record_video))
    merged_check_ci = check_ci if 4 in selected_protos else bool(prev_meta.get("check_ci", check_ci))

    completed = [i for i, val in ((1, p1), (2, p2), (3, p3), (4, p4)) if val is not None]
    report: dict[str, Any] = {
        "epoch": epoch,
        "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "base_url": base_url,
        "out_dir": str(resolved_out),
        "sim_seconds": merged_sim_seconds,
        "frame_count": merged_frame_count,
        "protocols_completed": completed,
        "record_video": merged_record_video,
        "check_ci": merged_check_ci,
        "overall_status": overall_status,
        "total_console_errors": total_console_errors,
        "total_console_warnings": total_console_warnings,
        "total_pageerrors": total_pageerrors,
        "total_http_errors": total_http_errors,
        "p4_failures": p4_failures,
        "kill_switches": kill_switches,
        "protocols": {
            "p1_multiframe_animation": p1,
            "p2_continuous_traffic_pedestrians": p2,
            "p3_four_hour_interiors": p3,
            "p4_cameras_mobile_audio_perf": p4,
        },
    }

    write_json_report(report_path, report)
    (resolved_out / "live_qa_summary.md").write_text(_render_live_qa_summary_md(report), encoding="utf-8")
    _log(f"Done! Protocols {completed} written to {report_path}")
    return report


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Precious Adversarial Live QA Runner (ORIGINAL_REQUEST.md §5)")
    parser.add_argument("--epoch", default="live_qa", help="Epoch identifier label for report metadata & default output folder")
    parser.add_argument("--out-dir", type=Path, default=None, help="Output directory (MUST be outside git)")
    parser.add_argument("--base-url", default=None, help="Existing Vite URL (if omitted, starts ephemeral server)")
    parser.add_argument("--sim-seconds", type=float, default=60.0, help="Continuous simulation telemetry duration (default 60s)")
    parser.add_argument("--frames", type=int, default=5, help="Frames per multi-frame animation contact sheet (5-8 full spec; >=2 smoke, default 5)")
    parser.add_argument("--protocols", default="1,2,3,4", help="Comma-separated protocol subset to run (default: 1,2,3,4; split runs merge into live_qa_report.json)")
    parser.add_argument("--record-video", action="store_true", help="Record .webm video during continuous simulation")
    parser.add_argument("--check-ci", action="store_true", help="Also execute pnpm typecheck/lint/test/build (KS-H)")
    parser.add_argument(
        "--allow-baseline-gaps",
        action="store_true",
        help="Exit 0 when no harness ERROR occurred even if KS-A..H are ACTIVE or NOT_YET_IMPLEMENTED",
    )
    args = parser.parse_args(argv)
    try:
        args.parsed_protocols = _parse_protocols(args.protocols)
    except ValueError as exc:
        parser.error(str(exc))
    if args.frames < 2:
        parser.error(f"--frames must be >= 2 (got {args.frames})")
    if args.sim_seconds <= 0:
        parser.error(f"--sim-seconds must be > 0 (got {args.sim_seconds})")
    return args


def main(argv: list[str] | None = None) -> int:
    install_signal_cleanup_handlers()
    args = parse_args(argv)
    report = run_adversarial_live_qa(
        epoch=args.epoch,
        out_dir=args.out_dir,
        base_url=args.base_url,
        sim_seconds=args.sim_seconds,
        frame_count=args.frames,
        protocols=args.parsed_protocols,
        record_video=args.record_video,
        check_ci=args.check_ci,
    )
    print(
        json.dumps(
            {
                "epoch": report["epoch"],
                "protocols_completed": report["protocols_completed"],
                "overall_status": report["overall_status"],
                "out_dir": report["out_dir"],
                "kill_switches": {k: v["status"] for k, v in report["kill_switches"].items()},
                "total_console_errors": report["total_console_errors"],
                "total_console_warnings": report["total_console_warnings"],
                "total_pageerrors": report["total_pageerrors"],
                "total_http_errors": report["total_http_errors"],
                "p4_failures": report["p4_failures"],
            },
            indent=2,
        )
    )
    if report["overall_status"] == "PASS":
        return 0
    if args.allow_baseline_gaps:
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
