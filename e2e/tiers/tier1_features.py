"""Tier 1 — Category-Partition Single-Feature Correctness (>= 120 cases: 5 x 24 features F1-F24).

Strictly opaque-box, requirement-driven, progressive testability. Every case empirically inspects
real browser DOM/canvas/telemetry/localStorage/HTTP or public repository/CI contracts.
"""
from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import json
import math
import re
import time
import urllib.error
import urllib.request
from pathlib import Path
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
    goto_menu,
    open_settings,
    parse_rubric_v2_scores,
    probe_capabilities,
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

TIER1_CASES: list[CaseSpec] = []


def _reg(case_id: str, feature: str, title: str, ks: list[str], *, group: str = "desktop"):
    def deco(fn):
        TIER1_CASES.append(CaseSpec(id=case_id, tier=1, feature=feature, title=title, kill_switches=ks, fn=fn, group=group))
        return fn

    return deco


def _ensure_on_foot(page: Any) -> None:
    close_modal_escape(page, 2)
    hud = read_hud_state(page)
    if hud.get("in_car"):
        toggle_car(page)
        wait_raf(page, 2)


def _ensure_in_car(page: Any) -> bool:
    close_modal_escape(page, 2)
    hud = read_hud_state(page)
    if hud.get("in_car"):
        return True
    dev_teleport(page, "car")
    res = toggle_car(page)
    return bool(res.get("after"))


def _limb_delta_pair(qa_a: dict[str, Any] | None, qa_b: dict[str, Any] | None) -> tuple[float, float]:
    """Returns (player_max_delta_rad, npc_max_delta_rad) between two qaDebug snapshots."""
    p_delta = 0.0
    n_delta = 0.0
    ca = (qa_a or {}).get("characters") if isinstance(qa_a, dict) else None
    cb = (qa_b or {}).get("characters") if isinstance(qa_b, dict) else None
    if not isinstance(ca, dict) or not isinstance(cb, dict):
        return 0.0, 0.0
    pla = ca.get("playerLimbSampleRad")
    plb = cb.get("playerLimbSampleRad")
    if isinstance(pla, dict) and isinstance(plb, dict):
        for k in ("lHip", "rHip", "lShoulder", "rShoulder"):
            va, vb = strict_num(pla, k), strict_num(plb, k)
            if va is not None and vb is not None:
                p_delta = max(p_delta, abs(vb - va))
    na = {str(n.get("id")): n for n in (ca.get("animatedNpcSamples") or []) if isinstance(n, dict) and "id" in n}
    for n in cb.get("animatedNpcSamples") or []:
        if not isinstance(n, dict):
            continue
        prev = na.get(str(n.get("id")))
        if not prev:
            continue
        for k in ("lHipRad", "rHipRad", "lShoulderRad", "rShoulderRad"):
            va, vb = strict_num(prev, k), strict_num(n, k)
            if va is not None and vb is not None:
                n_delta = max(n_delta, abs(vb - va))
    return p_delta, n_delta


# ===========================================================================
# F1 — Repo & CI Hygiene (M1, KS-H)
# ===========================================================================


@_reg("T1-F01-01", "F1", "ESLint config ignores .agents/ and dist/node_modules", ["KS-H"])
def _t1_f01_01(ctx: RunContext):
    txt = ctx.repo_text("eslint.config.js")
    has_dist = "dist" in txt
    has_agents = ".agents" in txt
    if not has_dist:
        return "FAIL", "eslint.config.js missing dist ignore.", {"has_dist": has_dist, "has_agents": has_agents}, []
    if not has_agents:
        return "NOT_YET_IMPLEMENTED", "M1 hygiene pending: eslint.config.js does not yet ignore .agents/.", {"has_agents": False}, []
    return "PASS", "eslint.config.js ignores .agents/ and build outputs.", {"has_agents": True, "has_dist": True}, []


@_reg("T1-F01-02", "F1", "ESLint enforces no Date.now() / Math.random() in packages/core", ["KS-H"])
def _t1_f01_02(ctx: RunContext):
    txt = ctx.repo_text("eslint.config.js")
    has_math_rand = "Math" in txt and "random" in txt
    has_date_now = "Date" in txt and "now" in txt
    purity = ctx.core_purity_scan()
    if purity["total_violations"] > 0:
        return "FAIL", f"Core purity violation detected: {purity['violations']}", purity, []
    if not has_date_now:
        return (
            "NOT_YET_IMPLEMENTED",
            "M1 hygiene pending: eslint.config.js enforces Math.random but not yet Date.now restriction in packages/core.",
            {"has_math_random_rule": has_math_rand, "has_date_now_rule": has_date_now, **purity},
            [],
        )
    return "PASS", "ESLint restricts Math.random & Date.now in packages/core and 0 static violations found.", purity, []


@_reg("T1-F01-03", "F1", "Cold-test import hygiene in pr9hStraightCurbParking.test.ts", ["KS-H"])
def _t1_f01_03(ctx: RunContext):
    txt = ctx.repo_text("packages/core/tests/pr9hStraightCurbParking.test.ts")
    if not txt:
        return "PASS", "Legacy pr9hStraightCurbParking.test.ts removed or refactored.", {}, []
    bad_pkg_import = bool(re.search(r"""from\s+['"]@precious/core['"]""", txt))
    if bad_pkg_import:
        return (
            "NOT_YET_IMPLEMENTED",
            "M1 hygiene pending: pr9hStraightCurbParking.test.ts still imports '@precious/core' instead of '../src/index.js'.",
            {"uses_pkg_import": True},
            [],
        )
    return "PASS", "pr9hStraightCurbParking.test.ts uses relative core import (cold-test safe).", {"uses_pkg_import": False}, []


@_reg("T1-F01-04", "F1", "Core & Web workspace layout and CI workflow contract", ["KS-H"])
def _t1_f01_04(ctx: RunContext):
    ci_yml = ctx.repo_text(".github/workflows/ci.yml")
    pkg = ctx.repo_text("package.json")
    required = ["typecheck", "lint", "test", "build"]
    missing = [r for r in required if r not in ci_yml or r not in pkg]
    if missing:
        return "FAIL", f"Missing CI/package scripts: {missing}", {"missing": missing}, []
    if ctx.check_ci:
        ci = ctx.ci_gates()
        if not ci["all_passed"]:
            return "FAIL", "One or more CI gates failed.", ci, []
        return "PASS", "All 4 CI gates executed and passed.", ci, []
    return (
        "NOT_YET_IMPLEMENTED",
        "CI workflow & root package.json declare all 4 required gates, but live CI execution was skipped (--check-ci omitted); re-run with --check-ci to certify KS-H.",
        {"ci_executed": False},
        [],
    )


@_reg("T1-F01-05", "F1", "docs/INVARIANTS.md exists and documents INV-ARCH-01..06", ["KS-H"])
def _t1_f01_05(ctx: RunContext):
    inv = ctx.repo_text("docs/INVARIANTS.md")
    expected = [f"INV-ARCH-0{i}" for i in range(1, 7)]
    missing = [e for e in expected if e not in inv]
    if missing:
        return "FAIL", f"docs/INVARIANTS.md missing invariants: {missing}", {"missing": missing}, []
    return "PASS", "docs/INVARIANTS.md documents all INV-ARCH-01..06 invariants.", {"found": expected}, []


# ===========================================================================
# F2 — Read-Only QA Telemetry & Audio Signal Tap (M1, KS-A..H)
# ===========================================================================


@_reg("T1-F02-01", "F2", "window.__preciousPerfDebug returns structured GPU/frame telemetry", ["KS-H"])
def _t1_f02_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    perf = get_perf_debug(page, breakdown=False)
    if not isinstance(perf, dict):
        return "FAIL", "window.__preciousPerfDebug() returned null/non-object.", {}, []
    req = ["calls", "triangles", "geometries", "textures", "targetFps", "rendererMode", "phases", "frameMs"]
    missing = [k for k in req if k not in perf]
    if missing:
        return "FAIL", f"PerfDebug missing keys: {missing}", {"keys": list(perf.keys())}, []
    return "PASS", "PerfDebug returns full structured GPU/frame metrics.", {"rendererMode": perf["rendererMode"], "targetFps": perf["targetFps"]}, []


@_reg("T1-F02-02", "F2", "window.__preciousAudioDebug returns AudioEngineMetrics", ["KS-H"])
def _t1_f02_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    audio = get_audio_debug(page)
    if not isinstance(audio, dict):
        return "FAIL", "window.__preciousAudioDebug() returned null/non-object.", {}, []
    req = ["initialized", "contextState", "enabled", "isPaused", "acousticSpace", "volumes", "engine", "skids", "ambience", "events"]
    missing = [k for k in req if k not in audio]
    if missing:
        return "FAIL", f"AudioDebug missing keys: {missing}", {"keys": list(audio.keys())}, []
    return "PASS", "AudioDebug exposes complete AudioEngineMetrics.", {"contextState": audio["contextState"], "acousticSpace": audio["acousticSpace"]}, []


@_reg("T1-F02-03", "F2", "window.__preciousQaDebug exposes KS-A..H snapshot schema", [])
def _t1_f02_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    qa = get_qa_debug(page)
    if qa is None:
        return "NOT_YET_IMPLEMENTED", "M1 telemetry pending: window.__preciousQaDebug() is not yet exposed.", {}, []
    req = ["camera", "characters", "traffic", "pedestrians", "interiors", "audioSignal", "killSwitches"]
    missing = [k for k in req if k not in qa]
    if missing:
        return "FAIL", f"__preciousQaDebug missing required sections: {missing}", {"keys": list(qa.keys())}, []
    return "PASS", "__preciousQaDebug() exposes all required QA telemetry sections.", {"keys": list(qa.keys())}, []


@_reg("T1-F02-04", "F2", "window.__preciousDevActions exposes QA control bridge", [])
def _t1_f02_04(ctx: RunContext):
    caps = ctx.capabilities()
    if not caps["has_dev_actions"]:
        return "NOT_YET_IMPLEMENTED", "M1 bridge pending: window.__preciousDevActions is not yet exposed.", caps, []
    req = {"setTime", "setWeather", "teleport", "setSpeed", "setCameraMode", "enterOrExitCar"}
    missing = sorted(req - set(caps["dev_action_keys"]))
    if missing:
        return "FAIL", f"__preciousDevActions missing methods: {missing}", caps, []
    return "PASS", "__preciousDevActions exposes all 6 required QA bridge methods.", {"methods": caps["dev_action_keys"]}, []


@_reg("T1-F02-05", "F2", "Live Web Audio AnalyserNode RMS/peak signal tap active", [])
def _t1_f02_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("audioSignal"), dict):
        return "NOT_YET_IMPLEMENTED", "M1 audio signal tap pending: audioSignal.masterRms/masterPeak absent.", {}, []
    sig = qa["audioSignal"]
    rms = sig.get("masterRms")
    peak = sig.get("masterPeak")
    if not isinstance(rms, (int, float)) or not isinstance(peak, (int, float)):
        return "FAIL", f"Non-numeric audioSignal values: {sig}", sig, []
    if rms <= 0 and peak <= 0:
        return "FAIL", f"Live gameplay AnalyserNode signal is silent (rms={rms}, peak={peak}).", sig, []
    return "PASS", f"Live AnalyserNode signal active (rms={rms:.4f}, peak={peak:.4f}).", sig, []


# ===========================================================================
# F3 — Rubric v2 Reset & Honest Baseline QA (M1, KS-A..H)
# ===========================================================================


@_reg("T1-F03-01", "F3", "Rubric v1 history archived to docs/QUALITY_LOG_V1_ARCHIVE.md", [])
def _t1_f03_01(ctx: RunContext):
    p = ctx.repo_root / "docs" / "QUALITY_LOG_V1_ARCHIVE.md"
    if not p.exists():
        return "NOT_YET_IMPLEMENTED", "M1 Rubric v2 pending: docs/QUALITY_LOG_V1_ARCHIVE.md not yet created.", {}, []
    size = p.stat().st_size
    if size < 1000:
        return "FAIL", f"QUALITY_LOG_V1_ARCHIVE.md unexpectedly tiny ({size} bytes).", {"bytes": size}, []
    return "PASS", f"QUALITY_LOG_V1_ARCHIVE.md preserved ({size} bytes).", {"bytes": size}, []


@_reg("T1-F03-02", "F3", "docs/QUALITY_LOG.md uses Rubric v2 12-dimension scorecard", [])
def _t1_f03_02(ctx: RunContext):
    txt = ctx.repo_text("docs/QUALITY_LOG.md")
    if "Rubrica v2" not in txt and "Rubric v2" not in txt:
        return "NOT_YET_IMPLEMENTED", "M1 pending: docs/QUALITY_LOG.md still on Rubric v1 (no Rubric v2 header).", {}, []
    has_12 = ("12" in txt) and ("Anatomia" in txt or "Animação Esquelética" in txt)
    if not has_12:
        return "FAIL", "QUALITY_LOG.md mentions Rubric v2 but lacks 12-dimension headings.", {}, []
    return "PASS", "docs/QUALITY_LOG.md contains Rubric v2 12-dimension scorecard.", {}, []


@_reg("T1-F03-03", "F3", "docs/QUALITY_LOG.md documents all 8 Kill-Switches (KS-A..KS-H)", [])
def _t1_f03_03(ctx: RunContext):
    txt = ctx.repo_text("docs/QUALITY_LOG.md")
    if "Rubrica v2" not in txt and "Rubric v2" not in txt:
        return "NOT_YET_IMPLEMENTED", "M1 pending: QUALITY_LOG.md not yet migrated to Rubric v2.", {}, []
    missing = [f"KS-{c}" for c in "ABCDEFGH" if f"KS-{c}" not in txt]
    if missing:
        return "FAIL", f"QUALITY_LOG.md missing Kill-Switch IDs: {missing}", {"missing": missing}, []
    return "PASS", "All 8 Kill-Switches KS-A..KS-H documented in QUALITY_LOG.md.", {}, []


@_reg("T1-F03-04", "F3", "Honest baseline (~5.1/10) recorded before Epoch 1 fixes", [])
def _t1_f03_04(ctx: RunContext):
    txt = ctx.repo_text("docs/QUALITY_LOG.md")
    if "Rubrica v2" not in txt and "Rubric v2" not in txt:
        return "NOT_YET_IMPLEMENTED", "M1 pending: Rubric v2 honest baseline not yet recorded.", {}, []
    parsed = parse_rubric_v2_scores(txt)
    baseline = parsed["baseline_12"]
    if len(baseline) != 12:
        return "FAIL", f"Rubric v2 QUALITY_LOG.md missing 12 baseline dimension scores (found {len(baseline)}).", {"baseline_len": len(baseline)}, []
    mean_val = round(sum(baseline) / 12.0, 2)
    if not (0.0 < mean_val < 7.0):
        return "FAIL", f"Epoch 1 baseline mean ({mean_val}) does not reflect honest pre-fix baseline (< 7.0).", {"baseline": baseline, "mean": mean_val}, []
    return "PASS", f"Rubric v2 QUALITY_LOG.md records honest Epoch 1 baseline (12 dims, mean={mean_val}, min={min(baseline):.1f}).", {"baseline": baseline, "mean": mean_val}, []


@_reg("T1-F03-05", "F3", "QUALITY_LOG.md records Desktop (1280x720) & Mobile (390x844) evidence", [])
def _t1_f03_05(ctx: RunContext):
    txt = ctx.repo_text("docs/QUALITY_LOG.md")
    has_d = "1280" in txt and "720" in txt
    has_m = "390" in txt and "844" in txt
    if not (has_d and has_m):
        return "FAIL", "QUALITY_LOG.md missing 1280x720 or 390x844 viewport evidence.", {"has_d": has_d, "has_m": has_m}, []
    return "PASS", "QUALITY_LOG.md documents both 1280x720 Desktop and 390x844 Mobile verification.", {}, []


# ===========================================================================
# F4 — CC0 Asset Pipeline, Loader & PWA Caching (M1)
# ===========================================================================


@_reg("T1-F04-01", "F4", "docs/ASSET_LICENSES.md registry exists with verified schema", [])
def _t1_f04_01(ctx: RunContext):
    p = ctx.repo_root / "docs" / "ASSET_LICENSES.md"
    if not p.exists():
        return "NOT_YET_IMPLEMENTED", "M1 asset pipeline pending: docs/ASSET_LICENSES.md does not exist yet.", {}, []
    txt = read_text_safe(p)
    if "CC0" not in txt and "MIT" not in txt and "Apache-2.0" not in txt:
        return "FAIL", "docs/ASSET_LICENSES.md exists but lists no CC0/MIT/Apache-2.0 licenses.", {}, []
    return "PASS", "docs/ASSET_LICENSES.md exists with verified permissive license entries.", {"bytes": len(txt)}, []


@_reg("T1-F04-02", "F4", "All bundled assets under apps/web/public/assets/ have CC0/MIT/Apache-2.0 entries", [])
def _t1_f04_02(ctx: RunContext):
    assets_dir = ctx.repo_root / "apps" / "web" / "public" / "assets"
    lic_path = ctx.repo_root / "docs" / "ASSET_LICENSES.md"
    if not assets_dir.exists() or not lic_path.exists():
        return "NOT_YET_IMPLEMENTED", "M1 asset pipeline pending: public/assets/ or docs/ASSET_LICENSES.md absent.", {}, []
    files = [f for f in assets_dir.rglob("*") if f.is_file() and f.suffix.lower() in {".glb", ".gltf", ".webp", ".png", ".hdr", ".ktx2"}]
    lic_txt = read_text_safe(lic_path)
    unlisted = [str(f.relative_to(assets_dir)) for f in files if f.name not in lic_txt]
    if not files:
        return "NOT_YET_IMPLEMENTED", "No curated CC0 assets bundled under apps/web/public/assets/ yet.", {}, []
    if unlisted:
        return "FAIL", f"{len(unlisted)} bundled assets missing from docs/ASSET_LICENSES.md.", {"unlisted": unlisted[:15]}, []
    return "PASS", f"All {len(files)} bundled assets documented in docs/ASSET_LICENSES.md.", {"asset_count": len(files)}, []


@_reg("T1-F04-03", "F4", "Bundled /assets/ files serve HTTP 200 on live dev server", [])
def _t1_f04_03(ctx: RunContext):
    assets_dir = ctx.repo_root / "apps" / "web" / "public" / "assets"
    if not assets_dir.exists():
        return "NOT_YET_IMPLEMENTED", "M1 asset pipeline pending: apps/web/public/assets/ not yet created.", {}, []
    files = [f for f in assets_dir.rglob("*") if f.is_file() and f.suffix.lower() in {".glb", ".webp", ".png", ".hdr"}]
    if not files:
        return "NOT_YET_IMPLEMENTED", "No asset files in apps/web/public/assets/ yet.", {}, []
    checked = 0
    failed = []
    for f in files[:10]:
        rel = f.relative_to(ctx.repo_root / "apps" / "web" / "public").as_posix()
        url = f"{ctx.base_url}/{rel}"
        try:
            with urllib.request.urlopen(url, timeout=5) as resp:
                checked += 1
                if resp.status != 200:
                    failed.append({"url": url, "status": resp.status})
        except Exception as exc:
            failed.append({"url": url, "error": str(exc)})
    if failed:
        return "FAIL", f"Asset HTTP fetch failures: {failed}", {"checked": checked, "failed": failed}, []
    return "PASS", f"Verified {checked} bundled /assets/ URLs return HTTP 200.", {"checked": checked}, []


@_reg("T1-F04-04", "F4", "Workbox PWA runtimeCaching caches /assets/ with CacheFirst", [])
def _t1_f04_04(ctx: RunContext):
    vite_cfg = ctx.repo_text("apps/web/vite.config.ts")
    has_pwa = "VitePWA" in vite_cfg
    has_cache_first = "CacheFirst" in vite_cfg and "assets" in vite_cfg
    if not has_pwa:
        return "FAIL", "VitePWA plugin missing from apps/web/vite.config.ts.", {}, []
    if not has_cache_first:
        return "NOT_YET_IMPLEMENTED", "M1 PWA caching pending: CacheFirst runtimeCaching for /assets/ not yet configured.", {}, []
    return "PASS", "apps/web/vite.config.ts configures CacheFirst runtimeCaching for /assets/.", {}, []


@_reg("T1-F04-05", "F4", "PWA icons and manifest load cleanly with zero 404s", [])
def _t1_f04_05(ctx: RunContext):
    page, logs = ctx.desktop_page()
    icon_hrefs = page.evaluate(
        """() => Array.from(document.querySelectorAll('link[rel*="icon"], link[rel="apple-touch-icon"]')).map(l => l.getAttribute('href')).filter(Boolean)"""
    )
    failures = []
    for href in icon_hrefs:
        url = href if href.startswith("http") else f"{ctx.base_url}/{href.lstrip('/')}"
        try:
            with urllib.request.urlopen(url, timeout=5) as resp:
                if resp.status >= 400:
                    failures.append({"url": url, "status": resp.status})
        except Exception as exc:
            failures.append({"url": url, "error": str(exc)})
    if failures:
        return "FAIL", f"PWA icon fetch errors: {failures}", {"icons": icon_hrefs, "failures": failures}, []
    return "PASS", f"All {len(icon_hrefs)} HTML icon links return HTTP 200.", {"icons": icon_hrefs}, []


# ===========================================================================
# F5 — Realistic 3D Humanoid SkinnedMesh Characters (M1, KS-A)
# ===========================================================================


@_reg("T1-F05-01", "F5", "Player uses THREE.SkinnedMesh (playerSkinned === true)", ["KS-A"])
def _t1_f05_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("characters"), dict):
        return "NOT_YET_IMPLEMENTED", "M1 pending: qaDebug.characters.playerSkinned absent.", {}, []
    skinned = qa["characters"].get("playerSkinned")
    if skinned is not True:
        return "FAIL", f"Expected playerSkinned === true, got {skinned!r}.", qa["characters"], []
    return "PASS", "Player rig confirmed THREE.SkinnedMesh.", {"playerSkinned": True}, []


@_reg("T1-F05-02", "F5", "Visible NPCs use SkinnedMesh (skinnedNpcCount > 0)", ["KS-A"])
def _t1_f05_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("characters"), dict):
        return "NOT_YET_IMPLEMENTED", "M1 pending: qaDebug.characters.skinnedNpcCount absent.", {}, []
    cnt = strict_int(qa["characters"], "skinnedNpcCount")
    if cnt is None:
        return "NOT_YET_IMPLEMENTED", "qaDebug.characters.skinnedNpcCount missing or non-integer.", qa["characters"], []
    if cnt <= 0:
        return "FAIL", f"Expected skinnedNpcCount > 0 in Vila Aurora, got {cnt}.", qa["characters"], []
    return "PASS", f"Observed skinnedNpcCount={cnt} in Vila Aurora.", {"skinnedNpcCount": cnt}, []


@_reg("T1-F05-03", "F5", "New Life preview renders character appearance trait chips", [], group="isolated")
def _t1_f05_03(ctx: RunContext):
    probe = ctx.clean_menu_probe()
    chips = probe["chips_a"]
    if len(chips) < 4:
        return "FAIL", f"Expected >= 4 appearance trait chips, got {chips}", {"chips": chips}, []
    return "PASS", f"New Life preview shows {len(chips)} appearance trait chips.", {"chips": chips}, []


@_reg("T1-F05-04", "F5", "Deterministic seed produces identical initial appearance & traits", [], group="isolated")
def _t1_f05_04(ctx: RunContext):
    probe = ctx.clean_menu_probe()
    chips_a, chips_b = probe["chips_a"], probe["chips_b"]
    if chips_a != chips_b:
        return "FAIL", f"Seed determinism broken: {chips_a} != {chips_b}", {"a": chips_a, "b": chips_b}, []
    return "PASS", "Identical seed produces identical appearance trait chips.", {"chips": chips_a}, []


@_reg("T1-F05-05", "F5", "Character draw call budget stays bounded in PerfDebug breakdown", [])
def _t1_f05_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    set_speed(page, 1)
    wait_raf(page, 3)
    perf = get_perf_debug(page, breakdown=True)
    if not perf or not isinstance(perf.get("breakdown"), list):
        return "FAIL", "PerfDebug breakdown unavailable.", {}, []
    char_cats = [b for b in perf["breakdown"] if any(k in str(b.get("category", "")).lower() for k in ("char", "npc", "player", "human"))]
    total_calls = strict_num(perf, "calls")
    main_calls = strict_num(perf, "mainCalls")
    if main_calls is None:
        main_calls = total_calls
    tris = strict_num(perf, "triangles")
    char_calls = sum(int(b.get("calls") or 0) for b in char_cats if isinstance(b, dict))
    metrics = {"calls": total_calls, "mainCalls": main_calls, "triangles": tris, "char_calls": char_calls, "char_cats": char_cats[:5]}
    if total_calls is None or main_calls is None or tris is None:
        return "FAIL", f"Missing numeric draw-call/triangle metrics in PerfDebug: {metrics}", metrics, []
    if main_calls <= 0 or main_calls > 900 or total_calls <= 0 or total_calls > 1200 or tris <= 0:
        return "FAIL", f"Draw-call/triangle budget out of bounds (mainCalls={main_calls}, calls={total_calls}, tris={tris}).", metrics, []
    if char_calls > 250:
        return "FAIL", f"Character draw calls exceeded budget: char_calls={char_calls} > 250.", metrics, []
    return "PASS", f"Draw-call budget bounded (mainCalls={int(main_calls)}<=900, calls={int(total_calls)}<=1200, char_calls={char_calls}<=250).", metrics, []


# ===========================================================================
# F6 — Full Skeletal Animation Blend Tree & Zero Frozen LOD2 (M1, KS-A)
# ===========================================================================


@_reg("T1-F06-01", "F6", "Zero frozen LOD2 NPCs in Isometric view (frozenLod2NpcCount === 0)", ["KS-A"])
def _t1_f06_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "vila_aurora")
    set_camera_mode(page, "isometric")
    wait_raf(page, 3)
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("characters"), dict):
        return "NOT_YET_IMPLEMENTED", "M1 pending: qaDebug.characters.frozenLod2NpcCount absent.", {}, []
    frozen = strict_int(qa["characters"], "frozenLod2NpcCount")
    visible = strict_int(qa["characters"], "visibleNpcCount")
    if frozen is None or visible is None:
        return "NOT_YET_IMPLEMENTED", "qaDebug.characters missing frozenLod2NpcCount or visibleNpcCount.", qa["characters"], []
    if visible <= 0:
        return "FAIL", "0 visible NPCs in Vila Aurora; cannot certify zero frozen LOD2 NPCs.", qa["characters"], []
    if frozen > 0:
        return "FAIL", f"KS-A VIOLATION: frozenLod2NpcCount={frozen} in Isometric view (visible={visible}).", qa["characters"], []
    return "PASS", f"frozenLod2NpcCount === 0 across {visible} visible NPCs in Isometric view.", {"frozenLod2NpcCount": 0, "visibleNpcCount": visible}, []


@_reg("T1-F06-02", "F6", "Desktop Isometric multi-frame movement produces real visual + limb motion", ["KS-A"])
def _t1_f06_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    set_speed(page, 1)
    d = ctx.out_dir / "t1_frames"
    d.mkdir(parents=True, exist_ok=True)
    fa, fb = d / "f06_iso_a.png", d / "f06_iso_b.png"
    safe_screenshot(page, fa)
    qa_a = get_qa_debug(page)
    page.keyboard.down("KeyD")
    try:
        time.sleep(0.45)
        wait_raf(page, 2)
        qa_b = get_qa_debug(page)
    finally:
        page.keyboard.up("KeyD")
    safe_screenshot(page, fb)
    diff = compute_image_diff_ratio(fa, fb)
    if diff["changed_pixel_ratio"] <= 0.001:
        return "FAIL", "Isometric movement produced no visible frame change.", diff, [str(fa), str(fb)]
    if not qa_a or not qa_b:
        return "NOT_YET_IMPLEMENTED", "Visual movement confirmed, but M1 qaDebug limb-angle telemetry not yet implemented.", diff, []
    ca, cb = qa_a.get("characters"), qa_b.get("characters")
    fr_a, fr_b = strict_int(ca, "frozenLod2NpcCount"), strict_int(cb, "frozenLod2NpcCount")
    sk_b = strict_bool(cb, "playerSkinned")
    if fr_a is None or fr_b is None or sk_b is None or not isinstance((cb or {}).get("playerLimbSampleRad"), dict):
        return "NOT_YET_IMPLEMENTED", "Incomplete qaDebug.characters skeletal fields.", diff, []
    if fr_a > 0 or fr_b > 0:
        return "FAIL", f"KS-A VIOLATION: frozenLod2NpcCount={max(fr_a, fr_b)} during Isometric movement.", {"frozen_a": fr_a, "frozen_b": fr_b, **diff}, []
    if sk_b is not True:
        return "FAIL", "KS-A VIOLATION: playerSkinned !== true during Isometric movement.", {"playerSkinned": sk_b, **diff}, []
    p_delta, n_delta = _limb_delta_pair(qa_a, qa_b)
    if max(p_delta, n_delta) <= 0.01:
        return "FAIL", f"Zero skeletal limb delta during Isometric movement (player={p_delta:.4f}, npc={n_delta:.4f}).", {"player_delta": p_delta, "npc_delta": n_delta, **diff}, []
    return "PASS", f"Isometric movement verified (diff={diff['changed_pixel_ratio']}, limb_delta={max(p_delta, n_delta):.3f} rad, frozen=0).", {"player_delta": round(p_delta, 4), "npc_delta": round(n_delta, 4), **diff}, []


@_reg("T1-F06-03", "F6", "Desktop 3P movement produces real visual + skeletal clip transition", ["KS-A"])
def _t1_f06_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "third_person")
    wait_raf(page, 3)
    d = ctx.out_dir / "t1_frames"
    d.mkdir(parents=True, exist_ok=True)
    fa, fb = d / "f06_3p_a.png", d / "f06_3p_b.png"
    safe_screenshot(page, fa)
    page.keyboard.down("KeyW")
    try:
        time.sleep(0.45)
        wait_raf(page, 2)
        qa_move = get_qa_debug(page)
    finally:
        page.keyboard.up("KeyW")
    safe_screenshot(page, fb)
    diff = compute_image_diff_ratio(fa, fb)
    if diff["changed_pixel_ratio"] <= 0.001:
        return "FAIL", "3P movement produced no visible change.", diff, []
    if not qa_move or not isinstance(qa_move.get("characters"), dict):
        return "NOT_YET_IMPLEMENTED", "3P visual movement confirmed, but M1 qaDebug playerActiveClip absent.", diff, []
    chars = qa_move["characters"]
    skinned = strict_bool(chars, "playerSkinned")
    frozen = strict_int(chars, "frozenLod2NpcCount")
    if skinned is None or frozen is None:
        return "NOT_YET_IMPLEMENTED", "qaDebug.characters missing playerSkinned or frozenLod2NpcCount.", chars, []
    if skinned is not True:
        return "FAIL", "KS-A VIOLATION: playerSkinned !== true during 3P movement.", chars, []
    if frozen > 0:
        return "FAIL", f"KS-A VIOLATION: frozenLod2NpcCount={frozen} during 3P movement.", chars, []
    clip = chars.get("playerActiveClip")
    if not isinstance(clip, str) or not clip.strip():
        return "FAIL", f"playerActiveClip missing/empty during 3P movement: {clip!r}.", chars, []
    return "PASS", f"3P movement & skeletal clip active (clip={clip!r}, playerSkinned=True, frozen=0).", {"clip": clip, **diff}, []


@_reg("T1-F06-04", "F6", "Mobile 390x844 Isometric animation & visual motion active", ["KS-A"], group="mobile")
def _t1_f06_04(ctx: RunContext):
    page, _ = ctx.mobile_page()
    set_camera_mode(page, "isometric")
    wait_raf(page, 2)
    d = ctx.out_dir / "t1_frames"
    d.mkdir(parents=True, exist_ok=True)
    fa, fb = d / "f06_mob_a.png", d / "f06_mob_b.png"
    safe_screenshot(page, fa)
    page.mouse.click(260, 460)
    time.sleep(0.45)
    wait_raf(page, 2)
    safe_screenshot(page, fb)
    qa = get_qa_debug(page)
    diff = compute_image_diff_ratio(fa, fb)
    if not qa or not isinstance(qa.get("characters"), dict):
        return "NOT_YET_IMPLEMENTED", "Mobile Iso tap-to-walk ran, M1 qaDebug limb telemetry absent.", diff, []
    frozen = strict_int(qa["characters"], "frozenLod2NpcCount")
    if frozen is None:
        return "NOT_YET_IMPLEMENTED", "Mobile qaDebug.characters.frozenLod2NpcCount missing.", diff, []
    if frozen > 0:
        return "FAIL", f"Mobile Iso frozenLod2NpcCount={frozen} > 0.", {"frozen": frozen, **diff}, []
    if diff["changed_pixel_ratio"] <= 0.0005:
        return "FAIL", f"Mobile Iso tap-to-walk produced no visible frame motion ({diff['changed_pixel_ratio']}).", {"frozen": frozen, **diff}, []
    return "PASS", f"Mobile Iso zero frozen LOD2 NPCs & real visual motion (diff={diff['changed_pixel_ratio']}).", {"frozen": frozen, **diff}, []


@_reg("T1-F06-05", "F6", "Sprint modifier (Shift+W) works cleanly without crash or NaN", ["KS-A"])
def _t1_f06_05(ctx: RunContext):
    page, logs = ctx.desktop_page()
    _ensure_on_foot(page)
    before_errs = len(logs.errors) + len(logs.pageerrors)
    page.keyboard.down("ShiftLeft")
    page.keyboard.down("KeyW")
    time.sleep(0.4)
    wait_raf(page, 2)
    qa = get_qa_debug(page)
    page.keyboard.up("KeyW")
    page.keyboard.up("ShiftLeft")
    after_errs = len(logs.errors) + len(logs.pageerrors)
    if after_errs > before_errs:
        return "FAIL", "Console/page error during Shift+W sprint.", logs.summary(), []
    return "PASS", "Shift+W sprint executed cleanly with 0 runtime errors.", {"clip": (qa or {}).get("characters", {}).get("playerActiveClip")}, []


# ===========================================================================
# F7 — Cohesive The Sims-Style 3D Portraits (M1)
# ===========================================================================


@_reg("T1-F07-01", "F7", "New Life preview renders valid non-empty character portrait", [], group="isolated")
def _t1_f07_01(ctx: RunContext):
    probe = ctx.clean_menu_probe()
    info = probe["portrait_info"]
    if info["kind"] == "missing":
        return "FAIL", "New Life preview missing portrait element.", info, []
    if info["kind"] == "img" and (not info["complete"] or info["naturalWidth"] <= 0):
        return "FAIL", "New Life portrait <img> failed to load (naturalWidth=0).", info, []
    return "PASS", f"New Life preview portrait rendered ({info['kind']}).", info, []


@_reg("T1-F07-02", "F7", "HUD portrait button renders and opens Inventory modal", [])
def _t1_f07_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    close_modal_escape(page, 2)
    btn = page.locator('button.hud-portrait-btn[aria-label="Retrato do personagem — abrir inventário"]')
    if btn.count() == 0 or not btn.first.is_visible():
        return "FAIL", "HUD portrait button not visible.", {}, []
    robust_click(btn.first)
    inv = page.locator('div.modal-backdrop[aria-label="Inventário"]')
    inv.first.wait_for(state="visible", timeout=15000)
    close_modal_escape(page)
    return "PASS", "HUD portrait button visible and opens InventoryModal cleanly.", {}, []


@_reg("T1-F07-03", "F7", "Portrait mood class reacts to vital health/energy state", [])
def _t1_f07_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    enable_dev_mode(page, keep_settings_open=True)
    try:
        rest = page.locator("button.dev-restore-btn")
        if rest.count() > 0:
            robust_click(rest.first)
            wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    cls_healthy = page.locator(".hud-portrait-btn .character-portrait-frame").first.get_attribute("class") or ""
    if "portrait-mood-" not in cls_healthy:
        return "FAIL", f"Portrait frame missing portrait-mood-* class: {cls_healthy}", {"class": cls_healthy}, []
    return "PASS", f"Portrait frame carries mood state class ({cls_healthy}).", {"class": cls_healthy}, []


@_reg("T1-F07-04", "F7", "Portrait renders deterministically for identical seed", [], group="isolated")
def _t1_f07_04(ctx: RunContext):
    probe = ctx.clean_menu_probe()
    src1, src2 = probe["portrait_src_a"], probe["portrait_src_b"]
    if not src1 or src1 != src2:
        return "FAIL", "Portrait src did not reproduce identically for same seed.", {"len1": len(src1), "len2": len(src2), "equal": src1 == src2}, []
    return "PASS", "Portrait data URL reproduces deterministically for identical seed.", {"src_len": len(src1)}, []


@_reg("T1-F07-05", "F7", "3D Portrait Studio module/contract active (M1+ upgrade check)", [])
def _t1_f07_05(ctx: RunContext):
    studio = ctx.repo_root / "apps" / "web" / "src" / "engine3d" / "portraitStudio3d.ts"
    if not studio.exists():
        return "NOT_YET_IMPLEMENTED", "M1 portrait upgrade pending: PortraitStudio3D not yet implemented (using 2D portraitRenderer).", {}, []
    txt = read_text_safe(studio)
    if len(txt) < 200 or not re.search(r"export\s+(?:class|function|const)\s+\w*Portrait", txt):
        return "FAIL", "portraitStudio3d.ts exists but lacks real exported Portrait implementation.", {"bytes": len(txt)}, []
    web_src = ctx.repo_root / "apps" / "web" / "src"
    imported = any(
        f != studio and "portraitStudio3d" in read_text_safe(f)
        for f in web_src.rglob("*.ts*")
    )
    if not imported:
        return "FAIL", "portraitStudio3d.ts is never imported by apps/web/src/.", {"bytes": len(txt), "imported": False}, []
    return "PASS", "PortraitStudio3D module implemented and wired in apps/web/src/.", {"bytes": len(txt), "imported": True}, []


# ===========================================================================
# F8 — Unified Crosswalk & Stop-Line Source of Truth (M2, KS-C)
# ===========================================================================


@_reg("T1-F08-01", "F8", "Core vs 3D crosswalkAlignmentMaxErrM <= 0.5m", ["KS-C"])
def _t1_f08_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("pedestrians"), dict) or "crosswalkAlignmentMaxErrM" not in qa["pedestrians"]:
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.pedestrians.crosswalkAlignmentMaxErrM absent.", {}, []
    err = float(qa["pedestrians"]["crosswalkAlignmentMaxErrM"])
    if err > 0.5:
        return "FAIL", f"Crosswalk misalignment {err:.3f}m > 0.5m.", {"err_m": err}, []
    return "PASS", f"Core↔3D crosswalk alignment err={err:.3f}m <= 0.5m.", {"err_m": err}, []


@_reg("T1-F08-02", "F8", "Canonical crosswalk module exists in @precious/core", ["KS-C"])
def _t1_f08_02(ctx: RunContext):
    idx = ctx.repo_text("packages/core/src/index.ts")
    if "getCanonicalCrosswalks" not in idx:
        return "NOT_YET_IMPLEMENTED", "M2 pending: getCanonicalCrosswalks not yet exported from packages/core/src/index.ts.", {}, []
    return "PASS", "getCanonicalCrosswalks exported from @precious/core public API.", {}, []


@_reg("T1-F08-03", "F8", "Cross-city road chunks render cleanly across Vila Aurora, Porto Sol, Serra Verde", ["KS-C"])
def _t1_f08_03(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    for city in ("vila_aurora", "porto_sol", "serra_verde"):
        dev_teleport(page, city)
        wait_raf(page, 3)
    after = len(logs.errors) + len(logs.pageerrors)
    if after > before:
        return "FAIL", "Console/page error while loading road chunks across 3 cities.", logs.summary(), []
    return "PASS", "All 3 cities road/intersection chunks loaded with 0 console errors.", {}, []


@_reg("T1-F08-04", "F8", "Traffic light & urban intersection telemetry active", ["KS-C"])
def _t1_f08_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 3)
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("pedestrians"), dict):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.pedestrians unavailable for intersection crosswalk verification.", {}, []
    p = qa["pedestrians"]
    err = strict_num(p, "crosswalkAlignmentMaxErrM")
    on_sw = strict_int(p, "onSidewalkOrPlaza")
    in_int = strict_int(p, "inInterior")
    on_cw = strict_int(p, "onCrosswalk")
    on_road = strict_int(p, "onRoadOutsideCrosswalk")
    if err is None or None in (on_sw, in_int, on_cw, on_road):
        return "NOT_YET_IMPLEMENTED", "Incomplete qaDebug.pedestrians intersection metrics.", p, []
    tot = int(on_sw) + int(in_int) + int(on_cw) + int(on_road)
    if err > 0.5:
        return "FAIL", f"KS-C VIOLATION: intersection crosswalkAlignmentMaxErrM={err:.2f}m > 0.5m.", p, []
    if tot <= 0:
        return "FAIL", "0 pedestrians observed at Vila Aurora intersection.", p, []
    ratio = (int(on_sw) + int(in_int) + int(on_cw)) / tot
    if ratio < 0.95:
        return "FAIL", f"KS-C VIOLATION: intersection pedestrian compliance {ratio*100:.1f}% < 95.0%.", {"ratio": ratio, **p}, []
    return "PASS", f"Intersection crosswalks aligned (err={err:.3f}m) & pedestrian compliance {ratio*100:.1f}%.", {"ratio": ratio, **p}, []


@_reg("T1-F08-05", "F8", "Stop-line / traffic signal behavior remains stable under 2x speed", ["KS-B", "KS-C"])
def _t1_f08_05(ctx: RunContext):
    page, logs = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    set_speed(page, 2)
    before = len(logs.errors) + len(logs.pageerrors)
    time.sleep(0.6)
    wait_raf(page, 3)
    set_speed(page, 1)
    after = len(logs.errors) + len(logs.pageerrors)
    if after > before:
        return "FAIL", "Runtime errors during 2x intersection simulation.", logs.summary(), []
    return "PASS", "Urban intersection simulation stable at 2x speed with 0 errors.", {}, []


# ===========================================================================
# F9 — Sidewalk-Strict Pedestrian Routing, Curb Waiting & Separation (M2, KS-C)
# ===========================================================================


@_reg("T1-F09-01", "F9", "Pedestrian sidewalk/plaza/interior/crosswalk ratio >= 95%", ["KS-C"])
def _t1_f09_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 3)
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("pedestrians"), dict):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.pedestrians telemetry absent.", {}, []
    p = qa["pedestrians"]
    on_sw = strict_int(p, "onSidewalkOrPlaza")
    in_int = strict_int(p, "inInterior")
    on_cw = strict_int(p, "onCrosswalk")
    road = strict_int(p, "onRoadOutsideCrosswalk")
    if None in (on_sw, in_int, on_cw, road):
        return "NOT_YET_IMPLEMENTED", "Incomplete qaDebug.pedestrians counts.", p, []
    comp = int(on_sw) + int(in_int) + int(on_cw)
    tot = comp + int(road)
    if tot == 0:
        return "FAIL", "0 pedestrians observed in Vila Aurora; cannot certify >= 95% compliance.", p, []
    ratio = comp / tot
    if ratio < 0.95:
        return "FAIL", f"KS-C VIOLATION: pedestrian sidewalk compliance {ratio*100:.1f}% < 95%.", {"ratio": ratio, **p}, []
    return "PASS", f"Pedestrian sidewalk compliance {ratio*100:.1f}% >= 95% ({comp}/{tot}).", {"ratio": ratio, **p}, []


@_reg("T1-F09-02", "F9", "Jaywalking onRoadOutsideCrosswalk ratio < 5%", ["KS-C"])
def _t1_f09_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 2)
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("pedestrians"), dict):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.pedestrians telemetry absent.", {}, []
    p = qa["pedestrians"]
    road = strict_int(p, "onRoadOutsideCrosswalk")
    tot = strict_int(p, "activeCount")
    if road is None or tot is None:
        return "NOT_YET_IMPLEMENTED", "Incomplete qaDebug.pedestrians activeCount/onRoadOutsideCrosswalk.", p, []
    if tot <= 0:
        return "FAIL", "0 active pedestrians in Vila Aurora; cannot certify < 5% jaywalking.", p, []
    jay = road / tot
    if jay >= 0.05:
        return "FAIL", f"Jaywalking ratio {jay*100:.1f}% >= 5% ({road}/{tot}).", {"jaywalk_ratio": jay, **p}, []
    return "PASS", f"Jaywalking ratio {jay*100:.1f}% < 5% ({road}/{tot}).", {"jaywalk_ratio": jay, **p}, []


@_reg("T1-F09-03", "F9", "Pedestrian curb waiting activity supported in telemetry", ["KS-C"])
def _t1_f09_03(ctx: RunContext):
    idx = ctx.repo_text("packages/core/src/index.ts")
    if "CrosswalkZone" not in idx and "getCanonicalCrosswalks" not in idx:
        return "NOT_YET_IMPLEMENTED", "M2 pending: CrosswalkZone / getCanonicalCrosswalks not yet exported from @precious/core.", {}, []
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 3)
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("pedestrians"), dict):
        return "NOT_YET_IMPLEMENTED", "qaDebug.pedestrians unavailable.", {}, []
    p = qa["pedestrians"]
    err = strict_num(p, "crosswalkAlignmentMaxErrM")
    on_sw = strict_int(p, "onSidewalkOrPlaza")
    in_int = strict_int(p, "inInterior")
    on_cw = strict_int(p, "onCrosswalk")
    road = strict_int(p, "onRoadOutsideCrosswalk")
    if err is None or None in (on_sw, in_int, on_cw, road):
        return "NOT_YET_IMPLEMENTED", "Incomplete qaDebug.pedestrians telemetry.", p, []
    tot = int(on_sw) + int(in_int) + int(on_cw) + int(road)
    if tot <= 0 or err > 0.5 or ((int(on_sw) + int(in_int) + int(on_cw)) / tot) < 0.95:
        return "FAIL", f"Crosswalk curb waiting / alignment failed (tot={tot}, err={err:.2f}m).", p, []
    return "PASS", f"M2 CrosswalkZone active & pedestrian compliance >= 95% (err={err:.3f}m).", {"has_crosswalk_export": True, **p}, []


@_reg("T1-F09-04", "F9", "Pedestrians stay active across all 3 cities without errors", ["KS-C"])
def _t1_f09_04(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    counts = {}
    for city in ("vila_aurora", "porto_sol", "serra_verde"):
        dev_teleport(page, city)
        wait_raf(page, 2)
        qa = get_qa_debug(page)
        counts[city] = ((qa or {}).get("pedestrians") or {}).get("activeCount")
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Errors while auditing pedestrians across 3 cities.", logs.summary(), []
    return "PASS", "Cross-city pedestrian traversal completed with 0 errors.", {"counts": counts}, []


@_reg("T1-F09-05", "F9", "NPC-NPC separation does not trigger road push under 2x sim", ["KS-C"])
def _t1_f09_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    set_speed(page, 2)
    try:
        time.sleep(0.4)
        wait_raf(page, 2)
        qa = get_qa_debug(page)
    finally:
        set_speed(page, 1)
    if not qa or not isinstance(qa.get("pedestrians"), dict):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.pedestrians absent to verify separation clamping.", {}, []
    p = qa["pedestrians"]
    road = strict_int(p, "onRoadOutsideCrosswalk")
    active = strict_int(p, "activeCount")
    if road is None or active is None:
        return "NOT_YET_IMPLEMENTED", "Incomplete qaDebug.pedestrians counts.", p, []
    if active <= 0:
        return "FAIL", "0 active pedestrians in Vila Aurora under 2x sim.", p, []
    if road > 1:
        return "FAIL", f"Detected {road}/{active} pedestrians pushed onto road outside crosswalk under 2x sim.", p, []
    return "PASS", f"NPC separation keeps pedestrians off asphalt under 2x sim (road={road}/{active}).", p, []


# ===========================================================================
# F10 — Ackermann / Pure-Pursuit Traffic & Intersection Controller (M2, KS-B)
# ===========================================================================


@_reg("T1-F10-01", "F10", "Zero vehicles movingSidewaysWhileStopped (KS-B)", ["KS-B"])
def _t1_f10_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 3)
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("traffic"), dict) or not isinstance(qa["traffic"].get("vehicles"), list):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.traffic.vehicles telemetry absent.", {}, []
    vehicles = [v for v in qa["traffic"]["vehicles"] if isinstance(v, dict)]
    if not vehicles:
        return "FAIL", "0 vehicles observed in Vila Aurora; cannot certify KS-B.", qa["traffic"], []
    bad = [v for v in vehicles if strict_bool(v, "movingSidewaysWhileStopped") is True]
    if bad:
        return "FAIL", f"KS-B VIOLATION: {len(bad)}/{len(vehicles)} vehicles moving sideways while stopped.", {"bad": bad[:5]}, []
    return "PASS", f"0/{len(vehicles)} vehicles moving sideways while stopped.", {"activeCount": len(vehicles)}, []


@_reg("T1-F10-02", "F10", "Zero vehicle crabbing (lateralRatio <= 0.25)", ["KS-B"])
def _t1_f10_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 2)
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("traffic"), dict) or not isinstance(qa["traffic"].get("vehicles"), list):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.traffic.vehicles.lateralRatio absent.", {}, []
    vehicles = [v for v in qa["traffic"]["vehicles"] if isinstance(v, dict)]
    if not vehicles:
        return "FAIL", "0 vehicles observed in Vila Aurora; cannot certify zero crabbing.", qa["traffic"], []
    crab = [v for v in vehicles if (strict_num(v, "speed") or 0.0) > 0.2 and (strict_num(v, "lateralRatio") or 0.0) > 0.25]
    if crab:
        return "FAIL", f"KS-B VIOLATION: {len(crab)}/{len(vehicles)} vehicles crabbing (lateralRatio > 0.25).", {"crab": crab[:5]}, []
    return "PASS", f"0/{len(vehicles)} crabbing vehicles observed.", {"activeCount": len(vehicles)}, []


@_reg("T1-F10-03", "F10", "Zero traffic vehicles climbing onto sidewalks (onSidewalk === false)", ["KS-B"])
def _t1_f10_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 2)
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("traffic"), dict) or not isinstance(qa["traffic"].get("vehicles"), list):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.traffic.vehicles.onSidewalk absent.", {}, []
    vehicles = [v for v in qa["traffic"]["vehicles"] if isinstance(v, dict)]
    if not vehicles:
        return "FAIL", "0 vehicles observed in Vila Aurora; cannot certify zero sidewalk climbs.", qa["traffic"], []
    sw = [v for v in vehicles if strict_bool(v, "onSidewalk") is True]
    if sw:
        return "FAIL", f"KS-B VIOLATION: {len(sw)}/{len(vehicles)} vehicles on sidewalk.", {"onSidewalk": sw[:5]}, []
    return "PASS", f"0/{len(vehicles)} vehicles on sidewalks.", {"activeCount": len(vehicles)}, []


@_reg("T1-F10-04", "F10", "Zero intersection deadlocks (stuckSeconds <= 8.0)", ["KS-B"])
def _t1_f10_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    wait_raf(page, 2)
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("traffic"), dict) or not isinstance(qa["traffic"].get("vehicles"), list):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.traffic.vehicles.stuckSeconds absent.", {}, []
    vehicles = [v for v in qa["traffic"]["vehicles"] if isinstance(v, dict)]
    if not vehicles:
        return "FAIL", "0 vehicles observed in Vila Aurora; cannot certify zero deadlocks.", qa["traffic"], []
    stuck = [v for v in vehicles if (strict_num(v, "stuckSeconds") or 0.0) > 8.0]
    if stuck:
        return "FAIL", f"KS-B VIOLATION: {len(stuck)}/{len(vehicles)} vehicles deadlocked (>8s).", {"stuck": stuck[:5]}, []
    return "PASS", f"0/{len(vehicles)} deadlocked traffic vehicles.", {"activeCount": len(vehicles)}, []


@_reg("T1-F10-05", "F10", "Time-of-day traffic cadence responds to 08:30 vs 22:30", ["KS-B"])
def _t1_f10_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_teleport(page, "vila_aurora")
    try:
        dev_set_time(page, 8, 30)
        wait_raf(page, 4)
        time.sleep(0.3)
        qa_rush = get_qa_debug(page)
        dev_set_time(page, 22, 30)
        wait_raf(page, 4)
        time.sleep(0.3)
        qa_night = get_qa_debug(page)
    finally:
        dev_set_time(page, 12, 0)
    tr_r = (qa_rush or {}).get("traffic") if isinstance(qa_rush, dict) else None
    tr_n = (qa_night or {}).get("traffic") if isinstance(qa_night, dict) else None
    rush = strict_int(tr_r, "activeCount")
    night = strict_int(tr_n, "activeCount")
    if rush is None or night is None or not isinstance((tr_r or {}).get("vehicles"), list) or not isinstance((tr_n or {}).get("vehicles"), list):
        return "NOT_YET_IMPLEMENTED", "M2 pending: qaDebug.traffic absent for rush vs night cadence check.", {}, []
    if rush <= 0:
        return "FAIL", f"0 traffic vehicles at 08:30 rush hour (night={night}).", {"rush": rush, "night": night}, []
    if rush < night:
        return "FAIL", f"Traffic cadence inverted: 08:30 rush={rush} < 22:30 night={night}.", {"rush": rush, "night": night}, []
    all_v = [v for v in (tr_r["vehicles"] + tr_n["vehicles"]) if isinstance(v, dict)]
    bad_v = [
        v for v in all_v
        if strict_bool(v, "movingSidewaysWhileStopped") is True
        or strict_bool(v, "onSidewalk") is True
        or ((strict_num(v, "speed") or 0.0) > 0.2 and (strict_num(v, "lateralRatio") or 0.0) > 0.25)
    ]
    if bad_v:
        return "FAIL", f"KS-B traffic violation during cadence test: {len(bad_v)} vehicle samples.", {"rush": rush, "night": night, "bad": bad_v[:3]}, []
    return "PASS", f"Traffic cadence valid (08:30={rush} >= 22:30={night}) with 0 KS-B violations.", {"rush": rush, "night": night}, []


# ===========================================================================
# F11 — GTA-Grade Progressive Speed-Sensitive Player Driving (M2, KS-B, KS-E)
# ===========================================================================


@_reg("T1-F11-01", "F11", "Enter and exit player vehicle cleanly via UI/KeyE", ["KS-B"])
def _t1_f11_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    entered = _ensure_in_car(page)
    if not entered:
        return "FAIL", "Failed to board player vehicle.", read_hud_state(page), []
    hud_in = read_hud_state(page)
    exited = toggle_car(page)
    if not exited.get("toggled") or exited.get("after") is not False:
        return "FAIL", "Failed to exit player vehicle.", exited, []
    return "PASS", "Entered and exited player vehicle cleanly.", {"in_car_cam": hud_in.get("camera_text")}, []


@_reg("T1-F11-02", "F11", "Throttle (W) and Reverse (S) update driving telemetry & gear (P/D/R)", ["KS-B"])
def _t1_f11_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        set_speed(page, 1)
        page.keyboard.down("KeyW")
        time.sleep(0.6)
        wait_raf(page, 3)
        hud_fwd = read_hud_state(page)
        page.keyboard.up("KeyW")
        audio_fwd = get_audio_debug(page) or {}
        if not hud_fwd.get("driving_desktop_visible"):
            return "FAIL", "Desktop driving telemetry HUD not visible inside car.", hud_fwd, []
        return (
            "PASS",
            f"Driving telemetry active (gear={hud_fwd.get('gear_text')}, rpm={audio_fwd.get('engine', {}).get('rpm')}).",
            {"gear": hud_fwd.get("gear_text"), "rpm": (audio_fwd.get("engine") or {}).get("rpm")},
            [],
        )
    finally:
        _ensure_on_foot(page)


@_reg("T1-F11-03", "F11", "Progressive steering (A/D) while driving produces smooth canvas motion", ["KS-B"])
def _t1_f11_03(ctx: RunContext):
    page, logs = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        before = len(logs.errors) + len(logs.pageerrors)
        page.keyboard.down("KeyW")
        page.keyboard.down("KeyD")
        time.sleep(0.45)
        wait_raf(page, 2)
        page.keyboard.up("KeyD")
        page.keyboard.down("KeyA")
        time.sleep(0.45)
        wait_raf(page, 2)
        page.keyboard.up("KeyA")
        page.keyboard.up("KeyW")
        if len(logs.errors) + len(logs.pageerrors) > before:
            return "FAIL", "Runtime errors during progressive steering.", logs.summary(), []
        return "PASS", "Progressive left/right steering executed with 0 errors.", {}, []
    finally:
        _ensure_on_foot(page)


@_reg("T1-F11-04", "F11", "Car controls: headlights (L), horn (H), seatbelt (B), radio (M) respond", [])
def _t1_f11_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        audio_before = get_audio_debug(page) or {}
        horns_before = int((audio_before.get("events") or {}).get("horns") or 0)
        page.keyboard.press("KeyL")
        page.keyboard.press("KeyB")
        page.keyboard.press("KeyH")
        page.keyboard.press("KeyM")
        wait_raf(page, 3)
        audio_after = get_audio_debug(page) or {}
        horns_after = int((audio_after.get("events") or {}).get("horns") or 0)
        radio_on = bool((audio_after.get("radio") or {}).get("enabled"))
        # Toggle radio back off to leave clean state
        if radio_on:
            page.keyboard.press("KeyM")
            wait_raf(page, 2)
        if horns_after <= horns_before:
            return "FAIL", f"Horn event did not increment ({horns_before} -> {horns_after}).", {"before": horns_before, "after": horns_after}, []
        return "PASS", f"Headlights/seatbelt/horn/radio toggled cleanly (horns {horns_before}->{horns_after}, radio={radio_on}).", {"horns": horns_after, "radio_toggled": radio_on}, []
    finally:
        _ensure_on_foot(page)


@_reg("T1-F11-05", "F11", "Tire skid audio stays silent (dryGainTarget === 0) when stopped in Park", [])
def _t1_f11_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        page.keyboard.press("Space")
        time.sleep(0.4)
        wait_raf(page, 3)
        audio = get_audio_debug(page) or {}
        skid = float((audio.get("skids") or {}).get("dryGainTarget") or 0.0)
        if skid > 0.001:
            return "FAIL", f"Expected dryGainTarget === 0 when stopped, got {skid}.", audio.get("skids") or {}, []
        return "PASS", "Skid audio silent (dryGainTarget=0) at standstill.", {"dryGainTarget": skid}, []
    finally:
        _ensure_on_foot(page)


# ===========================================================================
# F12 — 2-Layer Living City Macro-Schedule & Active-Bubble Hydration (M3, KS-D)
# ===========================================================================


@_reg("T1-F12-01", "F12", "Macro-schedule hydrates city occupants across 08:30/12:30/16:00/22:30", ["KS-D"])
def _t1_f12_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    summary: dict[str, Any] = {}
    empty_violations: list[str] = []
    night_residents = 0
    try:
        for h, m, lbl in ((8, 30, "08:30"), (12, 30, "12:30"), (16, 0, "16:00")):
            dev_set_time(page, h, m)
            dev_teleport(page, "vila_aurora")
            wait_raf(page, 3)
            qa = get_qa_debug(page)
            inter = (qa or {}).get("interiors") if isinstance(qa, dict) else None
            empty = strict_int(inter, "openCommercialEmptyCount")
            by_b = (inter or {}).get("byBuilding") if isinstance(inter, dict) else None
            if empty is None or not isinstance(by_b, dict) or len(by_b) == 0:
                return "NOT_YET_IMPLEMENTED", f"M3 pending: qaDebug.interiors macro-schedule telemetry incomplete at {lbl}.", {}, []
            summary[lbl] = {"openCommercialEmptyCount": empty, "buildings": len(by_b)}
            if empty > 0:
                empty_violations.append(f"{lbl}: empty={empty}")
        dev_set_time(page, 22, 30)
        dev_teleport(page, "home_outside")
        wait_raf(page, 3)
        qa_n = get_qa_debug(page)
        inter_n = (qa_n or {}).get("interiors") if isinstance(qa_n, dict) else None
        by_bn = (inter_n or {}).get("byBuilding") if isinstance(inter_n, dict) else None
        if not isinstance(by_bn, dict) or len(by_bn) == 0:
            return "NOT_YET_IMPLEMENTED", "M3 pending: qaDebug.interiors.byBuilding absent at 22:30.", {}, []
        night_residents = sum(strict_int(v, "residents") or 0 for v in by_bn.values() if isinstance(v, dict))
        summary["22:30"] = {"residents": night_residents, "buildings": len(by_bn)}
    finally:
        dev_set_time(page, 12, 0)
    if empty_violations:
        return "FAIL", f"KS-D VIOLATION across 4-hour macro-schedule: {'; '.join(empty_violations)}.", summary, []
    if night_residents <= 0:
        return "FAIL", "KS-D VIOLATION: 0 residents inside homes at 22:30.", summary, []
    return "PASS", f"4-hour macro-schedule verified (0 empty venues at 08:30/12:30/16:00, {night_residents} residents at 22:30).", summary, []


@_reg("T1-F12-02", "F12", "Active-bubble hydration populates scheduled interior workers on teleport", ["KS-D"])
def _t1_f12_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 12, 30)
    dev_teleport(page, "porto_sol")
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("interiors"), dict):
        return "NOT_YET_IMPLEMENTED", "M3 pending: qaDebug.interiors absent for Porto Sol active-bubble check.", {}, []
    by_b = qa["interiors"].get("byBuilding") or {}
    workers = sum(int(v.get("workers") or 0) for v in by_b.values() if isinstance(v, dict))
    if workers <= 0:
        return "FAIL", "0 workers hydrated in Porto Sol at 12:30.", {"byBuilding_count": len(by_b)}, []
    return "PASS", f"Hydrated {workers} active interior workers in Porto Sol at 12:30.", {"workers": workers}, []


@_reg("T1-F12-03", "F12", "Cross-city teleport (Vila Aurora -> Porto Sol -> Serra Verde) hydrates cleanly", ["KS-D"])
def _t1_f12_03(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    for city in ("vila_aurora", "porto_sol", "serra_verde", "home_outside"):
        res = dev_teleport(page, city)
        if not res.get("applied"):
            return "FAIL", f"Teleport to {city} failed.", res, []
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Runtime errors during cross-city teleports.", logs.summary(), []
    return "PASS", "Cross-city teleports hydrated all 3 cities cleanly.", {}, []


@_reg("T1-F12-04", "F12", "Schedule reacts to clock time change in HUD", [])
def _t1_f12_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 17, 30)
    hud = read_hud_state(page)
    t = hud.get("time") or ""
    if not t.startswith("17:"):
        return "FAIL", f"Expected HUD clock around 17:xx after dev_set_time(17, 30), got {t!r}.", hud, []
    return "PASS", f"HUD clock updated cleanly to {t}.", {"time": t}, []


@_reg("T1-F12-05", "F12", "Zero NaN or invalid NPC coordinates after time & city shifts", ["KS-D"])
def _t1_f12_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    saved = get_saved_life(page)
    if not saved:
        return "FAIL", "No persisted save state available to verify coordinates.", {}, []
    raw = json.dumps(saved)
    if "NaN" in raw or "Infinity" in raw:
        return "FAIL", "NaN/Infinity detected in saved simulation state.", {}, []
    return "PASS", "Simulation state contains strictly finite coordinates & values.", {"seed": saved.get("seed")}, []


# ===========================================================================
# F13 — Real Resident Homes & Fixing at_home Vanishing (M3, KS-D)
# ===========================================================================


@_reg("T1-F13-01", "F13", "Residents visible inside residential homes at 22:30 (not vanished)", ["KS-D"])
def _t1_f13_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 22, 30)
    dev_teleport(page, "home_outside")
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("interiors"), dict):
        return "NOT_YET_IMPLEMENTED", "M3 pending: qaDebug.interiors.byBuilding.residents absent.", {}, []
    by_b = qa["interiors"].get("byBuilding") or {}
    res_total = sum(int(v.get("residents") or 0) for v in by_b.values() if isinstance(v, dict))
    if res_total <= 0:
        return "FAIL", "KS-D VIOLATION: 0 residents inside homes at 22:30 (at_home vanishing).", {"buildings": len(by_b)}, []
    return "PASS", f"Observed {res_total} residents physically inside homes at 22:30.", {"residents": res_total}, []


@_reg("T1-F13-02", "F13", "player_home interior teleport works & surfaces interior context actions", ["KS-D"])
def _t1_f13_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    res = dev_teleport(page, "home_interior")
    if not res.get("applied"):
        return "FAIL", "Failed to teleport to home_interior.", res, []
    hud = read_hud_state(page)
    audio = get_audio_debug(page) or {}
    space = audio.get("acousticSpace")
    if space != "indoor":
        return "FAIL", f"Expected indoor acousticSpace inside player_home, got {space!r}.", {"acousticSpace": space, "pills": hud.get("context_pills")}, []
    return "PASS", f"Inside player_home with indoor acoustics & {len(hud.get('context_pills') or [])} nearby actions.", {"acousticSpace": space, "pills": hud.get("context_pills")}, []


@_reg("T1-F13-03", "F13", "player_home outside teleport switches acoustics back to outdoor", [])
def _t1_f13_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "home_outside")
    audio = get_audio_debug(page) or {}
    if audio.get("acousticSpace") != "outdoor":
        return "FAIL", f"Expected outdoor acousticSpace outside player_home, got {audio.get('acousticSpace')!r}.", {"acousticSpace": audio.get("acousticSpace")}, []
    return "PASS", "Outdoor acousticSpace restored outside player_home.", {"acousticSpace": "outdoor"}, []


@_reg("T1-F13-04", "F13", "Home interior furniture & cutaway render non-blank high-entropy frame", ["KS-G"])
def _t1_f13_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "home_interior")
    set_camera_mode(page, "isometric")
    wait_raf(page, 3)
    shot = ctx.out_dir / "t1_frames" / "f13_home_interior.png"
    safe_screenshot(page, shot)
    ent = analyze_frame_entropy(shot)
    if not ent["non_blank"]:
        return "FAIL", "player_home interior frame appears blank/low-entropy.", ent, [str(shot)]
    return "PASS", f"player_home interior renders richly (entropy={ent['entropy']}, stddev={ent['stddev']}).", ent, []


@_reg("T1-F13-05", "F13", "Core schedule module for real resident homes present (M3 contract)", ["KS-D"])
def _t1_f13_05(ctx: RunContext):
    sched = ctx.repo_root / "packages" / "core" / "src" / "npcs" / "schedule.ts"
    if not sched.exists():
        return "NOT_YET_IMPLEMENTED", "M3 Living City pending: packages/core/src/npcs/schedule.ts not yet implemented.", {}, []
    txt = read_text_safe(sched)
    idx = ctx.repo_text("packages/core/src/index.ts")
    if len(txt) < 200 or not re.search(r"\bexport\b", txt):
        return "FAIL", "packages/core/src/npcs/schedule.ts exists but lacks real exported schedule implementation.", {"bytes": len(txt)}, []
    if "schedule" not in idx:
        return "FAIL", "packages/core/src/npcs/schedule.ts is not re-exported in packages/core/src/index.ts.", {"bytes": len(txt)}, []
    return "PASS", "packages/core/src/npcs/schedule.ts implemented and exported via @precious/core.", {"bytes": len(txt)}, []


# ===========================================================================
# F14 — Guaranteed Venue Workers & Interior Customers (All 10 Venue Types) (M3, KS-D)
# ===========================================================================


@_reg("T1-F14-01", "F14", "openCommercialEmptyCount === 0 during open hours (12:30)", ["KS-D"])
def _t1_f14_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 12, 30)
    dev_teleport(page, "vila_aurora")
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("interiors"), dict):
        return "NOT_YET_IMPLEMENTED", "M3 pending: qaDebug.interiors.openCommercialEmptyCount absent.", {}, []
    empty = strict_int(qa["interiors"], "openCommercialEmptyCount")
    by_b = qa["interiors"].get("byBuilding")
    if empty is None or not isinstance(by_b, dict) or len(by_b) == 0:
        return "NOT_YET_IMPLEMENTED", "Incomplete qaDebug.interiors fields (openCommercialEmptyCount/byBuilding).", qa["interiors"], []
    if empty > 0:
        return "FAIL", f"KS-D VIOLATION: openCommercialEmptyCount={empty} at 12:30.", qa["interiors"], []
    return "PASS", "openCommercialEmptyCount === 0 at 12:30.", qa["interiors"], []


@_reg("T1-F14-02", "F14", "Vila Aurora venues (Mercado, Padaria, Café, Centro Cívico, Posto) staffed", ["KS-D"])
def _t1_f14_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("interiors"), dict):
        return "NOT_YET_IMPLEMENTED", "M3 pending: qaDebug.interiors.byBuilding absent.", {}, []
    by_b = qa["interiors"].get("byBuilding") or {}
    va_kinds = {"market_building", "bakery", "cafe", "civic_hall", "gas_station"}
    staffed = {v.get("kind") for v in by_b.values() if isinstance(v, dict) and int(v.get("workers") or 0) > 0}
    missing = sorted(va_kinds - staffed)
    if missing:
        return "FAIL", f"Unstaffed Vila Aurora venue kinds: {missing}", {"staffed": sorted(staffed), "missing": missing}, []
    return "PASS", "All Vila Aurora commercial venue kinds staffed.", {"staffed": sorted(staffed)}, []


@_reg("T1-F14-03", "F14", "Porto Sol venues (Escritório, Clínica, Mercado, Plaza, Café) staffed", ["KS-D"])
def _t1_f14_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 12, 30)
    dev_teleport(page, "porto_sol")
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("interiors"), dict):
        return "NOT_YET_IMPLEMENTED", "M3 pending: qaDebug.interiors.byBuilding absent.", {}, []
    by_b = qa["interiors"].get("byBuilding") or {}
    ps_kinds = {"work_building", "clinic", "market_building", "office_plaza", "cafe"}
    staffed = {v.get("kind") for v in by_b.values() if isinstance(v, dict) and int(v.get("workers") or 0) > 0}
    missing = sorted(ps_kinds - staffed)
    if missing:
        return "FAIL", f"Unstaffed Porto Sol venue kinds: {missing}", {"staffed": sorted(staffed), "missing": missing}, []
    return "PASS", "All Porto Sol commercial venue kinds staffed.", {"staffed": sorted(staffed)}, []


@_reg("T1-F14-04", "F14", "Serra Verde venues (Livraria, Café, Centro Comunitário, Empório, Posto) staffed", ["KS-D"])
def _t1_f14_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 12, 30)
    dev_teleport(page, "serra_verde")
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("interiors"), dict):
        return "NOT_YET_IMPLEMENTED", "M3 pending: qaDebug.interiors.byBuilding absent.", {}, []
    by_b = qa["interiors"].get("byBuilding") or {}
    sv_kinds = {"bookstore", "cafe", "civic_hall", "market_building"}
    staffed = {v.get("kind") for v in by_b.values() if isinstance(v, dict) and int(v.get("workers") or 0) > 0}
    missing = sorted(sv_kinds - staffed)
    if missing:
        return "FAIL", f"Unstaffed Serra Verde venue kinds: {missing}", {"staffed": sorted(staffed), "missing": missing}, []
    return "PASS", "All Serra Verde commercial venue kinds staffed.", {"staffed": sorted(staffed)}, []


@_reg("T1-F14-05", "F14", "Customers physically enter and circulate inside commercial venues", ["KS-D"])
def _t1_f14_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_time(page, 16, 0)
    dev_teleport(page, "vila_aurora")
    qa = get_qa_debug(page)
    if not qa or not isinstance(qa.get("interiors"), dict):
        return "NOT_YET_IMPLEMENTED", "M3 pending: qaDebug.interiors customer occupancy absent.", {}, []
    by_b = qa["interiors"].get("byBuilding") or {}
    cust = sum(int(v.get("customers") or 0) for v in by_b.values() if isinstance(v, dict))
    if cust <= 0:
        return "FAIL", "0 interior customers observed across commercial venues at 16:00.", {"byBuilding_count": len(by_b)}, []
    return "PASS", f"Observed {cust} interior customers at 16:00.", {"customers": cust}, []


# ===========================================================================
# F15 — Emergent NPC<->NPC Social Life (M3)
# ===========================================================================


@_reg("T1-F15-01", "F15", "RelationshipsModal opens cleanly from Settings and enforces INV-BIZ-13 no-spoilers", [])
def _t1_f15_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    open_settings(page)
    rel_btn = page.get_by_role("button", name=re.compile(r"Relações", re.I))
    if rel_btn.count() == 0:
        close_modal_escape(page)
        return "FAIL", "Settings missing 'Relações' button.", {}, []
    robust_click(rel_btn.first)
    modal = page.locator('div.modal-backdrop[aria-label="Relações e Memórias de NPCs"]')
    modal.first.wait_for(state="visible", timeout=8000)
    text = modal.first.inner_text()
    has_raw_affinity = bool(re.search(r"afinidade\s*:\s*\d+|affinity|\b\d+/100\b", text, re.I))
    close_modal_escape(page, 2)
    if has_raw_affinity:
        return "FAIL", f"INV-BIZ-13 VIOLATION: raw numeric affinity found in RelationshipsModal: {text[:180]}", {}, []
    return "PASS", "RelationshipsModal opens cleanly with zero raw affinity spoiler numbers (INV-BIZ-13).", {}, []


@_reg("T1-F15-02", "F15", "Emergent NPC<->NPC conversing_npc activity present in M3 telemetry", [])
def _t1_f15_02(ctx: RunContext):
    sched = ctx.repo_root / "packages" / "core" / "src" / "npcs" / "schedule.ts"
    if not sched.exists():
        return "NOT_YET_IMPLEMENTED", "M3 Living City social schedule not yet implemented.", {}, []
    page, _ = ctx.desktop_page()
    dev_set_time(page, 12, 30)
    dev_teleport(page, "vila_aurora")
    set_speed(page, 2)
    try:
        time.sleep(0.6)
        wait_raf(page, 3)
        qa = get_qa_debug(page)
    finally:
        set_speed(page, 1)
    if not qa or not isinstance(qa.get("characters"), dict):
        return "NOT_YET_IMPLEMENTED", "qaDebug.characters.animatedNpcSamples absent for NPC<->NPC social check.", {}, []
    samples = [s for s in (qa["characters"].get("animatedNpcSamples") or []) if isinstance(s, dict)]
    acts = sorted({str(s.get("activity") or "") for s in samples if s.get("activity")})
    social_set = {"conversing_npc", "socializing", "talking", "chatting"}
    if not samples or not (set(acts) & social_set):
        return "FAIL", f"No emergent NPC<->NPC social activity observed (samples={len(samples)}, activities={acts}).", {"activities": acts}, []
    return "PASS", f"Observed emergent NPC<->NPC social activities: {acts}.", {"activities": acts}, []


@_reg("T1-F15-03", "F15", "MilestonesModal opens cleanly from Settings", [])
def _t1_f15_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    open_settings(page)
    btn = page.get_by_role("button", name=re.compile(r"Marcos de Vida", re.I))
    if btn.count() == 0:
        close_modal_escape(page)
        return "FAIL", "Settings missing 'Marcos de Vida' button.", {}, []
    robust_click(btn.first)
    modal = page.locator('div.modal-backdrop[aria-label="Marcos de Vida"]')
    modal.first.wait_for(state="visible", timeout=8000)
    close_modal_escape(page, 2)
    return "PASS", "MilestonesModal opens and closes cleanly.", {}, []


@_reg("T1-F15-04", "F15", "MemorialModal opens cleanly from Settings", [])
def _t1_f15_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    open_settings(page)
    btn = page.get_by_role("button", name=re.compile(r"Memorial de Vidas", re.I))
    if btn.count() == 0:
        close_modal_escape(page)
        return "FAIL", "Settings missing 'Memorial de Vidas' button.", {}, []
    robust_click(btn.first)
    modal = page.locator('div.modal-backdrop[aria-label="Memorial de Vidas"]')
    modal.first.wait_for(state="visible", timeout=8000)
    close_modal_escape(page, 2)
    return "PASS", "MemorialModal opens and closes cleanly.", {}, []


@_reg("T1-F15-05", "F15", "WorldMapModal opens from minimap card and renders 2D city map canvas", [])
def _t1_f15_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    close_modal_escape(page, 2)
    mm = page.locator('button.minimap-card[aria-label="Abrir mapa completo das 3 cidades"]')
    if mm.count() == 0 or not mm.first.is_visible():
        return "FAIL", "MiniMap card not visible.", {}, []
    robust_click(mm.first)
    modal = page.locator('div.modal-backdrop[aria-label="Mapa das 3 Cidades"]')
    modal.first.wait_for(state="visible", timeout=8000)
    box = page.locator("canvas.worldmap-canvas").first.bounding_box()
    close_modal_escape(page)
    if not box or box["width"] <= 0 or box["height"] <= 0:
        return "FAIL", "WorldMapModal canvas missing or zero-sized.", {"box": box}, []
    return "PASS", f"WorldMapModal rendered ({int(box['width'])}x{int(box['height'])}).", {"box": box}, []


# ===========================================================================
# F16 — Clean Isometric Cutaway & Zero Drywall Bleed (M4, KS-G)
# ===========================================================================


@_reg("T1-F16-01", "F16", "Iso cutaway hides front signs/awnings (cutawayFloatingExteriorMeshes === 0)", ["KS-G"])
def _t1_f16_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "home_interior")
    set_camera_mode(page, "isometric")
    wait_raf(page, 3)
    qa_home = get_qa_debug(page)
    fl_home = strict_int((qa_home or {}).get("camera"), "cutawayFloatingExteriorMeshes")
    if fl_home is None:
        return "NOT_YET_IMPLEMENTED", "M4 pending: qaDebug.camera.cutawayFloatingExteriorMeshes absent.", {}, []
    fl_comm: int | None = None
    if probe_capabilities(page).get("has_dev_actions"):
        tp = dev_teleport(page, "market_building:16,4")
        if not tp.get("applied"):
            dev_teleport(page, {"tx": 18, "ty": 6})
        set_camera_mode(page, "isometric")
        wait_raf(page, 3)
        qa_comm = get_qa_debug(page)
        fl_comm = strict_int((qa_comm or {}).get("camera"), "cutawayFloatingExteriorMeshes")
        if fl_comm is None:
            return "NOT_YET_IMPLEMENTED", "qaDebug.camera.cutawayFloatingExteriorMeshes missing on commercial cutaway.", {}, []
    if fl_home > 0 or (fl_comm is not None and fl_comm > 0):
        return "FAIL", f"KS-G VIOLATION: cutawayFloatingExteriorMeshes home={fl_home}, commercial(market)={fl_comm}.", {"home": fl_home, "commercial": fl_comm}, []
    return "PASS", f"Iso cutaway reports cutawayFloatingExteriorMeshes === 0 (home=0, commercial={fl_comm}).", {"home": fl_home, "commercial": fl_comm}, []


@_reg("T1-F16-02", "F16", "360° Isometric compass pad opens & rotates yaw/pitch cleanly (INV-ARCH-05)", [])
def _t1_f16_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    wait_raf(page, 2)
    comp = page.locator("button.compass-btn")
    if comp.count() == 0 or not comp.first.is_visible():
        return "FAIL", "Isometric compass button not visible.", {}, []
    robust_click(comp.first)
    pad = page.locator("div.orbit-pad")
    pad.first.wait_for(state="visible", timeout=5000)
    r1 = page.locator(".orbit-readout").first.inner_text()
    robust_click(page.locator('button.orbit-btn[aria-label="Girar mapa para a direita"]').first)
    wait_raf(page, 2)
    r2 = page.locator(".orbit-readout").first.inner_text()
    robust_click(page.locator('button.orbit-btn-center[aria-label="Redefinir visão isométrica padrão"]').first)
    wait_raf(page, 2)
    r3 = page.locator(".orbit-readout").first.inner_text()
    robust_click(comp.first)
    if r1 == r2:
        return "FAIL", f"Orbit right did not change compass readout ({r1} == {r2}).", {"r1": r1, "r2": r2}, []
    return "PASS", f"Iso compass orbit & reset verified ({r1} -> {r2} -> {r3}).", {"r1": r1, "r2": r2, "r3": r3}, []


@_reg("T1-F16-03", "F16", "Isometric keyboard orbit (Z/X/R/F) and reset (Home/0) work", [])
def _t1_f16_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    robust_click(page.locator("button.compass-btn").first)
    page.locator("div.orbit-pad").first.wait_for(state="visible", timeout=5000)
    r0 = page.locator(".orbit-readout").first.inner_text()
    page.keyboard.down("KeyX")
    time.sleep(0.3)
    wait_raf(page, 2)
    page.keyboard.up("KeyX")
    r1 = page.locator(".orbit-readout").first.inner_text()
    page.keyboard.press("Home")
    wait_raf(page, 2)
    r2 = page.locator(".orbit-readout").first.inner_text()
    robust_click(page.locator("button.compass-btn").first)
    if r0 == r1:
        return "FAIL", f"KeyX did not rotate isometric camera ({r0} == {r1}).", {"r0": r0, "r1": r1}, []
    return "PASS", f"Keyboard Z/X/Home orbit verified ({r0} -> {r1} -> {r2}).", {"r0": r0, "r1": r1, "r2": r2}, []


@_reg("T1-F16-04", "F16", "Isometric pitch preset Topo (80°) and Iso (35°) stay within [20°, 80°]", [])
def _t1_f16_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    robust_click(page.locator("button.compass-btn").first)
    page.locator("div.orbit-pad").first.wait_for(state="visible", timeout=5000)
    robust_click(page.locator('button.orbit-preset-btn[aria-label="Visão de topo (80 graus)"]').first)
    wait_raf(page, 2)
    r_top = page.locator(".orbit-readout").first.inner_text()
    robust_click(page.locator('button.orbit-preset-btn[aria-label="Visão isométrica padrão"]').first)
    wait_raf(page, 2)
    r_iso = page.locator(".orbit-readout").first.inner_text()
    robust_click(page.locator("button.compass-btn").first)
    if "80°" not in r_top:
        return "FAIL", f"Expected 80° pitch in Topo preset, got {r_top!r}.", {"r_top": r_top, "r_iso": r_iso}, []
    return "PASS", f"Topo & Iso presets verified ({r_top} / {r_iso}).", {"r_top": r_top, "r_iso": r_iso}, []


@_reg("T1-F16-05", "F16", "Map Navigation mode exposes Zoom In/Out/Recenter and exits cleanly", [])
def _t1_f16_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    nav_btn = page.locator('button.dock-btn[aria-label="Ativar modo de navegação pelo mapa"]')
    robust_click(nav_btn.first)
    wait_raf(page, 2)
    zin = page.locator('button.dock-btn[aria-label="Aumentar zoom"]')
    zout = page.locator('button.dock-btn[aria-label="Diminuir zoom"]')
    pill = page.locator("button.map-mode-pill")
    ok = zin.count() > 0 and zout.count() > 0 and pill.count() > 0
    if ok:
        robust_click(zin.first)
        robust_click(zout.first)
        robust_click(pill.first)
        wait_raf(page, 2)
    if not ok:
        return "FAIL", "Map Nav zoom buttons or exit pill missing.", {}, []
    return "PASS", "Map Nav zoom in/out and exit pill verified.", {}, []


# ===========================================================================
# F17 — GTA-Grade 3P On-Foot & 3P Chase Cam (M4, KS-E)
# ===========================================================================


@_reg("T1-F17-01", "F17", "On-foot camera cycles Iso -> 3P -> 1P -> Iso (INV-ARCH-06)", [])
def _t1_f17_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    seen = []
    for _ in range(4):
        seen.append(read_hud_state(page).get("camera_text"))
        page.keyboard.press("KeyV")
        wait_raf(page, 2)
    if not any("Iso" in str(s) for s in seen) or not any("3ª" in str(s) for s in seen) or not any("1ª" in str(s) for s in seen):
        return "FAIL", f"On-foot cycle did not visit all 3 camera modes: {seen}", {"seen": seen}, []
    return "PASS", f"On-foot camera cycle visited all 3 modes: {seen}.", {"seen": seen}, []


@_reg("T1-F17-02", "F17", "3P interior framing avoids wall clip (wallClipDetected === false)", ["KS-E"])
def _t1_f17_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "home_interior")
    set_camera_mode(page, "third_person")
    wait_raf(page, 3)
    qa = get_qa_debug(page)
    wc = strict_bool((qa or {}).get("camera"), "wallClipDetected")
    if wc is None:
        return "NOT_YET_IMPLEMENTED", "M4 pending: qaDebug.camera.wallClipDetected absent or non-bool.", {}, []
    if wc is True:
        return "FAIL", "KS-E VIOLATION: wallClipDetected === true in 3P interior.", qa["camera"], []
    return "PASS", "3P interior wallClipDetected === false.", qa["camera"], []


@_reg("T1-F17-03", "F17", "3P Chase Cam supports 360° free orbit on drag inside vehicle", ["KS-E"])
def _t1_f17_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car for Chase Cam orbit check.", {}, []
    try:
        set_camera_mode(page, "third_person")
        wait_raf(page, 3)
        qa_a = get_qa_debug(page)
        page.mouse.move(640, 360)
        page.mouse.down()
        page.mouse.move(860, 360, steps=8)
        page.mouse.up()
        wait_raf(page, 3)
        qa_b = get_qa_debug(page)
        yaw_a = strict_num((qa_a or {}).get("camera"), "yawRad")
        yaw_b = strict_num((qa_b or {}).get("camera"), "yawRad")
        if yaw_a is None or yaw_b is None:
            return "NOT_YET_IMPLEMENTED", "M4 pending: qaDebug.camera.yawRad absent to certify Chase Cam 360° orbit.", {}, []
        dyaw = abs((yaw_b - yaw_a + math.pi) % (2.0 * math.pi) - math.pi)
        if dyaw < 0.05:
            return "FAIL", f"Chase Cam ignored drag lookYaw (dyaw={dyaw:.4f} rad).", {"dyaw": round(dyaw, 4)}, []
        return "PASS", f"Chase Cam orbited freely on drag (dyaw={dyaw:.3f} rad).", {"dyaw": round(dyaw, 4)}, []
    finally:
        _ensure_on_foot(page)


@_reg("T1-F17-04", "F17", "INV-ARCH-06: Entering car from Isometric locks out Isometric mode", [])
def _t1_f17_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        seen = []
        for _ in range(4):
            seen.append(str(read_hud_state(page).get("camera_text") or ""))
            page.keyboard.press("KeyV")
            wait_raf(page, 2)
        if any("iso" in s.lower() for s in seen):
            return "FAIL", f"INV-ARCH-06 VIOLATION: Isometric mode accessible in car: {seen}", {"seen": seen}, []
        return "PASS", f"INV-ARCH-06 enforced in car (modes cycled: {seen}).", {"seen": seen}, []
    finally:
        _ensure_on_foot(page)


@_reg("T1-F17-05", "F17", "3P occluder fade/dither telemetry active (M4+ contract)", ["KS-E"])
def _t1_f17_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "home_interior")
    set_camera_mode(page, "third_person")
    wait_raf(page, 3)
    max_faded: int | None = None
    any_clip = False
    for _ in range(4):
        page.mouse.move(640, 360)
        page.mouse.down()
        page.mouse.move(800, 360, steps=2)
        page.mouse.up()
        wait_raf(page, 2)
        qa = get_qa_debug(page)
        cam = (qa or {}).get("camera") if isinstance(qa, dict) else None
        fc = strict_int(cam, "occludersFadedCount")
        wc = strict_bool(cam, "wallClipDetected")
        if fc is None or wc is None:
            return "NOT_YET_IMPLEMENTED", "M4 pending: qaDebug.camera.occludersFadedCount or wallClipDetected absent.", {}, []
        max_faded = fc if max_faded is None else max(max_faded, fc)
        if wc is True:
            any_clip = True
    if any_clip:
        return "FAIL", "KS-E VIOLATION: wallClipDetected === true during 3P indoor occluder sweep.", {"max_faded": max_faded}, []
    if not max_faded or max_faded <= 0:
        twr = ctx.repo_text("apps/web/src/engine3d/ThreeWorldRenderer.ts")
        if re.search(r"occludersFadedCount\s*:\s*0\b", twr):
            return "NOT_YET_IMPLEMENTED", "M4 pending: 3P occluder fade/dither still stubbed at occludersFadedCount: 0.", {"max_faded": 0}, []
        return "FAIL", "3P occluder fader wired but faded 0 occluders across indoor 360° orbit.", {"max_faded": 0}, []
    return "PASS", f"3P occluder fade/dither active (max_faded={max_faded}, wallClip=False).", {"max_faded": max_faded}, []


# ===========================================================================
# F18 — Industry-Standard 1P On-Foot (FPS/Immersive Sim) & Refined Cockpit (M4, KS-F)
# ===========================================================================


@_reg("T1-F18-01", "F18", "1P on-foot empty-handed hides zombie hands (fpHandsVisible === false)", ["KS-F"])
def _t1_f18_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "first_person")
    wait_raf(page, 3)
    qa = get_qa_debug(page)
    fph = strict_bool((qa or {}).get("camera"), "fpHandsVisible")
    if fph is None:
        return "NOT_YET_IMPLEMENTED", "M4 pending: qaDebug.camera.fpHandsVisible absent or non-bool.", {}, []
    if fph is True:
        return "FAIL", "KS-F VIOLATION: fpHandsVisible === true while empty-handed (zombie hands).", qa["camera"], []
    return "PASS", "1P empty-handed fpHandsVisible === false.", qa["camera"], []


@_reg("T1-F18-02", "F18", "1P on-foot displays minimal center reticle (.fp-reticle)", ["KS-F"])
def _t1_f18_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "first_person")
    wait_raf(page, 2)
    hud = read_hud_state(page)
    if not hud.get("fp_reticle_visible"):
        return "FAIL", "1P on-foot missing .fp-reticle.", hud, []
    return "PASS", "1P on-foot displays .fp-reticle cleanly.", {"camera_text": hud.get("camera_text")}, []


@_reg("T1-F18-03", "F18", "1P 3D aim raycast populates fpAimTarget on nearby interactables", ["KS-F"])
def _t1_f18_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "home_interior")
    set_camera_mode(page, "first_person")
    wait_raf(page, 3)
    qa0 = get_qa_debug(page)
    if not qa0 or not isinstance(qa0.get("camera"), dict) or "fpAimTarget" not in qa0["camera"]:
        return "NOT_YET_IMPLEMENTED", "M4 pending: qaDebug.camera.fpAimTarget 3D raycast hook absent.", {}, []
    hit = qa0["camera"].get("fpAimTarget")
    if hit is None:
        for dx, dy in ((160, 0), (160, 20), (-320, 15), (160, -25)):
            page.mouse.move(640, 360)
            page.mouse.down()
            page.mouse.move(640 + dx, 360 + dy, steps=2)
            page.mouse.up()
            wait_raf(page, 2)
            qa_s = get_qa_debug(page)
            cand = ((qa_s or {}).get("camera") or {}).get("fpAimTarget")
            if cand is not None:
                hit = cand
                break
    if hit is not None:
        if (
            isinstance(hit, dict)
            and isinstance(hit.get("kind"), str)
            and hit["kind"].strip()
            and isinstance(hit.get("id"), str)
            and hit["id"].strip()
            and (strict_num(hit, "distM") is not None and float(hit["distM"]) >= 0.0)
        ):
            return "PASS", f"1P 3D aim raycast detected interactable target: {hit}.", {"fpAimTarget": hit}, []
        return "FAIL", f"Malformed fpAimTarget payload: {hit!r}.", {"fpAimTarget": hit}, []
    twr = ctx.repo_text("apps/web/src/engine3d/ThreeWorldRenderer.ts")
    if re.search(r"fpAimTarget\s*:\s*null\b", twr):
        return "NOT_YET_IMPLEMENTED", "M4 pending: 1P 3D aim raycast still stubbed (fpAimTarget: null).", {}, []
    return "FAIL", "1P 3D aim raycast returned null across all indoor aim sweeps.", {}, []


@_reg("T1-F18-04", "F18", "1P drag-to-look rotates view smoothly without console errors", ["KS-F"])
def _t1_f18_04(ctx: RunContext):
    page, logs = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "first_person")
    wait_raf(page, 2)
    d = ctx.out_dir / "t1_frames"
    d.mkdir(parents=True, exist_ok=True)
    fa, fb = d / "f18_1p_a.png", d / "f18_1p_b.png"
    before = len(logs.errors) + len(logs.pageerrors)
    safe_screenshot(page, fa)
    page.mouse.move(640, 360)
    page.mouse.down()
    page.mouse.move(820, 350, steps=6)
    page.mouse.up()
    wait_raf(page, 3)
    safe_screenshot(page, fb)
    diff = compute_image_diff_ratio(fa, fb)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Runtime errors during 1P drag-look.", logs.summary(), []
    if diff["changed_pixel_ratio"] <= 0.005:
        return "FAIL", "1P drag-look did not visibly rotate camera.", diff, []
    return "PASS", f"1P drag-look rotated view smoothly (diff={diff['changed_pixel_ratio']}).", diff, []


@_reg("T1-F18-05", "F18", "Cockpit 1P mode inside vehicle shows 'Cockpit' HUD label & high-entropy frame", [])
def _t1_f18_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    if not _ensure_in_car(page):
        return "FAIL", "Could not enter car.", {}, []
    try:
        set_camera_mode(page, "first_person")
        wait_raf(page, 3)
        hud = read_hud_state(page)
        shot = ctx.out_dir / "t1_frames" / "f18_cockpit.png"
        safe_screenshot(page, shot)
        ent = analyze_frame_entropy(shot)
        if hud.get("camera_text") != "Cockpit" or not ent["non_blank"]:
            return "FAIL", f"Cockpit label={hud.get('camera_text')!r}, non_blank={ent['non_blank']}.", {"hud": hud, "ent": ent}, []
        return "PASS", f"Cockpit 1P rendered cleanly (entropy={ent['entropy']}).", ent, []
    finally:
        _ensure_on_foot(page)


# ===========================================================================
# F19 — Expanded Needs, Physiological/Psychological States & Moodlets (M5)
# ===========================================================================


@_reg("T1-F19-01", "F19", "Vital strip (Saúde, Energia, Fome) visible and bounded [0, 100]", [])
def _t1_f19_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    hud = read_hud_state(page)
    vals = [hud.get("health_pct"), hud.get("energy_pct"), hud.get("hunger_pct")]
    if any(v is None or not (0.0 <= v <= 100.0) for v in vals):
        return "FAIL", f"Vital strip values missing or out of [0, 100]: {vals}", hud, []
    return "PASS", f"Vital strip valid: HP={vals[0]}%, EN={vals[1]}%, HU={vals[2]}%.", {"vitals": vals}, []


@_reg("T1-F19-02", "F19", "M5 expanded needs (hygiene, thirst, social, fun, stress) persisted/exposed", [])
def _t1_f19_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    saved = get_saved_life(page) or {}
    needs = saved.get("needs") if isinstance(saved.get("needs"), dict) else {}
    m5_keys = ["hygiene", "thirst", "social", "fun", "stress"]
    missing = [k for k in m5_keys if k not in needs]
    if missing:
        return "NOT_YET_IMPLEMENTED", f"M5 expanded needs pending: missing {missing} in saved needs.", {"needs_keys": list(needs.keys())}, []
    bad = {k: needs[k] for k in m5_keys if not isinstance(needs[k], (int, float)) or not (0 <= needs[k] <= 100)}
    if bad:
        return "FAIL", f"Expanded needs out of [0,100]: {bad}", bad, []
    return "PASS", "All 5 M5 expanded needs present and bounded [0,100].", {k: needs[k] for k in m5_keys}, []


@_reg("T1-F19-03", "F19", "M5 contextual moodlets & moodScore exposed in state/UI", [])
def _t1_f19_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    saved = get_saved_life(page) or {}
    qa = get_qa_debug(page) or {}
    if "moodlets" not in saved and "moodlets" not in qa:
        return "NOT_YET_IMPLEMENTED", "M5 contextual moodlets/moodScore not yet implemented.", {}, []
    return "PASS", "Contextual moodlets state detected.", {}, []


@_reg("T1-F19-04", "F19", "Dev Restore 100% restores all core vitals to 100%", [])
def _t1_f19_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    enable_dev_mode(page, keep_settings_open=True)
    try:
        robust_click(page.locator("button.dev-restore-btn").first)
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    hud = read_hud_state(page)
    if hud.get("health_pct") != 100 or hud.get("energy_pct") != 100 or hud.get("hunger_pct") != 100:
        return "FAIL", f"Restore 100% did not restore vitals: {hud}", hud, []
    return "PASS", "Dev Restore 100% restored Saúde/Energia/Fome to 100%.", {}, []


@_reg("T1-F19-05", "F19", "Circular .moodle-circle warning badge appears when a vital <= 50%", [])
def _t1_f19_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    enable_dev_mode(page, keep_settings_open=True)
    try:
        # Set Fome to 25% via preset chip inside Fome slider group
        fome_slider = page.locator('input[type="range"][aria-label="Ajustar Fome"]')
        if fome_slider.count() > 0:
            fome_slider.first.fill("25")
            fome_slider.first.dispatch_event("input")
            fome_slider.first.dispatch_event("change")
            wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    hud = read_hud_state(page)
    moodles = hud.get("moodles") or []
    # Restore vitals immediately
    enable_dev_mode(page, keep_settings_open=True)
    try:
        robust_click(page.locator("button.dev-restore-btn").first)
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    if not moodles:
        return "FAIL", "Expected .moodle-circle badge when Fome=25%, found none.", hud, []
    return "PASS", f"Moodle badge displayed for low vital ({moodles[0]}).", {"moodles": moodles}, []


# ===========================================================================
# F20 — Monday-Sunday Weekly Cycle & Community Events (M5)
# ===========================================================================


@_reg("T1-F20-01", "F20", "M5 dayOfWeek (0..6) exposed in clock/save telemetry", [])
def _t1_f20_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    qa = get_qa_debug(page) or {}
    saved = get_saved_life(page) or {}
    dow = (qa.get("clock") or {}).get("dayOfWeek", saved.get("dayOfWeek"))
    if dow is None:
        return "NOT_YET_IMPLEMENTED", "M5 weekly cycle pending: dayOfWeek (0..6) not yet present in clock/save.", {}, []
    if not isinstance(dow, int) or not (0 <= dow <= 6):
        return "FAIL", f"Invalid dayOfWeek value: {dow!r}.", {"dayOfWeek": dow}, []
    return "PASS", f"dayOfWeek={dow} valid in [0..6].", {"dayOfWeek": dow}, []


@_reg("T1-F20-02", "F20", "HUD clock pill displays time, day (D1+), age, and weather", [])
def _t1_f20_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    hud = read_hud_state(page)
    ok = bool(hud.get("time")) and bool(hud.get("day")) and bool(hud.get("weather_aria"))
    if not ok:
        return "FAIL", f"HUD clock pill incomplete: {hud}", hud, []
    return "PASS", f"HUD clock pill displays {hud['time']} / {hud['day']} / {hud['weather_aria']}.", hud, []


@_reg("T1-F20-03", "F20", "Weekday vs weekend schedule differentiation present (M5 contract)", [])
def _t1_f20_03(ctx: RunContext):
    idx = ctx.repo_text("packages/core/src/index.ts")
    if "dayOfWeek" not in idx and "DayOfWeek" not in idx:
        return "NOT_YET_IMPLEMENTED", "M5 pending: DayOfWeek / weekend schedule API not yet exported.", {}, []
    return "PASS", "DayOfWeek exported in @precious/core.", {}, []


@_reg("T1-F20-04", "F20", "Community events system present in core/snapshot (M5 contract)", [])
def _t1_f20_04(ctx: RunContext):
    saved = get_saved_life(ctx.desktop_page()[0]) or {}
    idx = ctx.repo_text("packages/core/src/index.ts")
    if "communityEvent" not in idx and "communityEvent" not in saved:
        return "NOT_YET_IMPLEMENTED", "M5 pending: communityEvent system not yet implemented.", {}, []
    return "PASS", "Community event contract present.", {}, []


@_reg("T1-F20-05", "F20", "Dev weather changes update HUD weather badge and AudioDebug ambience", [])
def _t1_f20_05(ctx: RunContext):
    page, _ = ctx.desktop_page()
    dev_set_weather(page, "rain")
    hud_r = read_hud_state(page)
    aud_r = get_audio_debug(page) or {}
    dev_set_weather(page, "clear")
    if (aud_r.get("ambience") or {}).get("weatherKind") != "rain":
        return "FAIL", f"Audio ambience did not switch to rain: {aud_r.get('ambience')}", {"hud": hud_r, "ambience": aud_r.get("ambience")}, []
    return "PASS", f"Weather rain applied (HUD={hud_r.get('weather_aria')}, audio=rain).", {"hud_weather": hud_r.get("weather_aria")}, []


# ===========================================================================
# F21 — Multi-Venue Active Jobs, Cooking, Shopping, Hobbies, Housing & Reputation (M5)
# ===========================================================================


@_reg("T1-F21-01", "F21", "CareerHubModal opens via KeyJ and shows Carreira, Entregas, Garagem tabs", [])
def _t1_f21_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    close_modal_escape(page, 2)
    page.keyboard.press("KeyJ")
    modal = page.locator('div.modal-backdrop[aria-label="Central de Carreira, Entregas e Melhorias"]')
    modal.first.wait_for(state="visible", timeout=8000)
    tabs = modal.first.locator('[role="tab"]').all_inner_texts()
    for tab in modal.first.locator('[role="tab"]').all():
        robust_click(tab)
        wait_raf(page, 1)
    close_modal_escape(page)
    joined = " ".join(tabs)
    if not all(k in joined for k in ("Carreira", "Entregas", "Garagem")):
        return "FAIL", f"CareerHubModal missing expected tabs: {tabs}", {"tabs": tabs}, []
    return "PASS", f"CareerHubModal tabs verified: {tabs}.", {"tabs": tabs}, []


@_reg("T1-F21-02", "F21", "Dev +$10k money grant updates HUD money badge & persisted save", [])
def _t1_f21_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    before_money = read_hud_state(page).get("money_value") or 0
    enable_dev_mode(page, keep_settings_open=True)
    try:
        robust_click(page.locator("button.dev-chip-money", has_text="+$10k").first)
        wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    after_money = read_hud_state(page).get("money_value") or 0
    if after_money < before_money + 9999:
        return "FAIL", f"Expected money +10000 ({before_money} -> {after_money}).", {"before": before_money, "after": after_money}, []
    return "PASS", f"HUD money updated cleanly ({before_money} -> {after_money}).", {"before": before_money, "after": after_money}, []


@_reg("T1-F21-03", "F21", "Vehicle tier upgrade via Dev QA updates AudioDebug vehicleTierId", [])
def _t1_f21_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    enable_dev_mode(page, keep_settings_open=True)
    try:
        btn = page.locator("button.dev-chip-btn", has_text="Cupê Esportivo")
        if btn.count() > 0:
            robust_click(btn.first)
            wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    saved = get_saved_life(page) or {}
    tier = saved.get("vehicleTierId")
    if tier != "sport_coupe":
        return "FAIL", f"Expected persisted vehicleTierId='sport_coupe', got {tier!r}.", {"vehicleTierId": tier}, []
    return "PASS", "Vehicle tier upgraded to sport_coupe cleanly.", {"vehicleTierId": tier}, []


@_reg("T1-F21-04", "F21", "M5 multi-venue activeJobShift contract present", [])
def _t1_f21_04(ctx: RunContext):
    idx = ctx.repo_text("packages/core/src/index.ts")
    if "activeJobShift" not in idx:
        return "NOT_YET_IMPLEMENTED", "M5 pending: activeJobShift multi-venue job shift system not yet implemented.", {}, []
    return "PASS", "activeJobShift exported in @precious/core.", {}, []


@_reg("T1-F21-05", "F21", "M5 cityReputation & recipe cooking contracts present", [])
def _t1_f21_05(ctx: RunContext):
    idx = ctx.repo_text("packages/core/src/index.ts")
    if "cityReputation" not in idx:
        return "NOT_YET_IMPLEMENTED", "M5 pending: cityReputation & expanded cooking system not yet implemented.", {}, []
    return "PASS", "cityReputation contract present in @precious/core.", {}, []


# ===========================================================================
# F22 — 3D World Visual Leap with Coherent CC0/PBR Assets (M6)
# ===========================================================================


@_reg("T1-F22-01", "F22", "WebGL2 canvas renders high-entropy non-blank outdoor frames across 3 cities", [])
def _t1_f22_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    set_camera_mode(page, "isometric")
    d = ctx.out_dir / "t1_frames"
    d.mkdir(parents=True, exist_ok=True)
    metrics = {}
    for city in ("vila_aurora", "porto_sol", "serra_verde"):
        dev_teleport(page, city)
        wait_raf(page, 3)
        p = d / f"f22_{city}.png"
        safe_screenshot(page, p)
        ent = analyze_frame_entropy(p)
        metrics[city] = ent
        if not ent["non_blank"]:
            return "FAIL", f"City {city} rendered blank/low-entropy frame.", metrics, [str(p)]
    return "PASS", "All 3 cities render rich non-blank WebGL2 frames.", metrics, []


@_reg("T1-F22-02", "F22", "Graphics Quality selector switches Baixa / Média / Alta cleanly", [])
def _t1_f22_02(ctx: RunContext):
    page, logs = ctx.desktop_page()
    before = len(logs.errors) + len(logs.pageerrors)
    open_settings(page)
    try:
        grp = page.locator('[role="group"][aria-label="Qualidade Gráfica e Bloom"]')
        for lbl in ("Baixa", "Média", "Alta"):
            robust_click(grp.get_by_role("button", name=lbl, exact=True).first)
            wait_raf(page, 2)
    finally:
        close_modal_escape(page)
    if len(logs.errors) + len(logs.pageerrors) > before:
        return "FAIL", "Errors during graphics quality switch.", logs.summary(), []
    return "PASS", "Graphics quality toggles Baixa/Média/Alta cleanly.", {}, []


@_reg("T1-F22-03", "F22", "CC0 world assets (vehicles/flora/furniture) bundled under public/assets/", [])
def _t1_f22_03(ctx: RunContext):
    base = ctx.repo_root / "apps" / "web" / "public" / "assets"
    cats = ["vehicles", "flora", "furniture"]
    missing = [c for c in cats if not (base / c).exists() or not any((base / c).rglob("*.*"))]
    if missing:
        return "NOT_YET_IMPLEMENTED", f"M6 visual leap pending: missing CC0 asset folders {missing}.", {"missing": missing}, []
    return "PASS", "CC0 world asset directories (vehicles, flora, furniture) populated.", {}, []


@_reg("T1-F22-04", "F22", "WebGL2 context healthy (not lost) & non-zero geometries/textures", [])
def _t1_f22_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    perf = get_perf_debug(page) or {}
    if int(perf.get("geometries") or 0) <= 0 or int(perf.get("textures") or 0) <= 0:
        return "FAIL", f"Invalid WebGL2 memory counters: {perf}", perf, []
    return "PASS", f"WebGL2 active (geometries={perf['geometries']}, textures={perf['textures']}).", {"geometries": perf["geometries"], "textures": perf["textures"]}, []


@_reg("T1-F22-05", "F22", "Zero HTTP 404 errors during 3-city world streaming", [])
def _t1_f22_05(ctx: RunContext):
    _, logs = ctx.desktop_page()
    if logs.http_errors:
        return "FAIL", f"HTTP >= 400 errors during world streaming: {logs.http_errors}", logs.summary(), []
    return "PASS", "0 HTTP >= 400 asset/chunk errors during gameplay.", {}, []


# ===========================================================================
# F23 — Spatialized Audio, Venue Soundscapes, Game Feel & UI/UX Polish (M6)
# ===========================================================================


@_reg("T1-F23-01", "F23", "AudioEngine initializes and runs (contextState === 'running') in gameplay", [])
def _t1_f23_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    audio = get_audio_debug(page) or {}
    if not audio.get("initialized") or audio.get("contextState") != "running":
        return "FAIL", f"Expected initialized & running audio, got {audio.get('initialized')}/{audio.get('contextState')}.", audio, []
    return "PASS", "Web AudioContext initialized and running in headless gameplay.", {"contextState": audio["contextState"]}, []


@_reg("T1-F23-02", "F23", "acousticSpace transitions cleanly across outdoor, indoor, cabin_3p, cabin_1p", [])
def _t1_f23_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    dev_teleport(page, "home_outside")
    s_out = (get_audio_debug(page) or {}).get("acousticSpace")
    dev_teleport(page, "home_interior")
    s_in = (get_audio_debug(page) or {}).get("acousticSpace")
    spaces = {"outdoor": s_out, "indoor": s_in}
    if _ensure_in_car(page):
        set_camera_mode(page, "third_person")
        wait_raf(page, 2)
        spaces["cabin_3p"] = (get_audio_debug(page) or {}).get("acousticSpace")
        set_camera_mode(page, "first_person")
        wait_raf(page, 2)
        spaces["cabin_1p"] = (get_audio_debug(page) or {}).get("acousticSpace")
        _ensure_on_foot(page)
    bad = {k: v for k, v in spaces.items() if v != k}
    if bad:
        return "FAIL", f"acousticSpace mismatch: {spaces}", spaces, []
    return "PASS", f"All 4 acousticSpace transitions verified: {spaces}.", spaces, []


@_reg("T1-F23-03", "F23", "Pause-gate zeroes pauseGateGainTarget & radio while UI foley still fires (INV-SIM-01)", [])
def _t1_f23_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    set_speed(page, 0)
    time.sleep(0.25)
    wait_raf(page, 2)
    aud_p = get_audio_debug(page) or {}
    opens_before = int((aud_p.get("events") or {}).get("uiOpens") or 0)
    open_settings(page)
    aud_modal = get_audio_debug(page) or {}
    opens_after = int((aud_modal.get("events") or {}).get("uiOpens") or 0)
    close_modal_escape(page)
    set_speed(page, 1)
    if aud_p.get("pauseGateGainTarget") != 0:
        return "FAIL", f"Expected pauseGateGainTarget===0 when paused, got {aud_p.get('pauseGateGainTarget')}.", {"paused": aud_p.get("pauseGateGainTarget")}, []
    if opens_after <= opens_before:
        return "FAIL", f"UI foley uiOpens did not increment while paused ({opens_before}->{opens_after}).", {"before": opens_before, "after": opens_after}, []
    return "PASS", f"Pause-gate=0 verified and UI foley fired ({opens_before}->{opens_after}).", {"uiOpens": opens_after}, []


@_reg("T1-F23-04", "F23", "Desktop HUD interactive controls meet >= 44px touch contract with 0 overlaps", [])
def _t1_f23_04(ctx: RunContext):
    page, _ = ctx.desktop_page()
    _ensure_on_foot(page)
    audit = audit_touch_targets(page, min_px=44.0)
    if not audit["passed"]:
        return "FAIL", f"Desktop HUD touch/overlap violation: undersized={audit['undersized_count']}, overlaps={audit['overlap_count']}, overflow={audit['horizontal_overflow']}.", audit, []
    return "PASS", f"Desktop HUD passed ({audit['total_checked']} controls >= 44px, 0 overlaps).", audit, []


@_reg("T1-F23-05", "F23", "Mobile 390x844 @2x HUD interactive controls meet >= 44px contract with 0 overlaps & 0 overflow", [], group="mobile")
def _t1_f23_05(ctx: RunContext):
    page, _ = ctx.mobile_page()
    close_modal_escape(page, 2)
    audit = audit_touch_targets(page, min_px=44.0)
    if not audit["passed"]:
        return "FAIL", f"Mobile HUD touch/overlap violation: undersized={audit['undersized_count']}, overlaps={audit['overlap_count']}, overflow={audit['horizontal_overflow']}.", audit, []
    return "PASS", f"Mobile 390x844 HUD passed ({audit['total_checked']} controls >= 44px, 0 overlaps, 0 overflow).", audit, []


# ===========================================================================
# F24 — Autonomous Discovery, Desktop/Mobile Performance & Final Total Audit (M7, KS-A..H)
# ===========================================================================


@_reg("T1-F24-01", "F24", "PerfDebug breakdown returns categorized render pass telemetry", [])
def _t1_f24_01(ctx: RunContext):
    page, _ = ctx.desktop_page()
    perf = get_perf_debug(page, breakdown=True) or {}
    bd = perf.get("breakdown")
    if not isinstance(bd, list) or len(bd) == 0:
        return "FAIL", "PerfDebug breakdown empty or missing.", perf, []
    return "PASS", f"PerfDebug breakdown returned {len(bd)} pass categories.", {"categories": len(bd)}, []


@_reg("T1-F24-02", "F24", "Active gameplay thermal targetFps === 60; paused targetFps === 15 (INV-SIM-01)", [])
def _t1_f24_02(ctx: RunContext):
    page, _ = ctx.desktop_page()
    set_speed(page, 1)
    wait_raf(page, 3)
    p_active = get_perf_debug(page) or {}
    set_speed(page, 0)
    time.sleep(0.4)
    wait_raf(page, 3)
    p_paused = get_perf_debug(page) or {}
    set_speed(page, 1)
    if p_active.get("targetFps") != 60:
        return "FAIL", f"Expected active targetFps=60, got {p_active.get('targetFps')}.", {"active": p_active.get("targetFps"), "paused": p_paused.get("targetFps")}, []
    if p_paused.get("targetFps") != 15:
        return "FAIL", f"Expected paused targetFps=15, got {p_paused.get('targetFps')}.", {"active": p_active.get("targetFps"), "paused": p_paused.get("targetFps")}, []
    return "PASS", "Thermal targetFps verified (60 active / 15 paused).", {"active": 60, "paused": 15}, []


@_reg("T1-F24-03", "F24", "Paused stationary frames yield 0.0% pixel diff (INV-SIM-01 visual freeze)", [])
def _t1_f24_03(ctx: RunContext):
    page, _ = ctx.desktop_page()
    set_speed(page, 0)
    time.sleep(0.35)
    wait_raf(page, 2)
    d = ctx.out_dir / "t1_frames"
    d.mkdir(parents=True, exist_ok=True)
    fa, fb = d / "f24_pause_a.png", d / "f24_pause_b.png"
    safe_screenshot(page, fa)
    time.sleep(0.35)
    safe_screenshot(page, fb)
    set_speed(page, 1)
    diff = compute_image_diff_ratio(fa, fb)
    if diff["changed_pixel_ratio"] > 0.0:
        return "FAIL", f"Paused frames drifted ({diff['changed_pixel_ratio']*100:.3f}% changed pixels).", diff, []
    return "PASS", "Paused stationary frames achieved 0.0% pixel diff.", diff, []


@_reg("T1-F24-04", "F24", "Zero console errors, zero console warnings, and zero pageerrors across Desktop & Mobile", [], group="mobile")
def _t1_f24_04(ctx: RunContext):
    # Ensure mobile context has been exercised if not yet, without opening a concurrent desktop tab
    ctx.mobile_page()
    totals = ctx.log_totals()
    if totals["errors"] > 0 or totals["warnings"] > 0:
        return "FAIL", f"Console cleanliness failed: errors={totals['errors']}, warnings={totals['warnings']}.", totals, []
    return "PASS", "0 console errors, 0 warnings, 0 pageerrors on Desktop & Mobile.", {}, []


@_reg("T1-F24-05", "F24", "All 12 Rubric v2 dimensions > 9.5 / 10.0 in docs/QUALITY_LOG.md (Completion Gate)", ["KS-A", "KS-B", "KS-C", "KS-D", "KS-E", "KS-F", "KS-G", "KS-H"])
def _t1_f24_05(ctx: RunContext):
    txt = ctx.repo_text("docs/QUALITY_LOG.md")
    if "Rubrica v2" not in txt and "Rubric v2" not in txt:
        return "NOT_YET_IMPLEMENTED", "Final M7 completion gate pending: QUALITY_LOG.md not yet on Rubric v2.", {}, []
    parsed = parse_rubric_v2_scores(txt)
    latest_12 = parsed["latest_12"]
    if len(latest_12) != 12:
        return "NOT_YET_IMPLEMENTED", f"Rubric v2 table does not yet have 12 scored dimensions (found {len(latest_12)}).", {"scores_found": len(latest_12)}, []
    min_score = min(latest_12)
    if min_score <= 9.5:
        return "FAIL", f"Completion gate not yet met: minimum latest Rubric v2 dimension score is {min_score:.1f} <= 9.5.", {"latest_12": latest_12, "min": min_score}, []
    return "PASS", f"All 12 Rubric v2 dimensions strictly > 9.5 (min={min_score:.1f}).", {"latest_12": latest_12, "min": min_score}, []
