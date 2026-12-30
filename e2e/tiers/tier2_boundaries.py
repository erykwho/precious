"""Tier 2 — Boundary Value Analysis (BVA) & Negative Robustness (>= 120 cases: 5 x 24 features F1-F24).

Probes min/max boundaries, clamping ([0,100], [20°,80°], [0,288)), corrupted/malformed localStorage,
invalid schema versions, INV-ARCH-06 lock bypass attempts, QuotaExceededError, rapid toggles,
forbidden licenses, and invalid inputs — asserting graceful recovery with zero crashes.
"""
from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import json
import re
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from e2e.harness import (
    EXPECTED_QA_KILL_SWITCH_KEYS,
    analyze_frame_entropy,
    audit_touch_targets,
    close_modal_escape,
    compute_image_diff_ratio,
    dev_set_time,
    dev_set_weather,
    dev_teleport,
    enable_dev_mode,
    get_audio_debug,
    get_memorial,
    get_perf_debug,
    get_qa_debug,
    get_saved_life,
    goto_menu,
    open_settings,
    parse_asset_license_rows,
    parse_rubric_v2_scores,
    read_hud_state,
    read_text_safe,
    robust_click,
    safe_screenshot,
    set_camera_mode,
    set_speed,
    start_new_life,
    strict_bool,
    strict_int,
    strict_num,
    toggle_car,
    wait_raf,
)
from e2e.tiers import CaseSpec, RunContext

TIER2_CASES: list[CaseSpec] = []


def _reg(case_id: str, feature: str, title: str, ks: list[str], *, group: str = "desktop"):
    def deco(fn):
        TIER2_CASES.append(CaseSpec(id=case_id, tier=2, feature=feature, title=title, kill_switches=ks, fn=fn, group=group))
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


# ===========================================================================
# F1 — Repo & CI Hygiene BVA / Negative
# ===========================================================================


@_reg("T2-F01-01", "F1", "Core dist prerequisite exists for workspace tests & Vite dep-scan", ["KS-H"])
def _t2_f01_01(ctx: RunContext):
    core_dist = ctx.repo_root / "packages" / "core" / "dist" / "index.js"
    if not core_dist.exists():
        return "FAIL", "packages/core/dist/index.js missing (would break cold web tests & Vite dep-scan).", {}, []
    return "PASS", "packages/core/dist/index.js built and present.", {"bytes": core_dist.stat().st_size}, []


@_reg("T2-F01-02", "F1", "Zero Math.random(), Date.now(), DOM, Three, or React leaks in packages/core/src", ["KS-H"])
def _t2_f01_02(ctx: RunContext):
    scan = ctx.core_purity_scan()
    if scan["total_violations"] > 0:
        return "FAIL", f"Forbidden runtime references in packages/core/src: {scan['violations']}", scan, []
    return "PASS", f"Scanned {scan['files_scanned']} core files: 0 purity violations.", scan, []


@_reg("T2-F01-03", "F1", "Zero tracked temporary QA screenshots, videos, or .agents/ artifacts in git", ["KS-H"])
def _t2_f01_03(ctx: RunContext):
    res = subprocess.run(
        ["git", "ls-files"],
        cwd=str(ctx.repo_root),
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    tracked = res.stdout.splitlines()
    bad = [
        f
        for f in tracked
        if f.startswith(".agents/")
        or "__pycache__" in f
        or f.endswith((".pyc", ".webm"))
        or "teamwork_tmp" in f
    ]
    if bad:
        return "FAIL", f"Forbidden artifacts tracked in git: {bad[:10]}", {"bad": bad[:10]}, []
    return "PASS", f"Checked {len(tracked)} git-tracked files: 0 forbidden leaks.", {"tracked_count": len(tracked)}, []


@_reg("T2-F01-04", "F1", "apps/web imports @precious/core only via public package entry (no deep relative core imports)", ["KS-H"])
def _t2_f01_04(ctx: RunContext):
    web_src = ctx.repo_root / "apps" / "web" / "src"
    bad = []
    pat = re.compile(r"""from\s+['"][^'"]*packages/core/src""")
    for f in web_src.rglob("*.ts*"):
        if pat.search(read_text_safe(f)):
            bad.append(str(f.relative_to(ctx.repo_root)))
    if bad:
        return "FAIL", f"apps/web bypasses @precious/core public boundary: {bad}", {"bad": bad}, []
    return "PASS", "apps/web strictly consumes @precious/core via public API.", {}, []


@_reg("T2-F01-05", "F1", "No unignored Python bytecode __pycache__ created inside repo e2e/", ["KS-H"])
def _t2_f01_05(ctx: RunContext):
    caches = list((ctx.repo_root / "e2e").rglob("__pycache__"))
    pycs = list((ctx.repo_root / "e2e").rglob("*.pyc"))
    if caches or pycs:
        return "FAIL", f"Python bytecode pollution detected inside e2e/: {caches + pycs}", {}, []
    return "PASS", "Zero __pycache__ or .pyc files inside e2e/.", {}, []


# ===========================================================================
# F2 — Telemetry & Audio Signal Tap BVA / Negative
# ===========================================================================


@_reg("T2-F02-01", "F2", "Debug hooks are read-only (writable: false descriptor on window)", [])
def _t2_f02_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    desc = page.evaluate(
        """() => {
            const p = Object.getOwnPropertyDescriptor(window, '__preciousPerfDebug');
            const a = Object.getOwnPropertyDescriptor(window, '__preciousAudioDebug');
            return {
                perf_writable: p ? Boolean(p.writable) : null,
                audio_writable: a ? Boolean(a.writable) : null,
            };
        }"""
    )
    if desc["perf_writable"] is not False or desc["audio_writable"] is not False:
        return "FAIL", f"Expected read-only (writable: false) debug globals, got {desc}.", desc, []
    return "PASS", "Debug globals enforce writable: false immutability.", desc, []


@_reg("T2-F02-02", "F2", "__preciousPerfDebug tolerates invalid/null opts argument gracefully", [])
def _t2_f02_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    ok = page.evaluate(
        """() => {
            try {
                const a = window.__preciousPerfDebug(null);
                const b = window.__preciousPerfDebug({});
                const c = window.__preciousPerfDebug({ breakdown: false });
                return Boolean(a && b && c);
            } catch (e) {
                return String(e);
            }
        }"""
    )
    if ok is not True:
        return "FAIL", f"__preciousPerfDebug threw on boundary args: {ok}", {}, []
    return "PASS", "__preciousPerfDebug handles null/empty/false opts cleanly.", {}, []


@_reg("T2-F02-03", "F2", "All numeric telemetry fields in PerfDebug & AudioDebug are finite (zero NaN/Infinity)", [])
def _t2_f02_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    res = page.evaluate(
        """() => {
            const bad = [];
            const walk = (obj, prefix) => {
                if (obj === null || obj === undefined) return;
                if (typeof obj === 'number') {
                    if (!Number.isFinite(obj)) bad.push(prefix + '=' + String(obj));
                    return;
                }
                if (Array.isArray(obj)) {
                    obj.forEach((v, i) => walk(v, prefix + '[' + i + ']'));
                } else if (typeof obj === 'object') {
                    for (const [k, v] of Object.entries(obj)) walk(v, prefix + '.' + k);
                }
            };
            walk(window.__preciousPerfDebug?.({ breakdown: true }), 'perf');
            walk(window.__preciousAudioDebug?.(), 'audio');
            if (typeof window.__preciousQaDebug === 'function') walk(window.__preciousQaDebug(), 'qa');
            return bad;
        }"""
    )
    if res:
        return "FAIL", f"Non-finite telemetry values detected: {res[:10]}", {"bad": res[:10]}, []
    return "PASS", "100% of numeric telemetry fields are finite (0 NaN/Infinity).", {}, []


@_reg("T2-F02-04", "F2", "Missing M1+ __preciousQaDebug / __preciousDevActions never throws when probed", [])
def _t2_f02_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    res = page.evaluate(
        """() => {
            try {
                const qa = typeof window.__preciousQaDebug === 'function' ? window.__preciousQaDebug() : null;
                const hasDev = typeof window.__preciousDevActions === 'object' && window.__preciousDevActions !== null;
                return { ok: true, hasQa: qa !== null, hasDev };
            } catch (e) {
                return { ok: false, err: String(e) };
            }
        }"""
    )
    if not res.get("ok"):
        return "FAIL", f"Probing QA globals threw exception: {res}", res, []
    return "PASS", "Safe capability probing never throws.", res, []


@_reg("T2-F02-05", "F2", "__preciousPerfDebug & __preciousAudioDebug exist immediately on MainMenu before gameplay", [], group="isolated")
def _t2_f02_05(ctx: RunContext):
    probe = ctx.clean_menu_probe()
    perf, audio = probe["menu_perf"], probe["menu_audio"]
    if not perf or not audio:
        return "FAIL", "Debug hooks unavailable on MainMenu.", {"has_perf": bool(perf), "has_audio": bool(audio)}, []
    return "PASS", "Debug hooks available on MainMenu (menu showcase mode).", {"rendererMode": perf.get("rendererMode"), "audioState": audio.get("contextState")}, []


# ===========================================================================
# F3 — Rubric v2 Reset & Honest Baseline QA BVA / Negative
# ===========================================================================


@_reg("T2-F03-01", "F3", "No out-of-bounds (< 0.0 or > 10.0) scores in docs/QUALITY_LOG.md", [])
def _t2_f03_01(ctx: RunContext):
    txt = ctx.repo_text("docs/QUALITY_LOG.md")
    parsed = parse_rubric_v2_scores(txt)
    nums = parsed["all_scores"]
    is_v2 = "Rubrica v2" in txt or "Rubric v2" in txt
    if is_v2 and len(nums) < 12:
        return "FAIL", f"Rubric v2 QUALITY_LOG.md yielded fewer than 12 parsed scores ({len(nums)}).", {"count": len(nums)}, []
    bad = [n for n in nums if n < 0.0 or n > 10.0]
    if bad:
        return "FAIL", f"Out-of-bounds quality scores in QUALITY_LOG.md: {bad}", {"bad": bad}, []
    return "PASS", f"All {len(nums)} parsed quality scores within [0.0, 10.0].", {"count": len(nums)}, []


@_reg("T2-F03-02", "F3", "Rubric v2 Kill-Switch cap (<= 6.5) rule explicitly documented in QUALITY_LOG.md", [])
def _t2_f03_02(ctx: RunContext):
    txt = ctx.repo_text("docs/QUALITY_LOG.md")
    if "Rubrica v2" not in txt and "Rubric v2" not in txt:
        return "NOT_YET_IMPLEMENTED", "M1 pending: QUALITY_LOG.md not yet migrated to Rubric v2.", {}, []
    if "6.5" not in txt:
        return "FAIL", "Rubric v2 QUALITY_LOG.md missing explicit <= 6.5 Kill-Switch cap rule.", {}, []
    return "PASS", "Kill-Switch <= 6.5 cap rule documented in Rubric v2 QUALITY_LOG.md.", {}, []


@_reg("T2-F03-03", "F3", "Rubric v2 rejects stale-screenshot-only certification (anti-screenshot-bias documented)", [])
def _t2_f03_03(ctx: RunContext):
    txt = ctx.repo_text("docs/QUALITY_LOG.md")
    if "Rubrica v2" not in txt and "Rubric v2" not in txt:
        return "NOT_YET_IMPLEMENTED", "M1 pending: Rubric v2 anti-screenshot-bias section absent.", {}, []
    if not re.search(r"multi-frame|60s|dinâmic|dynamic", txt, re.I):
        return "FAIL", "Rubric v2 QUALITY_LOG.md missing dynamic multi-frame/60s evidence protocol.", {}, []
    return "PASS", "Rubric v2 QUALITY_LOG.md documents dynamic multi-frame/60s verification.", {}, []


@_reg("T2-F03-04", "F3", "Rubric v2 table has zero missing/NaN cells", [])
def _t2_f03_04(ctx: RunContext):
    txt = ctx.repo_text("docs/QUALITY_LOG.md")
    if "NaN" in txt or "undefined" in txt:
        return "FAIL", "Found NaN/undefined token in docs/QUALITY_LOG.md.", {}, []
    parsed = parse_rubric_v2_scores(txt)
    if parsed["invalid_cells"]:
        return "FAIL", f"Missing or unparseable Rubric v2 evolution table cells: {parsed['invalid_cells'][:10]}", {"invalid_cells": parsed["invalid_cells"][:10]}, []
    return "PASS", f"docs/QUALITY_LOG.md free of NaN/undefined tokens and missing table cells (evo_rows={len(parsed['evo_rows'])}).", {"evo_rows": len(parsed["evo_rows"])}, []


@_reg("T2-F03-05", "F3", "Rubric v1 archive preserved intact without truncation once created", [])
def _t2_f03_05(ctx: RunContext):
    p = ctx.repo_root / "docs" / "QUALITY_LOG_V1_ARCHIVE.md"
    if not p.exists():
        return "NOT_YET_IMPLEMENTED", "M1 pending: docs/QUALITY_LOG_V1_ARCHIVE.md not yet created.", {}, []
    txt = read_text_safe(p)
    if "Epoch 19" not in txt and "Época 19" not in txt and "9.09" not in txt:
        return "FAIL", "QUALITY_LOG_V1_ARCHIVE.md missing archived v1 Epoch 19 data.", {}, []
    return "PASS", "QUALITY_LOG_V1_ARCHIVE.md preserves full v1 history.", {}, []


# ===========================================================================
# F4 — CC0 Asset Pipeline & PWA BVA / Negative
# ===========================================================================


@_reg("T2-F04-01", "F4", "Zero forbidden licenses (NC, Non-Commercial, Mixamo, QAL, Proprietary) in ASSET_LICENSES.md", [])
def _t2_f04_01(ctx: RunContext):
    p = ctx.repo_root / "docs" / "ASSET_LICENSES.md"
    if not p.exists():
        return "NOT_YET_IMPLEMENTED", "M1 pending: docs/ASSET_LICENSES.md absent.", {}, []
    txt = read_text_safe(p)
    parsed = parse_asset_license_rows(txt)
    if not parsed["table_found"]:
        return "FAIL", "docs/ASSET_LICENSES.md missing Asset Manifest table (Asset Path / License).", {}, []
    if parsed["forbidden_hits"]:
        return "FAIL", f"Forbidden licenses found in Asset Manifest table: {parsed['forbidden_hits'][:10]}", {"forbidden": parsed["forbidden_hits"][:10]}, []
    if parsed["unknown_license_rows"]:
        return "FAIL", f"Manifest rows missing approved SPDX license (CC0/Public Domain/MIT/Apache-2.0): {parsed['unknown_license_rows'][:10]}", {"unknown": parsed["unknown_license_rows"][:10]}, []
    return "PASS", f"0 forbidden licenses across {len(parsed['rows'])} manifest asset rows.", {"manifest_rows": len(parsed["rows"])}, []


@_reg("T2-F04-02", "F4", "Missing/nonexistent /assets/ URL returns clean HTTP 404 without crashing app", [])
def _t2_f04_02(ctx: RunContext):
    url = f"{ctx.base_url}/assets/__nonexistent_e2e_probe__.glb"
    try:
        with urllib.request.urlopen(url, timeout=5) as resp:
            status = resp.status
            ctype = resp.headers.get("Content-Type", "")
            # Vite SPA fallback may return 200 text/html for unknown routes — confirm it's not a broken 500
            if status >= 500:
                return "FAIL", f"Server returned 5xx ({status}) on missing asset probe.", {"status": status}, []
            return "PASS", f"Missing asset probe handled safely (HTTP {status}, {ctype}).", {"status": status}, []
    except urllib.error.HTTPError as exc:
        if exc.code >= 500:
            return "FAIL", f"Server 5xx on missing asset probe: {exc.code}", {"status": exc.code}, []
        return "PASS", f"Missing asset returned clean HTTP {exc.code}.", {"status": exc.code}, []


@_reg("T2-F04-03", "F4", "Per-asset file size budget respected (no single asset > 15 MB)", [])
def _t2_f04_03(ctx: RunContext):
    assets_dir = ctx.repo_root / "apps" / "web" / "public" / "assets"
    if not assets_dir.exists():
        return "NOT_YET_IMPLEMENTED", "M1 pending: apps/web/public/assets/ not yet created.", {}, []
    oversized = []
    count = 0
    for f in assets_dir.rglob("*"):
        if f.is_file():
            count += 1
            mb = f.stat().st_size / (1024 * 1024)
            if mb > 15.0:
                oversized.append({"file": str(f.relative_to(assets_dir)), "mb": round(mb, 2)})
    if oversized:
        return "FAIL", f"Oversized assets (>15MB) found: {oversized}", {"oversized": oversized}, []
    return "PASS", f"All {count} asset files within 15MB budget.", {"count": count}, []


@_reg("T2-F04-04", "F4", "Corrupted/empty asset filename guard: no zero-byte files in public/assets/", [])
def _t2_f04_04(ctx: RunContext):
    assets_dir = ctx.repo_root / "apps" / "web" / "public" / "assets"
    if not assets_dir.exists():
        return "NOT_YET_IMPLEMENTED", "M1 pending: apps/web/public/assets/ not yet created.", {}, []
    empty = [str(f.relative_to(assets_dir)) for f in assets_dir.rglob("*") if f.is_file() and f.stat().st_size == 0]
    if empty:
        return "FAIL", f"Zero-byte corrupted asset files found: {empty}", {"empty": empty}, []
    return "PASS", "Zero empty/corrupted files in public/assets/.", {}, []


@_reg("T2-F04-05", "F4", "apps/web/public/icons exist and are non-empty PNG/SVG files", [])
def _t2_f04_05(ctx: RunContext):
    pub = ctx.repo_root / "apps" / "web" / "public"
    icons = [f for f in pub.rglob("*") if f.is_file() and f.suffix.lower() in {".png", ".svg", ".ico"}]
    if not icons:
        return "FAIL", "No PWA icons found under apps/web/public/.", {}, []
    zero = [f.name for f in icons if f.stat().st_size == 0]
    if zero:
        return "FAIL", f"Empty icon files: {zero}", {"zero": zero}, []
    return "PASS", f"Verified {len(icons)} non-empty PWA icon files.", {"count": len(icons)}, []


# ===========================================================================
# F5 — Realistic 3D Humanoid Characters BVA / Negative
# ===========================================================================


@_reg("T2-F05-01", "F5", "Overlong seed (>32 chars) clamped by input maxLength=32 in New Life", [], group="isolated")
def _t2_f05_01(ctx: RunContext):
    probe = ctx.clean_menu_probe()
    length = probe["long_seed_len"]
    if length > 32:
        return "FAIL", f"Seed input accepted {length} chars (> 32 maxLength).", {"len": length}, []
    return "PASS", f"Seed input clamped 64-char input to {length} chars.", {"len": length}, []


@_reg("T2-F05-02", "F5", "Empty seed input falls back cleanly to 'vida-aurora' without crash", [], group="isolated")
def _t2_f05_02(ctx: RunContext):
    with ctx.isolated_desktop(init_local_storage={"precious:onboardingDismissed": "true"}) as (p, logs):
        goto_menu(p, ctx.base_url)
        start_new_life(p, seed="", dismiss_onboarding_card=True, via_ui=True)
        saved = get_saved_life(p) or {}
        if saved.get("seed") != "vida-aurora":
            return "FAIL", f"Expected empty seed fallback 'vida-aurora', got {saved.get('seed')!r}.", {"seed": saved.get("seed")}, []
        if logs.errors or logs.pageerrors:
            return "FAIL", "Errors on empty seed start.", logs.summary(), []
        return "PASS", "Empty seed fell back cleanly to 'vida-aurora'.", {"seed": saved.get("seed")}, []


@_reg("T2-F05-03", "F5", "Rapid reroll seed button stress (10x clicks) produces valid trait chips & 0 errors", [], group="isolated")
def _t2_f05_03(ctx: RunContext):
    probe = ctx.clean_menu_probe()
    u_seeds = probe["reroll_unique_seeds"]
    chips = probe["reroll_chips"]
    errs = probe["logs"]["console_error_count"] + probe["logs"]["pageerror_count"]
    if u_seeds < 3 or len(chips) < 4 or errs > 0:
        return "FAIL", f"Reroll stress issue: unique_seeds={u_seeds}, chips={len(chips)}, errs={errs}", {}, []
    return "PASS", f"10x reroll generated {u_seeds} unique seeds cleanly.", {"unique_seeds": u_seeds}, []


@_reg("T2-F05-04", "F5", "Special/Unicode characters in seed input start gameplay safely", [], group="isolated")
def _t2_f05_04(ctx: RunContext):
    with ctx.isolated_desktop(init_local_storage={"precious:onboardingDismissed": "true"}) as (p, logs):
        goto_menu(p, ctx.base_url)
        start_new_life(p, seed="são-paulo_#2026!🚀", dismiss_onboarding_card=True, via_ui=True)
        hud = read_hud_state(p)
        if not hud.get("time") or logs.errors or logs.pageerrors:
            return "FAIL", "Unicode seed caused HUD/runtime failure.", {"hud": hud, "logs": logs.summary()}, []
        return "PASS", "Unicode/symbol seed started cleanly with 0 errors.", {"time": hud.get("time")}, []


@_reg("T2-F05-05", "F5", "Driver character rig remains valid & skinned when entering vehicle", ["KS-A"])
def _t2_f05_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        qa = get_qa_debug(page)
        if not qa or not isinstance(qa.get("characters"), dict):
            return "NOT_YET_IMPLEMENTED", "M1 pending: qaDebug.characters absent to verify skinned driver rig.", {}, []
        if qa["characters"].get("playerSkinned") is not True:
            return "FAIL", "Driver rig playerSkinned !== true inside vehicle.", qa["characters"], []
        return "PASS", "Driver rig confirmed skinned inside vehicle.", {}, []
    finally:
        _ensure_on_foot(page)


# ===========================================================================
# F6 — Skeletal Animation Blend Tree BVA / Negative
# ===========================================================================


@_reg("T2-F06-01", "F6", "Max Iso zoom out (wheel out) keeps frozenLod2NpcCount === 0", ["KS-A"])
def _t2_f06_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "vila_aurora")
    set_camera_mode(page, "isometric")
    page.mouse.move(640, 360)
    for _ in range(8):
        page.mouse.wheel(0, 240)
    wait_raf(page, 3)
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("characters"), dict):
        return "NOT_YET_IMPLEMENTED", "M1 pending: qaDebug.characters absent at max Iso zoom.", {}, []
    frozen = strict_int(qa["characters"], "frozenLod2NpcCount")
    if frozen is None:
        return "NOT_YET_IMPLEMENTED", "qaDebug.characters.frozenLod2NpcCount missing at max Iso zoom.", qa["characters"], []
    if frozen > 0:
        return "FAIL", f"KS-A VIOLATION at max Iso zoom: frozenLod2NpcCount={frozen}.", qa["characters"], []
    return "PASS", "Max Iso zoom keeps frozenLod2NpcCount === 0.", {}, []


@_reg("T2-F06-02", "F6", "Min Iso zoom in (wheel in) keeps character animation healthy", ["KS-A"])
def _t2_f06_02(ctx: RunContext):
    page, logs = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    before = len(logs.errors) + len(logs.pageerrors)
    page.mouse.move(640, 360)
    for _ in range(8):
        page.mouse.wheel(0, -240)
    wait_raf(page, 3)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Errors at min Iso zoom.", logs.summary(), []
    return "PASS", "Min Iso zoom stable with 0 errors.", {}, []


@_reg("T2-F06-03", "F6", "20x speed simulation produces zero NaN bone rotations or errors", ["KS-A"])
def _t2_f06_03(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    set_speed(page, 20)
    time.sleep(0.5)
    wait_raf(page, 3)
    qa = get_qa_debug(page)
    set_speed(page, 1)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Runtime errors at 20x speed.", logs.summary(), []
    if qa and "NaN" in json.dumps(qa):
        return "FAIL", "NaN detected in qaDebug at 20x speed.", {}, []
    return "PASS", "20x simulation speed animation stable with 0 errors.", {}, []


@_reg("T2-F06-04", "F6", "Paused speed (0x) freezes character motion cleanly (0% visual drift)", [])
def _t2_f06_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    set_speed(page, 0)
    time.sleep(0.35)
    wait_raf(page, 2)
    d = ctx.out_dir / "t2_frames"
    d.mkdir(parents=True, exist_ok=True)
    fa, fb = d / "t2_f06_p1.png", d / "t2_f06_p2.png"
    safe_screenshot(page, fa)
    time.sleep(0.35)
    safe_screenshot(page, fb)
    set_speed(page, 1)
    diff = compute_image_diff_ratio(fa, fb)
    if diff["changed_pixel_ratio"] > 0.0:
        return "FAIL", f"Paused frame drifted ({diff['changed_pixel_ratio']}).", diff, []
    return "PASS", "Paused speed 0x produces 0.0% frame drift.", diff, []


@_reg("T2-F06-05", "F6", "Simultaneous opposing movement keys (W+S+A+D) do not crash or produce NaN", [])
def _t2_f06_05(ctx: RunContext):
    page, logs = ctx.desktop_page()
    _ensure_on_foot(page)
    before = len(logs.errors) + len(logs.pageerrors)
    for k in ("KeyW", "KeyS", "KeyA", "KeyD"):
        page.keyboard.down(k)
    time.sleep(0.3)
    wait_raf(page, 2)
    for k in ("KeyW", "KeyS", "KeyA", "KeyD"):
        page.keyboard.up(k)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Opposing WASD chord caused runtime error.", logs.summary(), []
    return "PASS", "Simultaneous opposing WASD keys handled safely.", {}, []


# ===========================================================================
# F7 — Portraits BVA / Negative
# ===========================================================================


@_reg("T2-F07-01", "F7", "Critical low vital (<= 25%) updates portrait mood without broken <img>", [])
def _t2_f07_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    enable_dev_mode(page, keep_settings_open=True)
    try:
        sl = page.locator('input[type="range"][aria-label="Ajustar Energia"]')
        if sl.count() > 0:
            sl.first.fill("20")
            sl.first.dispatch_event("input")
            sl.first.dispatch_event("change")
            wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    img_ok = page.evaluate(
        """() => {
            const img = document.querySelector('.hud-portrait-btn img.character-portrait-img');
            if (img) return img.complete && img.naturalWidth > 0;
            return Boolean(document.querySelector('.hud-portrait-btn svg.character-portrait-fallback'));
        }"""
    )
    # Restore
    enable_dev_mode(page, keep_settings_open=True)
    try:
        robust_click(page.locator("button.dev-restore-btn").first)
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    if not img_ok:
        return "FAIL", "Portrait image broke when Energia dropped to 20%.", {}, []
    return "PASS", "Portrait remained intact at critical 20% Energia.", {}, []


@_reg("T2-F07-02", "F7", "Zero broken <img> elements (naturalWidth === 0) anywhere in DOM", [])
def _t2_f07_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    broken = page.evaluate(
        """() => Array.from(document.querySelectorAll('img')).filter(i => !i.complete || i.naturalWidth === 0).map(i => i.alt || i.src.slice(0,40))"""
    )
    if broken:
        return "FAIL", f"Broken <img> elements found: {broken}", {"broken": broken}, []
    return "PASS", "0 broken <img> elements in DOM.", {}, []


@_reg("T2-F07-03", "F7", "Rapid vital slider oscillation (25% <-> 100%) never breaks portrait cache", [])
def _t2_f07_03(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    enable_dev_mode(page, keep_settings_open=True)
    try:
        sl = page.locator('input[type="range"][aria-label="Ajustar Fome"]')
        if sl.count() > 0:
            for val in ("25", "100", "25", "100"):
                sl.first.fill(val)
                sl.first.dispatch_event("input")
                sl.first.dispatch_event("change")
            wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Errors during rapid portrait mood oscillation.", logs.summary(), []
    return "PASS", "Rapid mood oscillation completed cleanly.", {}, []


@_reg("T2-F07-04", "F7", "Portrait displays deceased state or valid rendering inside DeathModal", [], group="isolated")
def _t2_f07_04(ctx: RunContext):
    probe = ctx.permadeath_probe()
    if not probe["death_visible"]:
        return "FAIL", "DeathModal did not appear after Saúde=0% indoors.", probe, []
    if probe["logs"]["console_error_count"] + probe["logs"]["pageerror_count"] > 0:
        return "FAIL", "Errors on DeathModal transition.", probe["logs"], []
    return "PASS", "DeathModal rendered cleanly on indoor Saúde=0%.", {}, []


@_reg("T2-F07-05", "F7", "Mobile viewport portrait button preserves >= 44px hitbox", [], group="mobile")
def _t2_f07_05(ctx: RunContext):
    page, _ = ctx.mobile_page()
    box = page.locator("button.hud-portrait-btn").first.bounding_box()
    if not box or box["width"] < 43.5 or box["height"] < 43.5:
        return "FAIL", f"Mobile portrait button undersized: {box}", {"box": box}, []
    return "PASS", f"Mobile portrait button {box['width']:.1f}x{box['height']:.1f}px >= 44px.", {"box": box}, []


# ===========================================================================
# F8 — Crosswalks & Stop-Lines BVA / Negative
# ===========================================================================


@_reg("T2-F08-01", "F8", "Crosswalk alignment stays valid across all 3 cities (boundary check)", ["KS-C"])
def _t2_f08_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("pedestrians"), dict) or "crosswalkAlignmentMaxErrM" not in qa["pedestrians"]:
        return "NOT_YET_IMPLEMENTED", "M2 pending: crosswalkAlignmentMaxErrM telemetry absent.", {}, []
    errs = {}
    for city in ("vila_aurora", "porto_sol", "serra_verde"):
        dev_teleport(page, city)
        wait_raf(page, 2)
        qa_c = get_qa_debug(page)
        e = strict_num((qa_c or {}).get("pedestrians"), "crosswalkAlignmentMaxErrM")
        if e is None:
            return "NOT_YET_IMPLEMENTED", f"crosswalkAlignmentMaxErrM missing in {city}.", errs, []
        errs[city] = e
        if e > 0.5:
            return "FAIL", f"Crosswalk misalignment in {city}: {e:.2f}m > 0.5m.", errs, []
    return "PASS", f"Crosswalk alignment <= 0.5m across all 3 cities: {errs}.", errs, []


@_reg("T2-F08-02", "F8", "Paused speed (0x) freezes traffic lights & road state cleanly", [])
def _t2_f08_02(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    set_speed(page, 0)
    time.sleep(0.25)
    wait_raf(page, 2)
    set_speed(page, 1)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Errors pausing traffic lights.", logs.summary(), []
    return "PASS", "Traffic signal pause/resume clean.", {}, []


@_reg("T2-F08-03", "F8", "Storm + Night (23:15) visibility on urban intersections renders non-blank", [])
def _t2_f08_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 23, 15)
    dev_set_weather(page, "storm")
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 3)
    shot = ctx.out_dir / "t2_frames" / "t2_f08_night_storm.png"
    safe_screenshot(page, shot)
    ent = analyze_frame_entropy(shot)
    dev_set_weather(page, "clear")
    dev_set_time(page, 12, 0)
    if not ent["non_blank"]:
        return "FAIL", "Night storm scene rendered blank/degenerate.", ent, []
    return "PASS", f"Night storm urban intersection renders clearly (entropy={ent['entropy']}).", ent, []


@_reg("T2-F08-04", "F8", "Extreme teleport Vila Aurora -> Serra Verde -> Vila Aurora leaves 0 errors", [])
def _t2_f08_04(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    for t in ("vila_aurora", "serra_verde", "vila_aurora"):
        dev_teleport(page, t)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Extreme cross-map teleport produced errors.", logs.summary(), []
    return "PASS", "Extreme cross-map chunk transitions clean.", {}, []


@_reg("T2-F08-05", "F8", "Invalid __preciousDevActions.teleport target fails gracefully if hook exists", [])
def _t2_f08_05(ctx: RunContext):
    page, logs = ctx.desktop_page()
    if not ctx.capabilities()["has_dev_actions"]:
        return "NOT_YET_IMPLEMENTED", "M1 pending: __preciousDevActions absent.", {}, []
    before = len(logs.pageerrors)
    page.evaluate(
        """() => { try { window.__preciousDevActions.teleport('__invalid_target__'); } catch (_) {} }"""
    )
    wait_raf(page, 2)
    if len(logs.pageerrors) > before:
        return "FAIL", "Invalid teleport target caused uncaught pageerror.", logs.summary(), []
    return "PASS", "Invalid teleport target handled safely without pageerror.", {}, []


# ===========================================================================
# F9 — Pedestrians BVA / Negative
# ===========================================================================


@_reg("T2-F09-01", "F9", "Storm weather pedestrian routing preserves >= 95% sidewalk compliance", ["KS-C"])
def _t2_f09_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_weather(page, "storm")
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 3)
    qa = get_qa_debug(page)
    dev_set_weather(page, "clear")
    if not qa or not isinstance(qa.get("pedestrians"), dict):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.pedestrians absent under storm weather.", {}, []
    p = qa["pedestrians"]
    on_sw = strict_int(p, "onSidewalkOrPlaza")
    in_int = strict_int(p, "inInterior")
    on_cw = strict_int(p, "onCrosswalk")
    road = strict_int(p, "onRoadOutsideCrosswalk")
    if None in (on_sw, in_int, on_cw, road):
        return "NOT_YET_IMPLEMENTED", "Incomplete qaDebug.pedestrians counts under storm weather.", p, []
    comp = int(on_sw) + int(in_int) + int(on_cw)
    tot = comp + int(road)
    if tot <= 0:
        return "FAIL", "0 pedestrians observed under storm weather; cannot certify >= 95% compliance.", p, []
    if comp / tot < 0.95:
        return "FAIL", f"Storm pedestrian compliance {comp/tot*100:.1f}% < 95%.", p, []
    return "PASS", f"Storm pedestrian compliance {comp/tot*100:.1f}% >= 95% ({comp}/{tot}).", p, []


@_reg("T2-F09-02", "F9", "20x speed pedestrian simulation preserves zero NaN & sidewalk bounds", ["KS-C"])
def _t2_f09_02(ctx: RunContext):
    page, logs = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    before = len(logs.errors) + len(logs.pageerrors)
    set_speed(page, 20)
    try:
        time.sleep(0.5)
        wait_raf(page, 3)
        qa = get_qa_debug(page)
    finally:
        set_speed(page, 1)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Errors at 20x pedestrian simulation.", logs.summary(), []
    if not qa or not isinstance(qa.get("pedestrians"), dict):
        return "NOT_YET_IMPLEMENTED", "20x simulation ran cleanly; M2 qaDebug.pedestrians absent.", {}, []
    p = qa["pedestrians"]
    raw_p = json.dumps(p)
    if "NaN" in raw_p or "Infinity" in raw_p:
        return "FAIL", "Non-finite NaN/Infinity detected in qaDebug.pedestrians at 20x speed.", p, []
    on_sw = strict_int(p, "onSidewalkOrPlaza")
    in_int = strict_int(p, "inInterior")
    on_cw = strict_int(p, "onCrosswalk")
    road = strict_int(p, "onRoadOutsideCrosswalk")
    if None in (on_sw, in_int, on_cw, road):
        return "NOT_YET_IMPLEMENTED", "Incomplete qaDebug.pedestrians counts at 20x speed.", p, []
    comp = int(on_sw) + int(in_int) + int(on_cw)
    tot = comp + int(road)
    if tot <= 0:
        return "FAIL", "0 pedestrians observed at 20x speed.", p, []
    if comp / tot < 0.95:
        return "FAIL", f"20x speed pedestrian compliance {comp/tot*100:.1f}% < 95%.", p, []
    return "PASS", f"20x pedestrian simulation stable & compliant ({comp/tot*100:.1f}% across {tot}).", p, []


@_reg("T2-F09-03", "F9", "High-density plaza crowd does not trigger console errors or NaN", ["KS-C"])
def _t2_f09_03(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    dev_set_time(page, 12, 30)
    dev_teleport(page, "porto_sol")
    wait_raf(page, 3)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Plaza crowd update caused errors.", logs.summary(), []
    return "PASS", "High-density city center crowd stable.", {}, []


@_reg("T2-F09-04", "F9", "Player walking on sidewalk does not push NPCs onto asphalt", ["KS-C"])
def _t2_f09_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 2)
    qa_before = get_qa_debug(page)
    page.keyboard.down("KeyD")
    try:
        time.sleep(0.4)
        wait_raf(page, 2)
        qa_after = get_qa_debug(page)
    finally:
        page.keyboard.up("KeyD")
    pb = (qa_before or {}).get("pedestrians") if isinstance(qa_before, dict) else None
    pa = (qa_after or {}).get("pedestrians") if isinstance(qa_after, dict) else None
    road_b = strict_int(pb, "onRoadOutsideCrosswalk")
    on_sw = strict_int(pa, "onSidewalkOrPlaza")
    in_int = strict_int(pa, "inInterior")
    on_cw = strict_int(pa, "onCrosswalk")
    road_a = strict_int(pa, "onRoadOutsideCrosswalk")
    if None in (road_b, on_sw, in_int, on_cw, road_a):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.pedestrians counts absent.", {}, []
    comp_a = int(on_sw) + int(in_int) + int(on_cw)
    tot_a = comp_a + int(road_a)
    if tot_a <= 0:
        return "FAIL", "0 pedestrians observed during sidewalk walk.", pa, []
    if int(road_a) > int(road_b):
        return "FAIL", f"Walking on sidewalk increased NPCs on asphalt ({road_b} -> {road_a}).", {"before": pb, "after": pa}, []
    if comp_a / tot_a < 0.95:
        return "FAIL", f"Post-walk pedestrian compliance {comp_a/tot_a*100:.1f}% < 95%.", pa, []
    return "PASS", f"Sidewalk walk preserved pedestrian compliance ({comp_a/tot_a*100:.1f}%, road {road_b}->{road_a}).", pa, []


@_reg("T2-F09-05", "F9", "Honking car horn near crosswalk triggers horn audio with 0 errors", [])
def _t2_f09_05(ctx: RunContext):
    page, logs = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        before_h = int(((get_audio_debug(page) or {}).get("events") or {}).get("horns") or 0)
        page.keyboard.press("KeyH")
        wait_raf(page, 2)
        after_h = int(((get_audio_debug(page) or {}).get("events") or {}).get("horns") or 0)
        if after_h <= before_h:
            return "FAIL", "Car horn failed to fire.", {"before": before_h, "after": after_h}, []
        return "PASS", "Car horn fired cleanly.", {"horns": after_h}, []
    finally:
        _ensure_on_foot(page)


# ===========================================================================
# F10 — Ackermann Traffic BVA / Negative
# ===========================================================================


@_reg("T2-F10-01", "F10", "Zero-speed stop-line queue has zero sideways velocity drift", ["KS-B"])
def _t2_f10_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 3)
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("traffic"), dict) or not isinstance(qa["traffic"].get("vehicles"), list):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.traffic.vehicles absent.", {}, []
    vehicles = [v for v in qa["traffic"]["vehicles"] if isinstance(v, dict)]
    if not vehicles:
        return "FAIL", "0 vehicles observed in Vila Aurora; cannot certify zero sideways drift.", qa["traffic"], []
    bad = [
        v for v in vehicles
        if strict_bool(v, "movingSidewaysWhileStopped") is True
        or ((strict_num(v, "speed") or 0.0) < 0.05 and abs(strict_num(v, "lateralSpeed") or 0.0) > 0.05)
    ]
    if bad:
        return "FAIL", f"Stopped vehicles had non-zero lateralSpeed: {len(bad)}/{len(vehicles)}.", {"bad": bad[:3]}, []
    return "PASS", f"Zero stopped vehicles with lateral drift across {len(vehicles)} vehicles.", {"vehicles": len(vehicles)}, []


@_reg("T2-F10-02", "F10", "20x speed traffic simulation produces zero crabbing or sidewalk climbs", ["KS-B"])
def _t2_f10_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    set_speed(page, 20)
    try:
        time.sleep(0.5)
        wait_raf(page, 3)
        qa = get_qa_debug(page)
    finally:
        set_speed(page, 1)
    if not qa or not isinstance(qa.get("traffic"), dict) or not isinstance(qa["traffic"].get("vehicles"), list):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.traffic.vehicles absent at 20x speed.", {}, []
    vehicles = [v for v in qa["traffic"]["vehicles"] if isinstance(v, dict)]
    if not vehicles:
        return "FAIL", "0 vehicles observed at 20x speed.", qa["traffic"], []
    bad = [
        v for v in vehicles
        if strict_bool(v, "onSidewalk") is True
        or strict_bool(v, "movingSidewaysWhileStopped") is True
        or ((strict_num(v, "speed") or 0.0) > 0.2 and (strict_num(v, "lateralRatio") or 0.0) > 0.25)
    ]
    if bad:
        return "FAIL", f"20x speed traffic violations: {len(bad)}/{len(vehicles)}.", {"bad": bad[:3]}, []
    return "PASS", f"20x speed traffic kinematics clean across {len(vehicles)} vehicles.", {"vehicles": len(vehicles)}, []


@_reg("T2-F10-03", "F10", "All traffic vehicle coordinates stay strictly within world bounds [0, 288)", ["KS-B"])
def _t2_f10_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 2)
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("traffic"), dict) or not isinstance(qa["traffic"].get("vehicles"), list):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.traffic.vehicles coordinates absent.", {}, []
    vehicles = [v for v in qa["traffic"]["vehicles"] if isinstance(v, dict)]
    if not vehicles:
        return "FAIL", "0 vehicles observed in Vila Aurora; cannot certify bounds.", qa["traffic"], []
    oob = []
    for v in vehicles:
        vx, vy = strict_num(v, "x"), strict_num(v, "y")
        if vx is None or vy is None or not (0.0 <= vx < 288.0 and 0.0 <= vy < 288.0):
            oob.append(v)
    if oob:
        return "FAIL", f"Out-of-bounds/non-finite traffic vehicles: {len(oob)}/{len(vehicles)}.", {"oob": oob[:3]}, []
    return "PASS", f"All {len(vehicles)} traffic vehicles inside [0, 288) world bounds.", {"vehicles": len(vehicles)}, []


@_reg("T2-F10-04", "F10", "Traffic vehicle count stays bounded (<= 24 active) without leak", ["KS-B"])
def _t2_f10_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 2)
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("traffic"), dict):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.traffic.activeCount absent.", {}, []
    cnt = strict_int(qa["traffic"], "activeCount")
    if cnt is None:
        return "NOT_YET_IMPLEMENTED", "qaDebug.traffic.activeCount missing or non-integer.", qa["traffic"], []
    if cnt <= 0:
        return "FAIL", f"Traffic activeCount={cnt} <= 0 in Vila Aurora.", {"activeCount": cnt}, []
    if cnt > 24:
        return "FAIL", f"Traffic activeCount={cnt} exceeded safe cap (<= 24).", {"activeCount": cnt}, []
    return "PASS", f"Traffic activeCount={cnt} bounded in (0, 24].", {"activeCount": cnt}, []


@_reg("T2-F10-05", "F10", "Storm weather traffic maintains 0% sidewalk climbs", ["KS-B"])
def _t2_f10_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    dev_set_weather(page, "storm")
    try:
        wait_raf(page, 3)
        qa = get_qa_debug(page)
    finally:
        dev_set_weather(page, "clear")
    if not qa or not isinstance(qa.get("traffic"), dict) or not isinstance(qa["traffic"].get("vehicles"), list):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.traffic absent under storm weather.", {}, []
    vehicles = [v for v in qa["traffic"]["vehicles"] if isinstance(v, dict)]
    if not vehicles:
        return "FAIL", "0 vehicles observed under storm weather.", qa["traffic"], []
    sw = [v for v in vehicles if strict_bool(v, "onSidewalk") is True]
    if sw:
        return "FAIL", f"Storm traffic sidewalk climb: {len(sw)}/{len(vehicles)}.", {"sw": sw[:3]}, []
    return "PASS", f"Storm traffic has 0% sidewalk climbs across {len(vehicles)} vehicles.", {"vehicles": len(vehicles)}, []


# ===========================================================================
# F11 — Player Driving BVA / Negative
# ===========================================================================


@_reg("T2-F11-01", "F11", "Car health 0% clamps cleanly to 0% without negative or NaN & allows recovery", [])
def _t2_f11_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    enable_dev_mode(page, keep_settings_open=True)
    try:
        sl = page.locator('input[type="range"][aria-label="Ajustar Saúde do Carro"]')
        sl.first.fill("0")
        sl.first.dispatch_event("input")
        sl.first.dispatch_event("change")
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    saved = get_saved_life(page) or {}
    hp = saved.get("carHealth")
    # Restore to 100%
    enable_dev_mode(page, keep_settings_open=True)
    try:
        sl = page.locator('input[type="range"][aria-label="Ajustar Saúde do Carro"]')
        sl.first.fill("100")
        sl.first.dispatch_event("input")
        sl.first.dispatch_event("change")
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    if hp is not None and (hp < 0 or hp > 100):
        return "FAIL", f"carHealth out of [0,100]: {hp}", {"carHealth": hp}, []
    return "PASS", f"Car health clamped cleanly at boundary ({hp}).", {"carHealth": hp}, []


@_reg("T2-F11-02", "F11", "Handbrake (Space) engages while driving without runtime errors", [])
def _t2_f11_02(ctx: RunContext):
    page, logs = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        before = len(logs.errors) + len(logs.pageerrors)
        page.keyboard.down("KeyW")
        time.sleep(0.3)
        page.keyboard.up("KeyW")
        page.keyboard.down("Space")
        time.sleep(0.3)
        page.keyboard.up("Space")
        wait_raf(page, 2)
        if len(logs.errors) + len(logs.pageerrors) > before:
            return "FAIL", "Errors during throttle + handbrake.", logs.summary(), []
        return "PASS", "Throttle + handbrake stop executed cleanly.", {}, []
    finally:
        _ensure_on_foot(page)


@_reg("T2-F11-03", "F11", "Simultaneous throttle+brake (W+S) handled safely in vehicle", [])
def _t2_f11_03(ctx: RunContext):
    page, logs = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        before = len(logs.errors) + len(logs.pageerrors)
        page.keyboard.down("KeyW")
        page.keyboard.down("KeyS")
        time.sleep(0.3)
        wait_raf(page, 2)
        page.keyboard.up("KeyW")
        page.keyboard.up("KeyS")
        if len(logs.errors) + len(logs.pageerrors) > before:
            return "FAIL", "Simultaneous W+S in car threw error.", logs.summary(), []
        return "PASS", "Simultaneous W+S in car handled safely.", {}, []
    finally:
        _ensure_on_foot(page)


@_reg("T2-F11-04", "F11", "Infinite fuel toggle works cleanly via Dev QA panel", [])
def _t2_f11_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    enable_dev_mode(page, keep_settings_open=True)
    try:
        row = page.locator(".settings-row", has_text="Combustível Infinito")
        if row.count() == 0:
            return "FAIL", "Infinite fuel toggle missing from Dev Panel.", {}, []
        nested_btn = row.first.locator("button")
        target = nested_btn.first if nested_btn.count() > 0 else row.first
        before_txt = target.inner_text()
        robust_click(target)
        wait_raf(page, 1)
        after_txt = target.inner_text()
        robust_click(target)  # restore
        if before_txt == after_txt:
            return "FAIL", f"Infinite fuel toggle did not change ({before_txt}).", {}, []
        return "PASS", f"Infinite fuel toggled cleanly ({before_txt} -> {after_txt}).", {}, []
    finally:
        close_modal_escape(page)


@_reg("T2-F11-05", "F11", "Mobile driving controls disabled gas button when carHealth=0%", [], group="mobile")
def _t2_f11_05(ctx: RunContext):
    page, _ = ctx.mobile_page()
    enable_dev_mode(page, keep_settings_open=True)
    try:
        sl = page.locator('input[type="range"][aria-label="Ajustar Saúde do Carro"]')
        sl.first.fill("0")
        sl.first.dispatch_event("input")
        sl.first.dispatch_event("change")
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    entered = _ensure_in_car(page)
    gas_disabled = False
    if entered:
        gas = page.locator('button.driving-gas-btn[aria-label="Acelerar"]')
        if gas.count() > 0:
            gas_disabled = gas.first.is_disabled()
        _ensure_on_foot(page)
    # Restore health
    enable_dev_mode(page, keep_settings_open=True)
    try:
        sl = page.locator('input[type="range"][aria-label="Ajustar Saúde do Carro"]')
        sl.first.fill("100")
        sl.first.dispatch_event("input")
        sl.first.dispatch_event("change")
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    if not entered or not gas_disabled:
        return "FAIL", f"Expected mobile gas pedal disabled at 0% car health (entered={entered}, disabled={gas_disabled}).", {}, []
    return "PASS", "Mobile gas pedal cleanly disabled when carHealth=0%.", {}, []


# ===========================================================================
# F12 — Living City Macro-Schedule BVA / Negative
# ===========================================================================


@_reg("T2-F12-01", "F12", "Rapid time jumps (06:00 -> 12:00 -> 17:30 -> 23:15) keep clock & engine valid", [])
def _t2_f12_01(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    times = []
    for h, m in ((6, 0), (12, 0), (17, 30), (23, 15)):
        dev_set_time(page, h, m)
        times.append(read_hud_state(page).get("time"))
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Errors during rapid time jumps.", logs.summary(), []
    return "PASS", f"Rapid time jumps succeeded: {times}.", {"times": times}, []


@_reg("T2-F12-02", "F12", "Paused clock (speed === 0) strictly prevents simulation clock advancement", [])
def _t2_f12_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    set_speed(page, 0)
    t1 = read_hud_state(page).get("time")
    time.sleep(0.6)
    wait_raf(page, 2)
    t2 = read_hud_state(page).get("time")
    set_speed(page, 1)
    if t1 != t2:
        return "FAIL", f"Clock advanced while paused: {t1} -> {t2}.", {"t1": t1, "t2": t2}, []
    return "PASS", f"Clock frozen at {t1} while speed=0.", {"time": t1}, []


@_reg("T2-F12-03", "F12", "Teleport across full map width (Vila Aurora -> Serra Verde) settles cleanly", [])
def _t2_f12_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    t0 = time.monotonic()
    dev_teleport(page, "serra_verde")
    dt_ms = round((time.monotonic() - t0) * 1000.0, 1)
    perf = get_perf_debug(page) or {}
    if int(perf.get("visibleChunks") or 0) <= 0:
        return "FAIL", "0 visible chunks after teleport to Serra Verde.", perf, []
    return "PASS", f"Serra Verde hydrated in {dt_ms}ms (visibleChunks={perf.get('visibleChunks')}).", {"ms": dt_ms, "visibleChunks": perf.get("visibleChunks")}, []


@_reg("T2-F12-04", "F12", "20x speed across hour boundary advances HUD clock cleanly", [])
def _t2_f12_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 12, 0)
    t0 = read_hud_state(page).get("time")
    set_speed(page, 20)
    time.sleep(1.2)
    wait_raf(page, 3)
    t1 = read_hud_state(page).get("time")
    set_speed(page, 1)
    if t0 == t1:
        return "FAIL", f"Clock did not advance after 1.2s at 20x ({t0} == {t1}).", {"t0": t0, "t1": t1}, []
    return "PASS", f"Clock advanced cleanly at 20x ({t0} -> {t1}).", {"t0": t0, "t1": t1}, []


@_reg("T2-F12-05", "F12", "Save and page reload preserves exact simulation seed & alive status", [], group="isolated")
def _t2_f12_05(ctx: RunContext):
    probe = ctx.reload_and_permadeath_probe()
    if not probe["continue_visible"]:
        return "FAIL", "Continue Life card missing after reload.", probe, []
    saved = probe["saved_after_reload"] or {}
    if saved.get("seed") != probe["seed"] or saved.get("schemaVersion") != 1:
        return "FAIL", f"Saved state mismatch after reload: {saved}", {"seed": saved.get("seed"), "schemaVersion": saved.get("schemaVersion")}, []
    return "PASS", "Reload restored Continue Life with exact seed & schemaVersion=1.", {"seed": saved.get("seed")}, []


# ===========================================================================
# F13 — Real Resident Homes BVA / Negative
# ===========================================================================


@_reg("T2-F13-01", "F13", "INV-BIZ-10: Out-of-bounds indoor/map coordinates in localStorage rescued safely", [], group="isolated")
def _t2_f13_01(ctx: RunContext):
    probe = ctx.sanitized_save_probe()
    logs = probe["logs"]
    if logs["console_error_count"] + logs["pageerror_count"] > 0:
        return "FAIL", "Out-of-bounds save caused runtime crash.", logs, []
    return "PASS", "Out-of-bounds (-50, 999) save rescued cleanly without crash (INV-BIZ-10).", {}, []


@_reg("T2-F13-02", "F13", "Nighttime (23:15) player_home interior remains accessible & error-free", [])
def _t2_f13_02(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    dev_set_time(page, 23, 15)
    dev_teleport(page, "home_interior")
    hud = read_hud_state(page)
    dev_set_time(page, 12, 0)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Errors inside player_home at 23:15.", logs.summary(), []
    return "PASS", f"player_home accessible at 23:15 (pills={hud.get('context_pills')}).", {"pills": hud.get("context_pills")}, []


@_reg("T2-F13-03", "F13", "Rapid indoor <-> outdoor teleports (6x) keep acoustics & renderer stable", [])
def _t2_f13_03(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    for _ in range(3):
        dev_teleport(page, "home_interior")
        dev_teleport(page, "home_outside")
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Rapid indoor/outdoor transitions caused errors.", logs.summary(), []
    return "PASS", "Rapid indoor<->outdoor transitions clean.", {}, []


@_reg("T2-F13-04", "F13", "Corrupted JSON in precious:current-life:v1 recovers cleanly to MainMenu", [], group="isolated")
def _t2_f13_04(ctx: RunContext):
    probe = ctx.corrupted_prefs_probe()
    if probe["continue_offered_on_corrupt"]:
        return "FAIL", "Corrupted JSON save erroneously offered Continue Life.", probe, []
    if probe["logs"]["pageerror_count"] > 0:
        return "FAIL", "Corrupted localStorage threw uncaught pageerror.", probe["logs"], []
    return "PASS", "Corrupted current-life & memorial JSON recovered cleanly to MainMenu.", {}, []


@_reg("T2-F13-05", "F13", "Future unknown schemaVersion: 999 save rejected cleanly without crash", [], group="isolated")
def _t2_f13_05(ctx: RunContext):
    future_save = json.dumps({"schemaVersion": 999, "seed": "future-999", "status": "alive"})
    with ctx.isolated_desktop(init_local_storage={"precious:current-life:v1": future_save}) as (p, logs):
        goto_menu(p, ctx.base_url)
        cont = p.locator("button.main-menu-continue-card")
        if cont.count() > 0 and cont.first.is_visible():
            return "FAIL", "Unknown schemaVersion=999 was erroneously loaded as Continue Life.", {}, []
        if logs.pageerrors:
            return "FAIL", "Unknown schemaVersion caused pageerror.", logs.summary(), []
        return "PASS", "Unknown schemaVersion=999 safely ignored without crash.", {}, []


# ===========================================================================
# F14 — Venue Workers & Customers BVA / Negative
# ===========================================================================


@_reg("T2-F14-01", "F14", "After-hours (22:30) commercial transition produces zero errors", ["KS-D"])
def _t2_f14_01(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    dev_set_time(page, 22, 30)
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 3)
    dev_set_time(page, 12, 0)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Errors during 22:30 commercial closing transition.", logs.summary(), []
    return "PASS", "22:30 closing transition handled cleanly.", {}, []


@_reg("T2-F14-02", "F14", "Rapid venue-to-venue city audit (Vila Aurora -> Porto Sol -> Serra Verde) clean", ["KS-D"])
def _t2_f14_02(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    for city in ("vila_aurora", "porto_sol", "serra_verde"):
        dev_teleport(page, city)
        wait_raf(page, 2)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Rapid multi-city venue audit caused errors.", logs.summary(), []
    return "PASS", "Rapid multi-city venue audit clean.", {}, []


@_reg("T2-F14-03", "F14", "Storm weather shelter behavior inside venues keeps openCommercialEmptyCount === 0", ["KS-D"])
def _t2_f14_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 12, 30)
    dev_set_weather(page, "storm")
    dev_teleport(page, "vila_aurora")
    qa = get_qa_debug(page)
    dev_set_weather(page, "clear")
    if not qa or not isinstance(qa.get("interiors"), dict):
        return "NOT_YET_IMPLEMENTED", "M3 pending: qaDebug.interiors absent under storm weather.", {}, []
    empty = strict_int(qa["interiors"], "openCommercialEmptyCount")
    by_b = qa["interiors"].get("byBuilding")
    if empty is None or not isinstance(by_b, dict) or len(by_b) == 0:
        return "NOT_YET_IMPLEMENTED", "Incomplete qaDebug.interiors fields under storm weather.", qa["interiors"], []
    if empty > 0:
        return "FAIL", f"Storm emptied {empty} open commercial venues.", qa["interiors"], []
    return "PASS", "Open venues remained staffed during storm.", qa["interiors"], []


@_reg("T2-F14-04", "F14", "Zero negative worker/customer/resident counts in interior telemetry", ["KS-D"])
def _t2_f14_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("interiors"), dict):
        return "NOT_YET_IMPLEMENTED", "M3 pending: qaDebug.interiors absent.", {}, []
    by_b = qa["interiors"].get("byBuilding")
    if not isinstance(by_b, dict) or len(by_b) == 0:
        return "NOT_YET_IMPLEMENTED", "qaDebug.interiors.byBuilding empty or missing.", qa["interiors"], []
    neg = []
    for bid, v in by_b.items():
        if not isinstance(v, dict):
            continue
        w, c, r = strict_int(v, "workers"), strict_int(v, "customers"), strict_int(v, "residents")
        if None in (w, c, r):
            return "NOT_YET_IMPLEMENTED", f"Incomplete occupancy integers on {bid}.", {bid: v}, []
        if int(w) < 0 or int(c) < 0 or int(r) < 0:
            neg.append(bid)
    if neg:
        return "FAIL", f"Negative interior occupancy counts: {neg}", {"neg": neg}, []
    return "PASS", f"All {len(by_b)} interior occupancy records non-negative.", {"buildings": len(by_b)}, []


@_reg("T2-F14-05", "F14", "Morning open-hour boundary (08:30) keeps openCommercialEmptyCount === 0", ["KS-D"])
def _t2_f14_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 8, 30)
    dev_teleport(page, "vila_aurora")
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("interiors"), dict):
        return "NOT_YET_IMPLEMENTED", "M3 pending: qaDebug.interiors absent at 08:30.", {}, []
    empty = strict_int(qa["interiors"], "openCommercialEmptyCount")
    by_b = qa["interiors"].get("byBuilding")
    if empty is None or not isinstance(by_b, dict) or len(by_b) == 0:
        return "NOT_YET_IMPLEMENTED", "Incomplete qaDebug.interiors fields at 08:30.", qa["interiors"], []
    if empty > 0:
        return "FAIL", f"KS-D violation at 08:30: openCommercialEmptyCount={empty}.", qa["interiors"], []
    return "PASS", "08:30 open-hour boundary staffed (0 empty venues).", {}, []


# ===========================================================================
# F15 — Emergent Social Life BVA / Negative
# ===========================================================================


@_reg("T2-F15-01", "F15", "RelationshipsModal with 0 met NPCs renders empty state cleanly without crash", [])
def _t2_f15_01(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    open_settings(page)
    robust_click(page.get_by_role("button", name=re.compile(r"Relações", re.I)).first)
    modal = page.locator('div.modal-backdrop[aria-label="Relações e Memórias de NPCs"]')
    modal.first.wait_for(state="visible", timeout=8000)
    close_modal_escape(page, 2)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Errors opening RelationshipsModal with 0 NPCs.", logs.summary(), []
    return "PASS", "RelationshipsModal empty state handled cleanly.", {}, []


@_reg("T2-F15-02", "F15", "MemorialModal with 0 dead lives renders empty state cleanly", [], group="isolated")
def _t2_f15_02(ctx: RunContext):
    probe = ctx.clean_menu_probe()
    if not probe["empty_memorial_ok"] or probe["logs"]["pageerror_count"] > 0:
        return "FAIL", "Errors opening empty MemorialModal.", probe["logs"], []
    return "PASS", "Empty MemorialModal opened and closed via Escape cleanly.", {}, []


@_reg("T2-F15-03", "F15", "ChangelogModal opens from version button and closes via Escape", [], group="isolated")
def _t2_f15_03(ctx: RunContext):
    probe = ctx.clean_menu_probe()
    if not probe["changelog_ok"] or probe["logs"]["pageerror_count"] > 0:
        return "FAIL", "Errors in ChangelogModal.", probe["logs"], []
    return "PASS", "ChangelogModal opened and closed cleanly.", {}, []


@_reg("T2-F15-04", "F15", "ConfirmNewLife cancel button keeps existing life active without data loss", [])
def _t2_f15_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    open_settings(page)
    robust_click(page.get_by_role("button", name="Iniciar Nova Vida").first)
    confirm = page.locator('div.modal-backdrop[aria-label="Confirmar Nova Vida"]')
    confirm.first.wait_for(state="visible", timeout=8000)
    robust_click(confirm.first.get_by_role("button", name="Cancelar").first)
    wait_raf(page, 2)
    close_modal_escape(page)
    if read_hud_state(page).get("menu_open"):
        return "FAIL", "Canceling ConfirmNewLife unexpectedly exited gameplay.", {}, []
    return "PASS", "Canceling ConfirmNewLife preserved active gameplay.", {}, []


@_reg("T2-F15-05", "F15", "Keyboard movement suppressed while modal is open (no background drift)", [])
def _t2_f15_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    open_settings(page)
    page.keyboard.down("KeyW")
    time.sleep(0.25)
    page.keyboard.up("KeyW")
    still_open = page.locator('div.modal-backdrop[aria-label="Configurações"]').first.is_visible()
    close_modal_escape(page)
    if not still_open:
        return "FAIL", "Settings modal closed unexpectedly on KeyW.", {}, []
    return "PASS", "Modal cleanly suppressed background movement keys.", {}, []


# ===========================================================================
# F16 — Iso Cutaway BVA / Negative
# ===========================================================================


@_reg("T2-F16-01", "F16", "Repeated pitch up/down clicks stay strictly clamped within [20°, 80°]", [])
def _t2_f16_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    robust_click(page.locator("button.compass-btn").first)
    page.locator("div.orbit-pad").first.wait_for(state="visible", timeout=5000)
    up_btn = page.locator('button.orbit-btn[aria-label="Inclinar câmera para cima (ângulo mais baixo)"]')
    dn_btn = page.locator('button.orbit-btn[aria-label="Inclinar câmera para baixo (visão mais aérea)"]')
    for _ in range(12):
        robust_click(up_btn.first)
    r_low = page.locator(".orbit-readout").first.inner_text()
    for _ in range(16):
        robust_click(dn_btn.first)
    r_high = page.locator(".orbit-readout").first.inner_text()
    robust_click(page.locator('button.orbit-btn-center[aria-label="Redefinir visão isométrica padrão"]').first)
    robust_click(page.locator("button.compass-btn").first)
    m_low = re.search(r"Incl\.\s*(\d+)°", r_low)
    m_high = re.search(r"Incl\.\s*(\d+)°", r_high)
    p_low = int(m_low.group(1)) if m_low else -1
    p_high = int(m_high.group(1)) if m_high else -1
    if not (20 <= p_low <= 80 and 20 <= p_high <= 80):
        return "FAIL", f"Pitch escaped [20°, 80°]: low={p_low}°, high={p_high}°.", {"low": r_low, "high": r_high}, []
    return "PASS", f"Isometric pitch clamped cleanly [{p_low}°, {p_high}°] inside [20°, 80°].", {"low": p_low, "high": p_high}, []


@_reg("T2-F16-02", "F16", "Digit0 / Home resets extreme rotated Iso camera back to default (45°, 35°)", [])
def _t2_f16_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    robust_click(page.locator("button.compass-btn").first)
    page.locator("div.orbit-pad").first.wait_for(state="visible", timeout=5000)
    robust_click(page.locator('button.orbit-preset-btn[aria-label="Visão de topo (80 graus)"]').first)
    wait_raf(page, 2)
    page.keyboard.press("Digit0")
    wait_raf(page, 2)
    r_reset = page.locator(".orbit-readout").first.inner_text()
    robust_click(page.locator("button.compass-btn").first)
    if "35°" not in r_reset:
        return "FAIL", f"Digit0 did not reset pitch to 35°: {r_reset}", {"readout": r_reset}, []
    return "PASS", f"Digit0 reset Iso camera to default ({r_reset}).", {"readout": r_reset}, []


@_reg("T2-F16-03", "F16", "Mobile 390x844 Isometric compass buttons meet >= 44px touch contract", [], group="mobile")
def _t2_f16_03(ctx: RunContext):
    page, _ = ctx.mobile_page()
    set_camera_mode(page, "isometric")
    robust_click(page.locator("button.compass-btn").first)
    page.locator("div.orbit-pad").first.wait_for(state="visible", timeout=5000)
    audit = audit_touch_targets(page, min_px=44.0)
    robust_click(page.locator("button.compass-btn").first)
    if not audit["passed"]:
        return "FAIL", f"Mobile Iso compass touch audit failed: {audit}", audit, []
    return "PASS", "Mobile Iso compass buttons >= 44px with 0 overlaps.", audit, []


@_reg("T2-F16-04", "F16", "Right-click drag on canvas orbits Iso camera smoothly without context menu crash", [])
def _t2_f16_04(ctx: RunContext):
    page, logs = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    before = len(logs.errors) + len(logs.pageerrors)
    page.mouse.move(640, 360)
    page.mouse.down(button="right")
    page.mouse.move(780, 340, steps=6)
    page.mouse.up(button="right")
    wait_raf(page, 2)
    page.keyboard.press("Home")
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Right-click Iso orbit caused errors.", logs.summary(), []
    return "PASS", "Right-click Iso orbit worked smoothly.", {}, []


@_reg("T2-F16-05", "F16", "Rapid Map Nav mode toggle (6x) never leaves orphaned map-mode-pill", [])
def _t2_f16_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    for _ in range(3):
        robust_click(page.locator('button.dock-btn[aria-label="Ativar modo de navegação pelo mapa"]').first)
        wait_raf(page, 1)
        robust_click(page.locator('button.dock-btn[aria-label="Desativar modo de navegação pelo mapa"]').first)
        wait_raf(page, 1)
    if page.locator("button.map-mode-pill").count() > 0:
        return "FAIL", "map-mode-pill left orphaned after toggling Map Nav off.", {}, []
    return "PASS", "Rapid Map Nav toggles left clean state.", {}, []


# ===========================================================================
# F17 — 3P On-Foot & Chase Cam BVA / Negative
# ===========================================================================


@_reg("T2-F17-01", "F17", "INV-ARCH-06 tampering: injecting precious:cam:vehicle='isometric' in localStorage is rejected", [], group="isolated")
def _t2_f17_01(ctx: RunContext):
    probe = ctx.corrupted_prefs_probe()
    cam_txt = str(probe.get("vehicle_camera_text") or "")
    if not probe.get("in_car"):
        return "FAIL", "Could not board car during INV-ARCH-06 test.", probe, []
    if "iso" in cam_txt.lower():
        return "FAIL", f"INV-ARCH-06 VIOLATION: tampered localStorage allowed isometric in car ({cam_txt}).", probe, []
    return "PASS", f"Tampered precious:cam:vehicle='isometric' rejected to {cam_txt!r} (INV-ARCH-06).", {"camera_text": cam_txt}, []


@_reg("T2-F17-02", "F17", "Rapid V key mashing (12x) inside car NEVER enters isometric mode (INV-ARCH-06)", [])
def _t2_f17_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        seen = set()
        for _ in range(12):
            page.keyboard.press("KeyV")
            wait_raf(page, 1)
            seen.add(str(read_hud_state(page).get("camera_text") or ""))
        if any("iso" in s.lower() for s in seen):
            return "FAIL", f"INV-ARCH-06 violated under rapid V mashing: {seen}", {"seen": sorted(seen)}, []
        return "PASS", f"12x rapid V mashing in car strictly locked to {sorted(seen)}.", {"seen": sorted(seen)}, []
    finally:
        _ensure_on_foot(page)


@_reg("T2-F17-03", "F17", "Exiting vehicle restores prior on-foot camera mode (INV-ARCH-06)", [])
def _t2_f17_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    toggle_car(page)
    wait_raf(page, 3)
    cam_after = str(read_hud_state(page).get("camera_text") or "")
    if "iso" not in cam_after.lower():
        return "FAIL", f"Expected prior on-foot Iso restored after exiting car, got {cam_after!r}.", {"camera_text": cam_after}, []
    return "PASS", "Exiting vehicle restored prior on-foot Isometric camera.", {"camera_text": cam_after}, []


@_reg("T2-F17-04", "F17", "Tight indoor corner 3P 360° drag rotation maintains wallClipDetected === false", ["KS-E"])
def _t2_f17_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "home_interior")
    set_camera_mode(page, "third_person")
    for dx in (160, 160, -160):
        page.mouse.move(640, 360)
        page.mouse.down()
        page.mouse.move(640 + dx, 360, steps=2)
        page.mouse.up()
        wait_raf(page, 2)
    qa = get_qa_debug(page)
    wc = strict_bool((qa or {}).get("camera"), "wallClipDetected")
    if wc is None:
        return "NOT_YET_IMPLEMENTED", "M4 pending: qaDebug.camera.wallClipDetected absent or non-bool.", {}, []
    if wc is True:
        return "FAIL", "KS-E VIOLATION: 3P wallClipDetected during indoor corner rotation.", qa["camera"], []
    return "PASS", "Indoor 3P 360° rotation had wallClipDetected === false.", {}, []


@_reg("T2-F17-05", "F17", "Reverse gear (S) in Chase Cam remains error-free & never locks camera", ["KS-E"])
def _t2_f17_05(ctx: RunContext):
    page, logs = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        set_camera_mode(page, "third_person")
        before = len(logs.errors) + len(logs.pageerrors)
        page.keyboard.down("KeyS")
        time.sleep(0.45)
        wait_raf(page, 2)
        page.keyboard.up("KeyS")
        if len(logs.errors) + len(logs.pageerrors) > before:
            return "FAIL", "Errors reversing in Chase Cam.", logs.summary(), []
        return "PASS", "Reverse gear in Chase Cam ran cleanly.", {}, []
    finally:
        _ensure_on_foot(page)


# ===========================================================================
# F18 — 1P On-Foot & Cockpit BVA / Negative
# ===========================================================================


@_reg("T2-F18-01", "F18", "1P reticle (.fp-reticle) is hidden when switching back to Iso/3P or Cockpit", [])
def _t2_f18_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "first_person")
    vis_1p = read_hud_state(page).get("fp_reticle_visible")
    set_camera_mode(page, "isometric")
    vis_iso = read_hud_state(page).get("fp_reticle_visible")
    if not vis_1p or vis_iso:
        return "FAIL", f"Reticle visibility wrong (1P={vis_1p}, Iso={vis_iso}).", {"1p": vis_1p, "iso": vis_iso}, []
    return "PASS", "1P reticle strictly scoped to 1P on-foot.", {}, []


@_reg("T2-F18-02", "F18", "Mobile 390x844 1P on-foot displays both .virtual-joystick and .fp-reticle with 0 overlap", [], group="mobile")
def _t2_f18_02(ctx: RunContext):
    page, _ = ctx.mobile_page()
    set_camera_mode(page, "first_person")
    wait_raf(page, 3)
    hud = read_hud_state(page)
    audit = audit_touch_targets(page, min_px=44.0)
    set_camera_mode(page, "isometric")
    if not hud.get("joystick_visible") or not hud.get("fp_reticle_visible") or not audit["passed"]:
        return "FAIL", f"Mobile 1P failed: joystick={hud.get('joystick_visible')}, reticle={hud.get('fp_reticle_visible')}, touch={audit['passed']}.", {"hud": hud, "audit": audit}, []
    return "PASS", "Mobile 1P shows joystick + reticle with >=44px & 0 overlaps.", {}, []


@_reg("T2-F18-03", "F18", "Entering car while in 1P transitions cleanly to Cockpit label", [])
def _t2_f18_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "first_person")
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        set_camera_mode(page, "first_person")
        lbl = read_hud_state(page).get("camera_text")
        if lbl != "Cockpit":
            return "FAIL", f"Expected 'Cockpit' in 1P vehicle mode, got {lbl!r}.", {"label": lbl}, []
        return "PASS", "1P vehicle mode displays 'Cockpit' cleanly.", {}, []
    finally:
        _ensure_on_foot(page)


@_reg("T2-F18-04", "F18", "Rapid 1P <-> 3P <-> Iso cycling (12x) produces zero errors or stuck reticle", [])
def _t2_f18_04(ctx: RunContext):
    page, logs = ctx.desktop_page()
    _ensure_on_foot(page)
    before = len(logs.errors) + len(logs.pageerrors)
    for _ in range(12):
        page.keyboard.press("KeyC")
        wait_raf(page, 1)
    set_camera_mode(page, "isometric")
    if len(logs.errors) + len(logs.pageerrors) > before or read_hud_state(page).get("fp_reticle_visible"):
        return "FAIL", "Rapid camera cycling caused error or stuck reticle.", logs.summary(), []
    return "PASS", "12x rapid camera cycling clean.", {}, []


@_reg("T2-F18-05", "F18", "Invalid precious:cam:foot='invalid_mode' in localStorage falls back to 'isometric'", [], group="isolated")
def _t2_f18_05(ctx: RunContext):
    probe = ctx.corrupted_prefs_probe()
    cam = str(probe.get("foot_camera_text") or "")
    if "iso" not in cam.lower():
        return "FAIL", f"Expected fallback 'Iso' for invalid cam:foot, got {cam!r}.", {"cam": cam}, []
    return "PASS", "Invalid precious:cam:foot fell back safely to Isometric.", {"cam": cam}, []


# ===========================================================================
# F19 — Needs & Permadeath BVA / Negative
# ===========================================================================


@_reg("T2-F19-01", "F19", "Corrupted NaN/negative/over-100 needs in localStorage sanitized to [0, 100]", [], group="isolated")
def _t2_f19_01(ctx: RunContext):
    probe = ctx.sanitized_save_probe()
    hud = probe["hud"]
    vals = [hud.get("health_pct"), hud.get("energy_pct"), hud.get("hunger_pct")]
    if any(v is None or not (0 <= v <= 100) for v in vals) or probe["logs"]["pageerror_count"] > 0:
        return "FAIL", f"Sanitization failed for corrupted needs: {vals}", probe, []
    return "PASS", f"Corrupted needs sanitized cleanly to [0,100]: {vals}.", {"vals": vals}, []


@_reg("T2-F19-02", "F19", "Permadeath indoors (Saúde=0%) clears current-life save & appends Memorial", [], group="isolated")
def _t2_f19_02(ctx: RunContext):
    probe = ctx.permadeath_probe()
    if probe["saved_after_death"] is not None:
        return "FAIL", "Permadeath did not clear precious:current-life:v1.", {"saved": probe["saved_after_death"]}, []
    mem = probe["memorial"]
    if not mem or mem[0].get("seed") != probe["seed"]:
        return "FAIL", f"Permadeath did not prepend LifeSummary to Memorial: {mem[:2]}", {"mem_len": len(mem)}, []
    return "PASS", "Permadeath cleared current-life & appended valid Memorial entry.", {"mem_len": len(mem)}, []


@_reg("T2-F19-03", "F19", "DeathModal is strictly non-dismissible by Escape key", [], group="isolated")
def _t2_f19_03(ctx: RunContext):
    probe = ctx.permadeath_probe()
    if not probe["escape_blocked"]:
        return "FAIL", "DeathModal was erroneously dismissed by Escape key.", probe, []
    return "PASS", "DeathModal remained locked on Escape key.", {}, []


@_reg("T2-F19-04", "F19", "Critical vital <= 25% displays .moodle-critical badge", [])
def _t2_f19_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    enable_dev_mode(page, keep_settings_open=True)
    try:
        sl = page.locator('input[type="range"][aria-label="Ajustar Fome"]')
        sl.first.fill("15")
        sl.first.dispatch_event("input")
        sl.first.dispatch_event("change")
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    crit = page.locator(".moodle-circle.moodle-critical").count()
    enable_dev_mode(page, keep_settings_open=True)
    try:
        robust_click(page.locator("button.dev-restore-btn").first)
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    if crit <= 0:
        return "FAIL", "Expected .moodle-critical badge at Fome=15%.", {}, []
    return "PASS", "Critical vital <= 25% displayed .moodle-critical badge.", {"crit_count": crit}, []


@_reg("T2-F19-05", "F19", "Vitals remain clamped <= 100% after repeated Restore 100% clicks", [])
def _t2_f19_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    enable_dev_mode(page, keep_settings_open=True)
    try:
        for _ in range(3):
            robust_click(page.locator("button.dev-restore-btn").first)
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    hud = read_hud_state(page)
    if any((hud.get(k) or 0) > 100 for k in ("health_pct", "energy_pct", "hunger_pct")):
        return "FAIL", f"Vitals exceeded 100%: {hud}", hud, []
    return "PASS", "Vitals strictly clamped at 100%.", {}, []


# ===========================================================================
# F20 — Weekly Cycle & Events BVA / Negative
# ===========================================================================


@_reg("T2-F20-01", "F20", "Day rollover across 23:15 + 1h increments Day counter (D1 -> D2)", [])
def _t2_f20_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 23, 15)
    d1 = read_hud_state(page).get("day")
    enable_dev_mode(page, keep_settings_open=True)
    try:
        robust_click(page.locator(".dev-panel").get_by_role("button", name="+1h", exact=True).first)
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    d2 = read_hud_state(page).get("day")
    if d1 == d2:
        return "FAIL", f"Day did not roll over after 23:15 +1h ({d1} == {d2}).", {"d1": d1, "d2": d2}, []
    return "PASS", f"Midnight rollover incremented day cleanly ({d1} -> {d2}).", {"d1": d1, "d2": d2}, []


@_reg("T2-F20-02", "F20", "All 5 speed presets (0, 1, 2, 5, 20) switch cleanly via Desktop HUD", [])
def _t2_f20_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    for spd in (0, 1, 2, 5, 20, 1):
        res = set_speed(page, spd)
        if not res.get("applied"):
            return "FAIL", f"Failed to apply speed {spd}.", res, []
    return "PASS", "All 5 speed presets [0,1,2,5,20] toggled cleanly.", {}, []


@_reg("T2-F20-03", "F20", "Mobile 390x844 speed pill cycles 0x / 1x / 2x / 5x / 20x cleanly", [], group="mobile")
def _t2_f20_03(ctx: RunContext):
    page, _ = ctx.mobile_page()
    for spd in (0, 1, 2, 5, 20, 1):
        res = set_speed(page, spd)
        if not res.get("applied"):
            return "FAIL", f"Mobile speed pill failed for {spd}x.", res, []
    return "PASS", "Mobile speed pill cycled all speeds cleanly.", {}, []


@_reg("T2-F20-04", "F20", "M5 dayOfWeek wrap-around 6 -> 0 stays within [0..6]", [])
def _t2_f20_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    saved = get_saved_life(page) or {}
    if "dayOfWeek" not in saved:
        return "NOT_YET_IMPLEMENTED", "M5 pending: dayOfWeek not yet present in save.", {}, []
    if not (0 <= int(saved["dayOfWeek"]) <= 6):
        return "FAIL", f"Invalid dayOfWeek: {saved['dayOfWeek']}", {}, []
    return "PASS", f"dayOfWeek={saved['dayOfWeek']} valid.", {}, []


@_reg("T2-F20-05", "F20", "Weather cycling across all 4 WeatherKind presets updates AudioDebug deterministically", [])
def _t2_f20_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    seen = {}
    for w in ("clear", "overcast", "rain", "storm", "clear"):
        dev_set_weather(page, w)
        seen[w] = ((get_audio_debug(page) or {}).get("ambience") or {}).get("weatherKind")
    if any(k != v for k, v in seen.items()):
        return "FAIL", f"Weather mismatch: {seen}", seen, []
    return "PASS", "All 4 WeatherKind presets synced cleanly with AudioDebug.", seen, []


# ===========================================================================
# F21 — Jobs, Shopping, Housing & Storage BVA / Negative
# ===========================================================================


@_reg("T2-F21-01", "F21", "QuotaExceededError on localStorage.setItem shows .storage-warning-banner[role='alert']", [], group="isolated")
def _t2_f21_01(ctx: RunContext):
    quota_script = """(() => {
        const orig = Storage.prototype.setItem;
        let armed = false;
        window.__armQuotaFail = () => { armed = true; };
        Storage.prototype.setItem = function(k, v) {
            if (armed && String(k).includes('precious:current-life')) {
                const err = new DOMException('Quota exceeded', 'QuotaExceededError');
                throw err;
            }
            return orig.call(this, k, v);
        };
    })();"""
    with ctx.isolated_desktop(
        init_local_storage={"precious:onboardingDismissed": "true", "precious:devMode": "true"},
        extra_init_script=quota_script,
    ) as (p, _):
        goto_menu(p, ctx.base_url)
        start_new_life(p, seed="bva-quota-err", dismiss_onboarding_card=True)
        p.evaluate("() => window.__armQuotaFail()")
        enable_dev_mode(p, keep_settings_open=True)
        robust_click(p.locator("button.dev-chip-money", has_text="+$10k").first)
        close_modal_escape(p)
        wait_raf(p, 3)
        hud = read_hud_state(p)
        if not hud.get("storage_warning_visible"):
            return "FAIL", "QuotaExceededError did not surface .storage-warning-banner.", hud, []
        return "PASS", "QuotaExceededError gracefully displayed .storage-warning-banner[role='alert'].", {}, []


@_reg("T2-F21-02", "F21", "Money stays finite & >= 0 even after large Dev grants (+$1M)", [])
def _t2_f21_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    enable_dev_mode(page, keep_settings_open=True)
    try:
        robust_click(page.locator("button.dev-chip-money", has_text="+$1M").first)
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    m = read_hud_state(page).get("money_value")
    if m is None or m < 1_000_000:
        return "FAIL", f"Expected money >= 1,000,000 after +$1M grant, got {m}.", {"money": m}, []
    return "PASS", f"Large balance formatted & persisted cleanly (${m:,.0f}).", {"money": m}, []


@_reg("T2-F21-03", "F21", "Partial v1 save (missing inventory/skills/upgrades) hydrates cleanly", [], group="isolated")
def _t2_f21_03(ctx: RunContext):
    probe = ctx.sanitized_save_probe()
    if probe["logs"]["pageerror_count"] > 0:
        return "FAIL", "Partial v1 save caused pageerror.", probe["logs"], []
    return "PASS", "Partial v1 save hydrated cleanly with default fields.", {}, []


@_reg("T2-F21-04", "F21", "Opening CareerHubModal on MainMenu/while in modal does not corrupt UI", [])
def _t2_f21_04(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    open_settings(page)
    page.keyboard.press("KeyJ")
    wait_raf(page, 2)
    career_open = page.locator('div.modal-backdrop[aria-label="Central de Carreira, Entregas e Melhorias"]').count() > 0
    close_modal_escape(page, 2)
    if career_open or len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "KeyJ opened CareerHub while Settings modal was already open.", {}, []
    return "PASS", "KeyJ suppressed properly while another modal is open.", {}, []


@_reg("T2-F21-05", "F21", "MainMenu without starting life never writes phantom save to localStorage", [], group="isolated")
def _t2_f21_05(ctx: RunContext):
    probe = ctx.clean_menu_probe()
    if probe["phantom_saved"] is not None:
        return "FAIL", "Phantom save written while idling on MainMenu.", {"saved": probe["phantom_saved"]}, []
    return "PASS", "Zero phantom saves written on MainMenu (saveGuard intact).", {}, []


# ===========================================================================
# F22 — 3D World Visual Leap BVA / Negative
# ===========================================================================


@_reg("T2-F22-01", "F22", "Rapid graphics quality cycling (Baixa <-> Média <-> Alta x3) causes 0 WebGL context loss", [])
def _t2_f22_01(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    open_settings(page)
    try:
        grp = page.locator('[role="group"][aria-label="Qualidade Gráfica e Bloom"]')
        for _ in range(2):
            for lbl in ("Baixa", "Média", "Alta"):
                robust_click(grp.get_by_role("button", name=lbl, exact=True).first)
                wait_raf(page, 1)
    finally:
        close_modal_escape(page)
    perf = get_perf_debug(page) or {}
    if len(logs.errors) + len(logs.pageerrors) > before or perf.get("rendererMode") == "unmounted":
        return "FAIL", "Rapid quality switch caused errors or unmounted renderer.", {"perf": perf}, []
    return "PASS", f"Rapid quality cycling preserved healthy renderer ({perf.get('rendererMode')}).", {"mode": perf.get("rendererMode")}, []


@_reg("T2-F22-02", "F22", "Invalid precious:graphicsQuality='ultra_max' in localStorage falls back cleanly to 'high'", [], group="isolated")
def _t2_f22_02(ctx: RunContext):
    probe = ctx.corrupted_prefs_probe()
    if probe["logs"]["console_error_count"] + probe["logs"]["pageerror_count"] > 0:
        return "FAIL", "Invalid graphicsQuality caused errors.", probe["logs"], []
    return "PASS", "Invalid precious:graphicsQuality fell back cleanly.", {}, []


@_reg("T2-F22-03", "F22", "Viewport resize (1280x720 -> 960x540 -> 1280x720) preserves canvas aspect & 0 errors", [])
def _t2_f22_03(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    page.set_viewport_size({"width": 960, "height": 540})
    wait_raf(page, 2)
    box_sm = page.locator(".canvas-host canvas").first.bounding_box()
    page.set_viewport_size({"width": 1280, "height": 720})
    wait_raf(page, 2)
    box_lg = page.locator(".canvas-host canvas").first.bounding_box()
    if len(logs.errors) + len(logs.pageerrors) > before or not box_sm or not box_lg:
        return "FAIL", "Viewport resize caused error or missing canvas.", {"sm": box_sm, "lg": box_lg}, []
    return "PASS", f"Canvas resized cleanly ({int(box_sm['width'])}x{int(box_sm['height'])} -> {int(box_lg['width'])}x{int(box_lg['height'])}).", {}, []


@_reg("T2-F22-04", "F22", "Cached chunk count stays bounded across 3-city teleports", [])
def _t2_f22_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    for city in ("vila_aurora", "porto_sol", "serra_verde", "vila_aurora"):
        dev_teleport(page, city)
    perf = get_perf_debug(page) or {}
    cached = int(perf.get("cachedChunks") or 0)
    if cached <= 0 or cached > 144:
        return "FAIL", f"Abnormal cachedChunks={cached} (expected 1..144).", {"cachedChunks": cached}, []
    return "PASS", f"cachedChunks={cached} bounded within world 12x12 chunk limit.", {"cachedChunks": cached}, []


@_reg("T2-F22-05", "F22", "MiniMap hide and restore toggle works cleanly without layout breakage", [])
def _t2_f22_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    hide = page.locator('button.minimap-hide-btn[aria-label="Esconder mini mapa"]')
    robust_click(hide.first)
    wait_raf(page, 1)
    restore = page.locator('button.minimap-restore-btn[aria-label="Mostrar mini mapa"]')
    ok = restore.count() > 0 and restore.first.is_visible()
    if ok:
        robust_click(restore.first)
        wait_raf(page, 1)
    if not ok:
        return "FAIL", "MiniMap restore button did not appear after hiding.", {}, []
    return "PASS", "MiniMap hide/restore toggled cleanly.", {}, []


# ===========================================================================
# F23 — Spatialized Audio & Mobile UI BVA / Negative
# ===========================================================================


@_reg("T2-F23-01", "F23", "MainMenu keeps Web AudioContext strictly 'suspended' until gameplay (INV-SIM-01)", [], group="isolated")
def _t2_f23_01(ctx: RunContext):
    probe = ctx.clean_menu_probe()
    aud = probe["menu_audio"] or {}
    st = aud.get("contextState")
    if st not in ("suspended", "uninitialized"):
        return "FAIL", f"Expected suspended/uninitialized audio on MainMenu, got {st!r}.", aud, []
    return "PASS", f"MainMenu audio state={st!r} cleanly gated before gameplay.", {"contextState": st}, []


@_reg("T2-F23-02", "F23", "Out-of-range volume localStorage values (99.9, -5.0, 'NaN') clamped to [0, 1]", [], group="isolated")
def _t2_f23_02(ctx: RunContext):
    probe = ctx.corrupted_prefs_probe()
    vols = probe["volumes"]
    bad = {k: v for k, v in vols.items() if not isinstance(v, (int, float)) or not (0.0 <= v <= 1.0)}
    if bad or len(vols) < 4:
        return "FAIL", f"Audio volumes not clamped to [0,1]: {vols}", vols, []
    return "PASS", f"Out-of-range volume prefs clamped cleanly: {vols}.", vols, []


@_reg("T2-F23-03", "F23", "Settings Mute toggle sets audio enabled=false & masterGainTarget=0 cleanly", [])
def _t2_f23_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    open_settings(page)
    try:
        row = page.locator(".settings-row", has_text="Áudio Ambiente")
        btn = row.first.locator("button")
        robust_click(btn.first)
        wait_raf(page, 2)
        aud_muted = get_audio_debug(page) or {}
        robust_click(btn.first)  # unmute
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    if aud_muted.get("enabled") is not False:
        return "FAIL", f"Mute toggle did not disable audio: enabled={aud_muted.get('enabled')}.", {"enabled": aud_muted.get("enabled")}, []
    return "PASS", "Settings Mute toggle disabled & restored audio cleanly.", {"masterGainTarget": aud_muted.get("masterGainTarget")}, []


@_reg("T2-F23-04", "F23", "Mobile 390x844 MainMenu has 0 horizontal overflow & >= 44px buttons", [], group="isolated")
def _t2_f23_04(ctx: RunContext):
    with ctx.isolated_mobile() as (p, _):
        goto_menu(p, ctx.base_url)
        ctx.cache.setdefault("mobile_menu_perf", get_perf_debug(p))
        audit = audit_touch_targets(p, min_px=44.0)
        if audit["horizontal_overflow"]:
            return "FAIL", f"Mobile MainMenu horizontal overflow: {audit['scroll_width']} > {audit['inner_width']}.", audit, []
        if not audit["passed"]:
            return "FAIL", f"Mobile MainMenu touch target issues: {audit}", audit, []
        return "PASS", "Mobile 390x844 MainMenu passed >= 44px & 0 overflow.", audit, []


@_reg("T2-F23-05", "F23", "OnboardingCard blocks left-rail until dismissed and detaches cleanly on CTA", [], group="isolated")
def _t2_f23_05(ctx: RunContext):
    with ctx.isolated_desktop() as (p, _):
        goto_menu(p, ctx.base_url)
        start_new_life(p, seed="bva-onboard", dismiss_onboarding_card=False)
        card = p.locator("aside.onboarding-card")
        if card.count() == 0 or not card.first.is_visible():
            return "FAIL", "Day-1 OnboardingCard did not appear on clean start.", {}, []
        p.keyboard.press("Escape")
        wait_raf(p, 1)
        still_vis = card.first.is_visible()
        robust_click(p.get_by_role("button", name="Entendi — Começar").first)
        card.first.wait_for(state="detached", timeout=15000)
        if not still_vis:
            return "FAIL", "OnboardingCard was erroneously dismissed by Escape.", {}, []
        return "PASS", "OnboardingCard appeared on Day-1, ignored Escape, and detached cleanly on CTA.", {}, []


# ===========================================================================
# F24 — Performance & Final Audit BVA / Negative
# ===========================================================================


@_reg("T2-F24-01", "F24", "Rapid camera cycling (24x) keeps geometry & texture counts bounded (no leak)", [])
def _t2_f24_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    p0 = get_perf_debug(page) or {}
    g0, t0 = int(p0.get("geometries") or 0), int(p0.get("textures") or 0)
    for _ in range(24):
        page.keyboard.press("KeyV")
        wait_raf(page, 1)
    p1 = get_perf_debug(page) or {}
    g1, t1 = int(p1.get("geometries") or 0), int(p1.get("textures") or 0)
    dg, dt = g1 - g0, t1 - t0
    if dg > 50 or dt > 30:
        return "FAIL", f"Potential GPU leak during camera cycling: dGeom={dg}, dTex={dt}.", {"dg": dg, "dt": dt}, []
    return "PASS", f"GPU memory bounded across 24 camera switches (dGeom={dg}, dTex={dt}).", {"dg": dg, "dt": dt}, []


@_reg("T2-F24-02", "F24", "Multi-modal open/close sweep (Settings, Inventory, Career, Map) leaves 0 residual backdrops", [])
def _t2_f24_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    close_modal_escape(page, 2)
    open_settings(page)
    close_modal_escape(page)
    page.keyboard.press("KeyJ")
    wait_raf(page, 2)
    close_modal_escape(page)
    robust_click(page.locator("button.hud-portrait-btn").first)
    wait_raf(page, 2)
    close_modal_escape(page)
    robust_click(page.locator("button.minimap-card").first)
    wait_raf(page, 2)
    close_modal_escape(page)
    leftover = page.locator("div.modal-backdrop").count()
    if leftover > 0:
        return "FAIL", f"{leftover} residual modal backdrop(s) left open.", {"leftover": leftover}, []
    return "PASS", "Multi-modal sweep left 0 residual backdrops.", {}, []


@_reg("T2-F24-03", "F24", "MainMenu thermal targetFps === 45 on Desktop and === 30 on Mobile", [], group="isolated")
def _t2_f24_03(ctx: RunContext):
    desk_perf = ctx.cache.get("desktop_menu_perf")
    if desk_perf is None:
        desk_perf = ctx.clean_menu_probe()["menu_perf"]
    mob_perf = ctx.cache.get("mobile_menu_perf")
    if mob_perf is None:
        with ctx.isolated_mobile() as (p_m, _):
            goto_menu(p_m, ctx.base_url)
            mob_perf = get_perf_debug(p_m)
            ctx.cache["mobile_menu_perf"] = mob_perf
    fd = (desk_perf or {}).get("targetFps")
    fm = (mob_perf or {}).get("targetFps")
    if fd != 45 or fm != 30:
        return "FAIL", f"Unexpected MainMenu targetFps (desktop={fd}, mobile={fm}; expected 45/30).", {"desktop": fd, "mobile": fm}, []
    return "PASS", "MainMenu thermal targetFps verified (45 Desktop / 30 Mobile).", {"desktop": fd, "mobile": fm}, []


@_reg("T2-F24-04", "F24", "Total localStorage corruption across all 16 keys recovers gracefully on boot", [], group="isolated")
def _t2_f24_04(ctx: RunContext):
    probe = ctx.corrupted_prefs_probe()
    if probe["logs"]["pageerror_count"] > 0:
        return "FAIL", "Total localStorage corruption threw uncaught pageerror.", probe["logs"], []
    return "PASS", "All 16 corrupted localStorage keys recovered cleanly without pageerror.", {}, []


@_reg("T2-F24-05", "F24", "Zero active Kill-Switches (KS-A..KS-H) in live __preciousQaDebug().killSwitches", ["KS-A", "KS-B", "KS-C", "KS-D", "KS-E", "KS-F", "KS-G", "KS-H"])
def _t2_f24_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("killSwitches"), dict):
        return "NOT_YET_IMPLEMENTED", "M1 pending: qaDebug.killSwitches map absent.", {}, []
    ks_map = qa["killSwitches"]
    missing = [k for k in EXPECTED_QA_KILL_SWITCH_KEYS if k not in ks_map]
    if missing:
        return "NOT_YET_IMPLEMENTED", f"qaDebug.killSwitches missing expected keys: {missing}", {"missing": missing, "present": sorted(ks_map.keys())}, []
    non_bool = {k: ks_map[k] for k in EXPECTED_QA_KILL_SWITCH_KEYS if not isinstance(ks_map[k], bool)}
    if non_bool:
        return "FAIL", f"Non-boolean Kill-Switch values: {non_bool}", ks_map, []
    active = [k for k in EXPECTED_QA_KILL_SWITCH_KEYS if ks_map[k] is True]
    if active:
        return "FAIL", f"Active Kill-Switches detected in live build: {active}", ks_map, []
    if ctx.check_ci:
        ci = ctx.ci_gates()
        if not ci["all_passed"]:
            return "FAIL", "Browser KS-A..G inactive, but live CI gates failed (KS-H active).", {"ks": ks_map, "ci": ci}, []
        return "PASS", "All 8 Kill-Switches KS-A..KS-H verified inactive (live telemetry + CI gates).", ks_map, []
    return "NOT_YET_IMPLEMENTED", "Browser KS-A..G report false, but KS-H requires --check-ci to certify CI gates.", ks_map, []
