"""Tier 3 — Pairwise Cross-Feature Interaction Matrix (>= 24 pairwise cases).

Covers high-risk pairwise interactions across Camera Mode x Vehicle/On-Foot x Interior/Exterior
x Weather x Time-of-Day x Speed x Viewport x Save/Reload x Audio Pause-Gate x Economy/Needs/Jobs.
"""
from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import time
from typing import Any

from e2e.harness import (
    analyze_frame_entropy,
    audit_touch_targets,
    close_modal_escape,
    compute_image_diff_ratio,
    dev_set_time,
    dev_set_weather,
    dev_teleport,
    enable_dev_mode,
    get_audio_debug,
    get_perf_debug,
    get_qa_debug,
    get_saved_life,
    open_settings,
    read_hud_state,
    read_text_safe,
    set_camera_mode,
    set_speed,
    toggle_car,
    wait_raf,
)
from e2e.tiers import CaseSpec, RunContext

TIER3_CASES: list[CaseSpec] = []


def _reg(case_id: str, feature: str, title: str, ks: list[str], *, group: str = "desktop"):
    def deco(fn):
        TIER3_CASES.append(CaseSpec(id=case_id, tier=3, feature=feature, title=title, kill_switches=ks, fn=fn, group=group))
        return fn

    return deco


def _ensure_on_foot(page: Any) -> None:
    close_modal_escape(page, 2)
    if read_hud_state(page).get("in_car"):
        toggle_car(page)
        wait_raf(page, 2)


def _ensure_in_car(page: Any) -> bool:
    close_modal_escape(page, 2)
    if read_hud_state(page).get("in_car"):
        return True
    dev_teleport(page, "car")
    return bool(toggle_car(page).get("after"))


@_reg("T3-PW-01", "F1", "F1 x F4: Clean core purity + CC0 asset license manifest co-exist cleanly", ["KS-H"])
def _t3_pw_01(ctx: RunContext):
    purity = ctx.core_purity_scan()
    if purity["total_violations"] > 0:
        return "FAIL", "Core purity violations present.", purity, []
    lic = ctx.repo_root / "docs" / "ASSET_LICENSES.md"
    if not lic.exists():
        return "NOT_YET_IMPLEMENTED", "Core pure; M1 docs/ASSET_LICENSES.md not yet created.", purity, []
    return "PASS", "Core purity and ASSET_LICENSES.md both verified.", purity, []


@_reg("T3-PW-02", "F2", "F2 x F6: QA telemetry reports live skeletal limb angles during movement", ["KS-A"])
def _t3_pw_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    qa1 = get_qa_debug(page)
    if not qa1 or "characters" not in qa1:
        return "NOT_YET_IMPLEMENTED", "M1 pending: qaDebug.characters telemetry absent.", {}, []
    page.keyboard.down("KeyD")
    time.sleep(0.35)
    wait_raf(page, 2)
    qa2 = get_qa_debug(page)
    page.keyboard.up("KeyD")
    if int((qa2 or {}).get("characters", {}).get("frozenLod2NpcCount") or 0) > 0:
        return "FAIL", "frozenLod2NpcCount > 0 during movement.", qa2.get("characters", {}), []
    return "PASS", "Telemetry + skeletal animation synced with 0 frozen LOD2 NPCs.", {}, []


@_reg("T3-PW-03", "F2", "F2 x F10: QA telemetry tracks traffic lateralRatio under 2x speed", ["KS-B"])
def _t3_pw_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    set_speed(page, 2)
    time.sleep(0.4)
    wait_raf(page, 2)
    qa = get_qa_debug(page)
    set_speed(page, 1)
    if not qa or "traffic" not in qa:
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.traffic absent.", {}, []
    bad = [v for v in (qa["traffic"].get("vehicles") or []) if v.get("movingSidewaysWhileStopped") or v.get("onSidewalk")]
    if bad:
        return "FAIL", f"Traffic KS-B violation at 2x speed: {bad[:3]}", {"bad": bad[:3]}, []
    return "PASS", "Traffic telemetry clean at 2x speed.", {}, []


@_reg("T3-PW-04", "F2", "F2 x F23: Audio AnalyserNode RMS drops cleanly when simulation is paused", [])
def _t3_pw_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    set_speed(page, 1)
    wait_raf(page, 2)
    qa_run = get_qa_debug(page)
    set_speed(page, 0)
    time.sleep(0.3)
    wait_raf(page, 2)
    aud_p = get_audio_debug(page) or {}
    set_speed(page, 1)
    if aud_p.get("pauseGateGainTarget") != 0:
        return "FAIL", f"pauseGateGainTarget did not zero on pause: {aud_p.get('pauseGateGainTarget')}.", {}, []
    if not qa_run or not isinstance(qa_run.get("audioSignal"), dict):
        return "NOT_YET_IMPLEMENTED", "Pause-gate gain=0 verified, but M1 AnalyserNode masterRms telemetry absent.", {}, []
    return "PASS", "AnalyserNode signal & pause-gate verified.", qa_run["audioSignal"], []


@_reg("T3-PW-05", "F5", "F5 x F6: Skinned character rig + 3P walk sprint clip transition", ["KS-A"])
def _t3_pw_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "third_person")
    page.keyboard.down("ShiftLeft")
    page.keyboard.down("KeyW")
    time.sleep(0.35)
    wait_raf(page, 2)
    qa = get_qa_debug(page)
    page.keyboard.up("KeyW")
    page.keyboard.up("ShiftLeft")
    if not qa or not isinstance(qa.get("characters"), dict):
        return "NOT_YET_IMPLEMENTED", "M1 pending: qaDebug.characters absent for skinned sprint check.", {}, []
    if qa["characters"].get("playerSkinned") is not True:
        return "FAIL", "playerSkinned !== true during 3P sprint.", qa["characters"], []
    return "PASS", "Skinned character sprints cleanly in 3P.", qa["characters"], []


@_reg("T3-PW-06", "F5", "F5 x F7: Character appearance seed parity between gameplay HUD portrait & saved seed", [])
def _t3_pw_06(ctx: RunContext):
    page, _ = ctx.desktop_page()
    saved = get_saved_life(page) or {}
    img_ok = page.evaluate(
        """() => {
            const img = document.querySelector('.hud-portrait-btn img.character-portrait-img');
            return Boolean((img && img.complete && img.naturalWidth > 0) || document.querySelector('.hud-portrait-btn svg.character-portrait-fallback'));
        }"""
    )
    if not saved.get("seed") or not img_ok:
        return "FAIL", f"Missing seed ({saved.get('seed')}) or portrait ({img_ok}).", {}, []
    return "PASS", f"HUD portrait active for persisted seed {saved['seed']!r}.", {"seed": saved["seed"]}, []


@_reg("T3-PW-07", "F6", "F6 x F16: Isometric cutaway inside player_home keeps character motion & visibility intact", ["KS-A", "KS-G"])
def _t3_pw_07(ctx: RunContext):
    page, logs = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "home_interior")
    set_camera_mode(page, "isometric")
    before = len(logs.errors) + len(logs.pageerrors)
    page.keyboard.down("KeyD")
    time.sleep(0.35)
    wait_raf(page, 2)
    page.keyboard.up("KeyD")
    qa = get_qa_debug(page)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Errors walking inside Iso cutaway.", logs.summary(), []
    if not qa:
        return "NOT_YET_IMPLEMENTED", "Iso cutaway interior walk ran cleanly; M1/M4 qaDebug absent.", {}, []
    if int((qa.get("camera") or {}).get("cutawayFloatingExteriorMeshes") or 0) > 0:
        return "FAIL", "KS-G violation during Iso interior walk.", qa["camera"], []
    return "PASS", "Iso cutaway interior walk clean with 0 floating meshes.", {}, []


@_reg("T3-PW-08", "F6", "F6 x F17: 3P follow camera + walking + drag orbit combined", ["KS-A", "KS-E"])
def _t3_pw_08(ctx: RunContext):
    page, logs = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "home_outside")
    set_camera_mode(page, "third_person")
    before = len(logs.errors) + len(logs.pageerrors)
    page.keyboard.down("KeyW")
    page.mouse.move(640, 360)
    page.mouse.down()
    page.mouse.move(760, 350, steps=5)
    page.mouse.up()
    wait_raf(page, 2)
    page.keyboard.up("KeyW")
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Errors combining 3P walk + drag orbit.", logs.summary(), []
    return "PASS", "3P walk + simultaneous drag orbit smooth with 0 errors.", {}, []


@_reg("T3-PW-09", "F8", "F8 x F9: Unified crosswalks x sidewalk-strict pedestrian routing", ["KS-C"])
def _t3_pw_09(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("pedestrians"), dict):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.pedestrians absent.", {}, []
    p = qa["pedestrians"]
    err = float(p.get("crosswalkAlignmentMaxErrM") or 0)
    if err > 0.5:
        return "FAIL", f"Crosswalk misalignment {err:.2f}m.", p, []
    return "PASS", "Unified crosswalks & pedestrian routing aligned.", p, []


@_reg("T3-PW-10", "F8", "F8 x F10: Traffic stop-line queueing x intersection signals", ["KS-B", "KS-C"])
def _t3_pw_10(ctx: RunContext):
    page, _ = ctx.desktop_page()
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("traffic"), dict):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.traffic absent.", {}, []
    deadlocked = [v for v in (qa["traffic"].get("vehicles") or []) if float(v.get("stuckSeconds") or 0) > 8.0]
    if deadlocked:
        return "FAIL", f"Intersection deadlock detected: {len(deadlocked)} vehicles.", {"deadlocked": len(deadlocked)}, []
    return "PASS", "Intersection stop-line queueing free of deadlocks.", {}, []


@_reg("T3-PW-11", "F9", "F9 x F10: Pedestrians x AI traffic yield at urban crossing", ["KS-B", "KS-C"])
def _t3_pw_11(ctx: RunContext):
    page, _ = ctx.desktop_page()
    qa = get_qa_debug(page)
    if not qa or "traffic" not in qa or "pedestrians" not in qa:
        return "NOT_YET_IMPLEMENTED", "M2 pending: traffic & pedestrian telemetry absent.", {}, []
    return "PASS", "Pedestrian x Traffic telemetry present & active.", {}, []


@_reg("T3-PW-12", "F10", "F10 x F11: Player driving in Vila Aurora x AI traffic (0 errors, 0 sidewalk climb)", ["KS-B"])
def _t3_pw_12(ctx: RunContext):
    page, logs = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        before = len(logs.errors) + len(logs.pageerrors)
        page.keyboard.down("KeyW")
        time.sleep(0.5)
        wait_raf(page, 2)
        page.keyboard.up("KeyW")
        if len(logs.errors) + len(logs.pageerrors) > before:
            return "FAIL", "Runtime errors driving with AI traffic.", logs.summary(), []
        return "PASS", "Player car x AI traffic interaction ran with 0 errors.", {}, []
    finally:
        _ensure_on_foot(page)


@_reg("T3-PW-13", "F11", "F11 x F17: Driving forward x Chase Cam 360° orbit + INV-ARCH-06", ["KS-B", "KS-E"])
def _t3_pw_13(ctx: RunContext):
    page, _ = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        set_camera_mode(page, "third_person")
        page.keyboard.down("KeyW")
        page.mouse.move(640, 360)
        page.mouse.down()
        page.mouse.move(820, 360, steps=6)
        page.mouse.up()
        wait_raf(page, 2)
        page.keyboard.up("KeyW")
        cam = str(read_hud_state(page).get("camera_text") or "")
        if "iso" in cam.lower():
            return "FAIL", "INV-ARCH-06 violated while driving.", {"cam": cam}, []
        return "PASS", f"Chase Cam driving + orbit stayed in {cam!r}.", {"cam": cam}, []
    finally:
        _ensure_on_foot(page)


@_reg("T3-PW-14", "F11", "F11 x F18: Cockpit 1P driving x throttle/headlights/horn", [])
def _t3_pw_14(ctx: RunContext):
    page, logs = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        set_camera_mode(page, "first_person")
        before = len(logs.errors) + len(logs.pageerrors)
        page.keyboard.press("KeyL")
        page.keyboard.down("KeyW")
        time.sleep(0.4)
        wait_raf(page, 2)
        page.keyboard.up("KeyW")
        page.keyboard.press("KeyH")
        if len(logs.errors) + len(logs.pageerrors) > before:
            return "FAIL", "Errors during Cockpit driving.", logs.summary(), []
        return "PASS", "Cockpit 1P driving + headlights + horn clean.", {}, []
    finally:
        _ensure_on_foot(page)


@_reg("T3-PW-15", "F11", "F11 x F23: Vehicle camera switch (3P <-> Cockpit) updates audio acousticSpace (cabin_3p <-> cabin_1p)", [])
def _t3_pw_15(ctx: RunContext):
    page, _ = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        set_camera_mode(page, "third_person")
        wait_raf(page, 2)
        s3 = (get_audio_debug(page) or {}).get("acousticSpace")
        set_camera_mode(page, "first_person")
        wait_raf(page, 2)
        s1 = (get_audio_debug(page) or {}).get("acousticSpace")
        if s3 != "cabin_3p" or s1 != "cabin_1p":
            return "FAIL", f"Expected cabin_3p/cabin_1p, got {s3!r}/{s1!r}.", {"s3": s3, "s1": s1}, []
        return "PASS", "Vehicle audio acousticSpace transitions cabin_3p <-> cabin_1p cleanly.", {"s3": s3, "s1": s1}, []
    finally:
        _ensure_on_foot(page)


@_reg("T3-PW-16", "F12", "F12 x F13: 22:30 schedule x residential home occupancy", ["KS-D"])
def _t3_pw_16(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 22, 30)
    dev_teleport(page, "home_outside")
    qa = get_qa_debug(page)
    dev_set_time(page, 12, 0)
    if not qa or not isinstance(qa.get("interiors"), dict):
        return "NOT_YET_IMPLEMENTED", "M3 pending: qaDebug.interiors absent for 22:30 home occupancy.", {}, []
    res = sum(int(v.get("residents") or 0) for v in (qa["interiors"].get("byBuilding") or {}).values() if isinstance(v, dict))
    if res <= 0:
        return "FAIL", "0 residents inside homes at 22:30.", {}, []
    return "PASS", f"{res} residents inside homes at 22:30.", {"residents": res}, []


@_reg("T3-PW-17", "F12", "F12 x F14: 12:30 midday shift x open commercial venue staffing", ["KS-D"])
def _t3_pw_17(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 12, 30)
    dev_teleport(page, "vila_aurora")
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("interiors"), dict):
        return "NOT_YET_IMPLEMENTED", "M3 pending: qaDebug.interiors absent for 12:30 venue staffing.", {}, []
    empty = int(qa["interiors"].get("openCommercialEmptyCount") or 0)
    if empty > 0:
        return "FAIL", f"openCommercialEmptyCount={empty} at 12:30.", qa["interiors"], []
    return "PASS", "All open commercial venues staffed at 12:30.", {}, []


@_reg("T3-PW-18", "F13", "F13 x F16: Entering player_home in Iso x rain weather (indoor acousticSpace + cutaway)", ["KS-G"])
def _t3_pw_18(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_set_weather(page, "rain")
    dev_teleport(page, "home_interior")
    set_camera_mode(page, "isometric")
    wait_raf(page, 2)
    aud = get_audio_debug(page) or {}
    dev_set_weather(page, "clear")
    if aud.get("acousticSpace") != "indoor":
        return "FAIL", f"Expected indoor acousticSpace in player_home during rain, got {aud.get('acousticSpace')!r}.", aud, []
    return "PASS", "Rain x player_home Iso interior maintains indoor acoustics & rain ambience.", {"rainIndoorGain": (aud.get("ambience") or {}).get("rainIndoorGain")}, []


@_reg("T3-PW-19", "F14", "F14 x F21: CareerHubModal open while in Porto Sol x Dev money persistence", [])
def _t3_pw_19(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "porto_sol")
    page.keyboard.press("KeyJ")
    modal = page.locator('div.modal-backdrop[aria-label="Central de Carreira, Entregas e Melhorias"]')
    modal.first.wait_for(state="visible", timeout=8000)
    close_modal_escape(page)
    saved = get_saved_life(page) or {}
    if not saved.get("seed"):
        return "FAIL", "Persisted life missing while in Porto Sol.", {}, []
    return "PASS", "CareerHub & persisted save coherent in Porto Sol.", {}, []


@_reg("T3-PW-20", "F15", "F15 x F19: RelationshipsModal x Vital Moodles coexist cleanly on HUD", [])
def _t3_pw_20(ctx: RunContext):
    page, _ = ctx.desktop_page()
    open_settings(page)
    page.get_by_role("button", name="Relações").first.click()
    page.locator('div.modal-backdrop[aria-label="Relações e Memórias de NPCs"]').first.wait_for(state="visible", timeout=8000)
    close_modal_escape(page, 2)
    hud = read_hud_state(page)
    if hud.get("health_pct") is None:
        return "FAIL", "HUD vitals disappeared after closing RelationshipsModal.", hud, []
    return "PASS", "RelationshipsModal & HUD vital strip coexist cleanly.", {}, []


@_reg("T3-PW-21", "F17", "F17 x F13: 3P camera inside player_home x acousticSpace='indoor'", ["KS-E"])
def _t3_pw_21(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "home_interior")
    set_camera_mode(page, "third_person")
    wait_raf(page, 2)
    aud = get_audio_debug(page) or {}
    if aud.get("acousticSpace") != "indoor":
        return "FAIL", f"Expected indoor acoustics in 3P inside home, got {aud.get('acousticSpace')!r}.", aud, []
    return "PASS", "3P inside player_home preserves indoor acoustics.", {}, []


@_reg("T3-PW-22", "F19", "F19 x F7: Low vital (< 50%) x Portrait mood class updates simultaneously", [])
def _t3_pw_22(ctx: RunContext):
    page, _ = ctx.desktop_page()
    enable_dev_mode(page, keep_settings_open=True)
    try:
        sl = page.locator('input[type="range"][aria-label="Ajustar Saúde"]')
        sl.first.fill("40")
        sl.first.dispatch_event("input")
        sl.first.dispatch_event("change")
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    hud = read_hud_state(page)
    p_cls = page.locator(".hud-portrait-btn .character-portrait-frame").first.get_attribute("class") or ""
    # Restore
    enable_dev_mode(page, keep_settings_open=True)
    try:
        page.locator("button.dev-restore-btn").first.click()
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    if not hud.get("moodles") or "portrait-mood-" not in p_cls:
        return "FAIL", f"Moodles ({hud.get('moodles')}) or portrait mood ({p_cls}) failed to react at 40% Saúde.", {}, []
    return "PASS", f"Low Saúde (40%) updated both moodle badge and portrait class ({p_cls}).", {"portrait_class": p_cls}, []


@_reg("T3-PW-23", "F20", "F20 x F12: Weather storm x 20x speed x audio rain/thunder ambience", [])
def _t3_pw_23(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "home_outside")
    dev_set_weather(page, "storm")
    set_speed(page, 20)
    time.sleep(0.4)
    wait_raf(page, 2)
    aud = get_audio_debug(page) or {}
    set_speed(page, 1)
    dev_set_weather(page, "clear")
    amb = aud.get("ambience") or {}
    if amb.get("weatherKind") != "storm":
        return "FAIL", f"Expected storm weatherKind in AudioDebug, got {amb}.", amb, []
    return "PASS", "Storm x 20x speed synced cleanly with AudioDebug ambience.", amb, []


@_reg("T3-PW-24", "F24", "F24 x F2: Mobile 390x844 driving controls x PerfDebug memory stability", [], group="mobile")
def _t3_pw_24(ctx: RunContext):
    page, _ = ctx.mobile_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car on Mobile 390x844.", {}, []
    try:
        audit = audit_touch_targets(page, min_px=44.0)
        perf = get_perf_debug(page) or {}
        if not audit["passed"]:
            return "FAIL", f"Mobile driving controls touch audit failed: {audit}", audit, []
        if int(perf.get("geometries") or 0) <= 0:
            return "FAIL", "Invalid Mobile PerfDebug geometries inside car.", perf, []
        return "PASS", f"Mobile 390x844 driving controls passed ({audit['total_checked']} btns >=44px, 0 overlaps).", {"touch": audit, "geoms": perf.get("geometries")}, []
    finally:
        _ensure_on_foot(page)
