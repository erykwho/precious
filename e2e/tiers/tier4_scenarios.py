"""Tier 4 — Realistic Multi-Feature End-to-End Scenarios (10 scenarios S01-S10).

Executes full Desktop (1280x720) & Mobile (390x844 @2x) user journeys plus the 4 mandatory
dynamic Adversarial Live QA workloads from ORIGINAL_REQUEST.md §5 with strict single-WebGL-tab
discipline under CPU SwiftShader.
"""
from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import time
from pathlib import Path
from typing import Any

from e2e.adversarial_live_qa import (
    _eval_ks_a,
    _run_p1_desktop,
    _run_p1_mobile,
    run_protocol_2_continuous_traffic_pedestrians,
    run_protocol_3_four_hour_interiors,
    run_protocol_4_cameras_controls_mobile_audio_perf,
)
from e2e.harness import (
    audit_touch_targets,
    build_contact_sheet,
    close_modal_escape,
    compute_image_diff_ratio,
    continue_life,
    dev_teleport,
    enable_dev_mode,
    get_audio_debug,
    get_memorial,
    goto_menu,
    probe_capabilities,
    read_hud_state,
    safe_screenshot,
    set_camera_mode,
    start_new_life,
    toggle_car,
    wait_raf,
)
from e2e.tiers import CaseSpec, RunContext

TIER4_CASES: list[CaseSpec] = []


def _reg(case_id: str, feature: str, title: str, ks: list[str], *, group: str = "desktop"):
    def deco(fn):
        TIER4_CASES.append(CaseSpec(id=case_id, tier=4, feature=feature, title=title, kill_switches=ks, fn=fn, group=group))
        return fn

    return deco


def _cached_p4_desktop(ctx: RunContext) -> dict[str, Any]:
    if "p4_desktop_report" not in ctx.cache:
        ctx.cache["p4_desktop_report"] = run_protocol_4_cameras_controls_mobile_audio_perf(
            ctx.session,
            ctx.base_url,
            ctx.out_dir / "tier4_live_qa",
            check_ci=ctx.check_ci,
            seed="t4-p4-seed",
            desk_pair=ctx.desktop_page(),
            mob_pair=("SKIP_MOBILE", None),
            pre_menu_audio=ctx.cache.get("desktop_menu_audio"),
            pre_menu_perf=ctx.cache.get("desktop_menu_perf"),
        )
    return ctx.cache["p4_desktop_report"]


@_reg("T4-S01", "F5", "S01: New Life Creation, Seed Determinism, Character Walk & Vital Mood Portrait Lifecycle", ["KS-A"], group="isolated")
def _t4_s01(ctx: RunContext):
    with ctx.isolated_desktop(init_local_storage={"precious:devMode": "true"}) as (p, logs):
        goto_menu(p, ctx.base_url)
        start_new_life(p, seed="scenario-s01-life", dismiss_onboarding_card=True, via_ui=True)
        hud0 = read_hud_state(p)
        if hud0.get("day") != "D1" or hud0.get("time") != "08:00":
            return "FAIL", f"Expected Day 1 08:00 start, got {hud0.get('day')} {hud0.get('time')}.", hud0, []
        d = ctx.out_dir / "t4_s01"
        d.mkdir(parents=True, exist_ok=True)
        fa, fb = d / "s01_walk_a.png", d / "s01_walk_b.png"
        safe_screenshot(p, fa)
        p.keyboard.down("KeyD")
        time.sleep(0.5)
        wait_raf(p, 2)
        p.keyboard.up("KeyD")
        safe_screenshot(p, fb)
        diff = compute_image_diff_ratio(fa, fb)
        enable_dev_mode(p, keep_settings_open=True)
        sl = p.locator('input[type="range"][aria-label="Ajustar Fome"]')
        sl.first.fill("25")
        sl.first.dispatch_event("input")
        sl.first.dispatch_event("change")
        close_modal_escape(p)
        wait_raf(p, 2)
        hud_low = read_hud_state(p)
        if diff["changed_pixel_ratio"] <= 0.001:
            return "FAIL", "Player walk in S01 produced no visible motion.", diff, [str(fa), str(fb)]
        if not hud_low.get("moodles"):
            return "FAIL", "Low hunger in S01 did not trigger moodle badge.", hud_low, []
        if logs.errors or logs.pageerrors:
            return "FAIL", "Console/page errors during S01.", logs.summary(), []
        return "PASS", "S01 New Life -> Walk -> Low-vital moodle lifecycle verified cleanly.", {"walk_diff": diff, "moodles": len(hud_low["moodles"])}, [str(fb)]


@_reg("T4-S02", "F11", "S02: Commute, Progressive Driving, Chase Cam 360° Orbit, Cockpit & INV-ARCH-06 Lock", ["KS-B", "KS-E"])
def _t4_s02(ctx: RunContext):
    p, logs = ctx.desktop_page()
    before_errs = len(logs.errors) + len(logs.pageerrors)
    dev_teleport(p, "car")
    set_camera_mode(p, "isometric")
    if not read_hud_state(p).get("in_car"):
        t = toggle_car(p)
        if not t.get("after"):
            return "FAIL", "Failed to board car in S02.", t, []
    try:
        p.keyboard.press("KeyB")
        p.keyboard.press("KeyL")
        p.keyboard.down("KeyW")
        p.keyboard.down("KeyD")
        time.sleep(0.5)
        wait_raf(p, 2)
        p.keyboard.up("KeyD")
        p.keyboard.up("KeyW")
        p.keyboard.press("KeyH")
        modes = []
        for _ in range(4):
            modes.append(str(read_hud_state(p).get("camera_text") or ""))
            p.keyboard.press("KeyV")
            wait_raf(p, 2)
        if any("iso" in m.lower() for m in modes):
            return "FAIL", f"INV-ARCH-06 violated during S02 commute: {modes}", {"modes": modes}, []
        set_camera_mode(p, "first_person")
        wait_raf(p, 2)
        cockpit_lbl = read_hud_state(p).get("camera_text")
        toggle_car(p)
        wait_raf(p, 2)
        if cockpit_lbl != "Cockpit" or read_hud_state(p).get("in_car"):
            return "FAIL", f"Cockpit ({cockpit_lbl}) or car exit failed.", {}, []
        if len(logs.errors) + len(logs.pageerrors) > before_errs:
            return "FAIL", "Errors during S02 driving journey.", logs.summary(), []
        return "PASS", f"S02 driving commute, INV-ARCH-06 lock ({modes}), and Cockpit verified cleanly.", {"modes": modes}, []
    finally:
        if read_hud_state(p).get("in_car"):
            toggle_car(p)


@_reg("T4-S03", "F21", "S03: Career Hub, Economy Grant, Save/Reload Persistence & Permadeath Memorial Flow", [], group="isolated")
def _t4_s03(ctx: RunContext):
    probe = ctx.reload_and_permadeath_probe()
    if not probe["continue_visible"] or (probe["reloaded_money"] or 0) < 10000:
        return "FAIL", f"Reload or money persistence failed in S03: {probe}", probe, []
    mem = probe["memorial"]
    if not probe["death_visible"] or not mem or mem[0].get("seed") != probe["seed"]:
        return "FAIL", "Permadeath DeathModal or Memorial append failed in S03.", {"mem": mem[:2]}, []
    if probe["logs"]["console_error_count"] + probe["logs"]["pageerror_count"] > 0:
        return "FAIL", "Runtime errors during S03 lifecycle.", probe["logs"], []
    return "PASS", "S03 Career Hub -> +$10k -> Reload -> Continue -> Permadeath -> Memorial passed.", {"mem_count": len(mem)}, []


@_reg("T4-S04", "F14", "S04: 4-Hour (08:30, 12:30, 16:00, 22:30) Multi-Venue & Residential City Living Audit", ["KS-D"])
def _t4_s04(ctx: RunContext):
    rep = run_protocol_3_four_hour_interiors(
        ctx.session, ctx.base_url, ctx.out_dir / "tier4_live_qa", seed="t4-s04-interiors", desk_pair=ctx.desktop_page()
    )
    ks = rep["ks_d"]
    artifacts = [rep["contact_sheet"]]
    if ks["status"] == "NOT_YET_IMPLEMENTED":
        return "NOT_YET_IMPLEMENTED", ks["reason"], {"hours_audited": list(rep["hours"].keys())}, artifacts
    if ks["status"] == "ACTIVE":
        return "FAIL", ks["reason"], rep, artifacts
    return "PASS", ks["reason"], {"hours_audited": list(rep["hours"].keys())}, artifacts


@_reg("T4-S05", "F6", "S05: Multi-Frame Skeletal Animation Contact Sheet Audit (Desktop Iso, Desktop 3P, Mobile Iso)", ["KS-A"], group="isolated")
def _t4_s05(ctx: RunContext):
    out_qa = ctx.out_dir / "tier4_live_qa"
    frames_dir = out_qa / "frames_anim"
    sheets_dir = out_qa / "contact_sheets"
    sheets_dir.mkdir(parents=True, exist_ok=True)
    n_frames = 3 if ctx.quick else 5
    desk_p, desk_l = ctx.desktop_page()
    caps, d_iso, d_3p, _ = _run_p1_desktop(desk_p, desk_l, frames_dir, sheets_dir, frame_count=n_frames)
    mob_p, mob_l = ctx.mobile_page()
    m_iso, _ = _run_p1_mobile(mob_p, mob_l, frames_dir, sheets_dir, frame_count=n_frames)
    ks = _eval_ks_a(caps, d_iso, d_3p, m_iso)
    artifacts = [d_iso["contact_sheet"], d_3p["contact_sheet"], m_iso["contact_sheet"]]
    metrics = {
        "desk_iso_max_diff": d_iso["max_changed_pixel_ratio"],
        "desk_3p_max_diff": d_3p["max_changed_pixel_ratio"],
        "mob_iso_max_diff": m_iso["max_changed_pixel_ratio"],
    }
    if ks["status"] == "NOT_YET_IMPLEMENTED":
        return "NOT_YET_IMPLEMENTED", ks["reason"], metrics, artifacts
    if ks["status"] == "ACTIVE":
        return "FAIL", ks["reason"], metrics, artifacts
    return "PASS", ks["reason"], metrics, artifacts


@_reg("T4-S06", "F10", "S06: Continuous Traffic & Pedestrian Telemetry Audit (60s / scaled via --sim-seconds)", ["KS-B", "KS-C"])
def _t4_s06(ctx: RunContext):
    sim_s = min(ctx.sim_seconds, 10.0) if ctx.quick else ctx.sim_seconds
    base_url = ctx.ensure_base_url()
    if ctx.record_video:
        # Strict single-WebGL-tab discipline: close warm tab before opening video-recording context
        ctx.close()
    desk_pair = None if ctx.record_video else ctx.desktop_page()
    rep = run_protocol_2_continuous_traffic_pedestrians(
        ctx.session,
        base_url,
        ctx.out_dir / "tier4_live_qa",
        sim_seconds=sim_s,
        record_video=ctx.record_video,
        seed="t4-s06-traffic",
        desk_pair=desk_pair,
    )
    artifacts = [a for a in (rep.get("video_path"), rep.get("video_contact_sheet")) if a]
    ks_b, ks_c = rep["ks_b"], rep["ks_c"]
    metrics = {
        "samples_recorded": rep["samples_recorded"],
        "qa_samples_count": rep["qa_samples_count"],
        "traffic": rep["traffic"],
        "pedestrians": rep["pedestrians"],
        "perf_stability": rep["perf_stability"],
    }
    if ks_b["status"] == "ACTIVE" or ks_c["status"] == "ACTIVE":
        return "FAIL", f"KS-B={ks_b['status']} ({ks_b['reason']}); KS-C={ks_c['status']} ({ks_c['reason']})", metrics, artifacts
    if ks_b["status"] == "NOT_YET_IMPLEMENTED" or ks_c["status"] == "NOT_YET_IMPLEMENTED":
        return "NOT_YET_IMPLEMENTED", f"KS-B={ks_b['reason']} | KS-C={ks_c['reason']}", metrics, artifacts
    return "PASS", "Continuous traffic & pedestrian telemetry passed KS-B & KS-C.", metrics, artifacts


@_reg("T4-S07", "F3", "S07: Telemetry Capabilities & Rubric v2 Honest Epoch Audit", [])
def _t4_s07(ctx: RunContext):
    caps = ctx.capabilities()
    qlog = ctx.repo_text("docs/QUALITY_LOG.md")
    has_v2 = "Rubrica v2" in qlog or "Rubric v2" in qlog
    if not caps["has_qa_debug"] or not has_v2:
        return (
            "NOT_YET_IMPLEMENTED",
            f"M1 Rubric v2 / telemetry gap: has_qa_debug={caps['has_qa_debug']}, rubric_v2_doc={has_v2}.",
            {"capabilities": caps, "rubric_v2_doc": has_v2},
            [],
        )
    return "PASS", "Live QA telemetry & Rubric v2 documentation both active.", {"capabilities": caps}, []


@_reg("T4-S08", "F16", "S08: Full Camera, Iso Cutaway, 3P Interior, 1P Reticle/Hands, Cockpit & Asset Integrity Audit", ["KS-E", "KS-F", "KS-G"])
def _t4_s08(ctx: RunContext):
    rep = _cached_p4_desktop(ctx)
    artifacts = [rep["cameras"]["contact_sheet"]]
    ks_e, ks_f, ks_g = rep["ks_e"], rep["ks_f"], rep["ks_g"]
    if not rep["cameras"]["inv_arch_06_vehicle_iso_lock_ok"]:
        return "FAIL", "INV-ARCH-06 vehicle Iso lock failed in S08.", rep["cameras"], artifacts
    if any(k["status"] == "ACTIVE" for k in (ks_e, ks_f, ks_g)):
        return "FAIL", f"Camera Kill-Switch active: E={ks_e['status']}, F={ks_f['status']}, G={ks_g['status']}.", rep["cameras"], artifacts
    if any(k["status"] == "NOT_YET_IMPLEMENTED" for k in (ks_e, ks_f, ks_g)):
        return (
            "NOT_YET_IMPLEMENTED",
            f"INV-ARCH-06 & 1P reticle passed, but M4 camera telemetry absent (E={ks_e['status']}, F={ks_f['status']}, G={ks_g['status']}).",
            rep["cameras"],
            artifacts,
        )
    return "PASS", "All camera modes, cutaway, 3P interior, 1P reticle/hands, and Cockpit passed.", rep["cameras"], artifacts


@_reg("T4-S09", "F23", "S09: Mobile-First (390x844 @2x) Ergonomics, Touch Joystick/Driving & Spatial Audio Audit", [], group="mobile")
def _t4_s09(ctx: RunContext):
    page_m, _ = ctx.mobile_page()
    frames_dir = ctx.out_dir / "tier4_live_qa" / "frames_mobile"
    sheets_dir = ctx.out_dir / "tier4_live_qa" / "contact_sheets"
    shots: list[Path] = []
    labels: list[str] = []

    set_camera_mode(page_m, "isometric")
    wait_raf(page_m, 2)
    a_iso = audit_touch_targets(page_m, min_px=44.0)
    p1 = safe_screenshot(page_m, frames_dir / "s09_iso.png")
    shots.append(p1)
    labels.append("Mobile Iso")

    set_camera_mode(page_m, "third_person")
    wait_raf(page_m, 2)
    hud_3p = read_hud_state(page_m)
    a_3p = audit_touch_targets(page_m, min_px=44.0)
    p2 = safe_screenshot(page_m, frames_dir / "s09_3p.png")
    shots.append(p2)
    labels.append("Mobile 3P Joystick")

    dev_teleport(page_m, "car")
    toggle_car(page_m)
    wait_raf(page_m, 2)
    hud_car = read_hud_state(page_m)
    a_car = audit_touch_targets(page_m, min_px=44.0)
    p3 = safe_screenshot(page_m, frames_dir / "s09_car.png")
    shots.append(p3)
    labels.append("Mobile Driving")
    toggle_car(page_m)

    aud = get_audio_debug(page_m) or {}
    sheet = build_contact_sheet(shots, labels, sheets_dir / "s09_mobile_ergonomics.png", cols=3, thumb_size=(220, 476))
    artifacts = [str(sheet)]

    if not (a_iso["passed"] and a_3p["passed"] and a_car["passed"]):
        return "FAIL", "Mobile 390x844 touch target / overlap / overflow audit failed.", {"iso": a_iso, "tp": a_3p, "car": a_car}, artifacts
    if not hud_3p.get("joystick_visible") or not hud_car.get("driving_mobile_visible"):
        return "FAIL", "Mobile joystick or driving controls missing.", {"hud_3p": hud_3p, "hud_car": hud_car}, artifacts
    if aud.get("contextState") != "running":
        return "FAIL", f"Mobile AudioContext not running: {aud.get('contextState')}.", aud, artifacts
    if not probe_capabilities(page_m).get("has_analyser_signal"):
        return "NOT_YET_IMPLEMENTED", "Mobile 390x844 ergonomics & running audio PASSED; M1 AnalyserNode RMS tap absent.", {"audioState": aud.get("contextState")}, artifacts
    return "PASS", "Mobile 390x844 ergonomics + live Web Audio AnalyserNode signal passed.", {"audioState": aud.get("contextState")}, artifacts


@_reg("T4-S10", "F24", "S10: End-to-End Commercial Standard, Pause Freeze, Console 0/0 & Repo CI Gate", ["KS-H"])
def _t4_s10(ctx: RunContext):
    rep = _cached_p4_desktop(ctx)
    perf = rep["perf"]
    d_logs = rep["desktop_logs"]
    if perf["pause_freeze_diff"]["changed_pixel_ratio"] > 0.0:
        return "FAIL", f"Pause freeze pixel diff non-zero: {perf['pause_freeze_diff']}.", perf, []
    total_log_issues = (
        int(d_logs.get("console_error_count") or 0)
        + int(d_logs.get("pageerror_count") or 0)
        + int(d_logs.get("console_warning_count") or 0)
        + int(d_logs.get("http_error_count") or 0)
    )
    if total_log_issues > 0:
        return "FAIL", f"Console/page/HTTP issues detected in S10 (total={total_log_issues}).", d_logs, []
    purity = ctx.core_purity_scan()
    if purity["total_violations"] > 0:
        return "FAIL", "Core purity violation detected.", purity, []
    if not ctx.check_ci:
        return (
            "NOT_YET_IMPLEMENTED",
            "Pause freeze 0.0%, console 0/0, and core purity passed, but live CI gates were not executed (--check-ci omitted); re-run with --check-ci to certify KS-H.",
            {"perf": perf, "purity": purity, "ci_executed": False},
            [],
        )
    ci = rep.get("ci") or ctx.ci_gates()
    if not ci["all_passed"]:
        return "FAIL", "CI gate failure (KS-H active).", ci, []
    return (
        "PASS",
        "Pause freeze 0.0%, console 0 errors / 0 warnings, core purity 0 violations, and all 4 CI gates verified.",
        {"perf": perf, "purity": purity, "ci": ci},
        [],
    )
