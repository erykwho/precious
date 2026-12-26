# Precious — Independent Opaque-Box E2E & Adversarial Live QA Suite

This directory contains the requirement-driven, strictly opaque-box End-to-End (E2E) test suite and reusable Adversarial Live QA runner for **Precious**.

It exercises the real browser application (Desktop `1280×720 @1x` and Mobile `390×844 @2x`, `has_touch=True`) via Playwright Chromium (ANGLE SwiftShader WebGL 2.0 + headless Web Audio), `localStorage`, read-only `window.__precious*` telemetry hooks, Pillow multi-frame contact sheets, and public repository/CI checks — with **zero** imports of `packages/core/src/*` or `apps/web/src/*` internals.

---

## Structure

```text
e2e/
├── README.md                  # Operator & verifier guide
├── harness.py                 # Ephemeral Vite server, SwiftShader Playwright launcher, UI helpers, Pillow & FFmpeg utilities
├── adversarial_live_qa.py     # Reusable Adversarial Live QA Runner (4 dynamic protocols + Kill-Switches KS-A..KS-H)
├── run_e2e.py                 # Unified CLI for Tiers 1–4 + optional Live QA
└── tiers/
    ├── __init__.py            # CaseSpec registry & shared RunContext
    ├── tier1_features.py      # 120 cases (5 x 24 features F1–F24) — single-feature correctness
    ├── tier2_boundaries.py    # 120 cases (5 x 24 features F1–F24) — BVA & negative robustness
    ├── tier3_pairwise.py      # 24 cases — pairwise cross-feature interactions
    └── tier4_scenarios.py     # 10 scenarios (S01–S10) — multi-feature Desktop/Mobile journeys + dynamic QA workloads
```

---

## Prerequisites

- Python `3.12+` with `playwright` (`1.65+`) and `Pillow` (`13.0+`)
- Chromium installed via Playwright
- Node `22+` and `pnpm` dependencies installed (`pnpm install`)

Always run Python with `PYTHONDONTWRITEBYTECODE=1 python3 -B` so zero `__pycache__/` files ever pollute git.

---

## Usage Examples

### 1. List Full Test Catalog & Coverage Counts
```bash
PYTHONDONTWRITEBYTECODE=1 python3 -B e2e/run_e2e.py --list
```

### 2. Run Standalone Adversarial Live QA (Multi-Frame Animation, 60s Traffic/Pedestrians, 4-Hour Interiors, Cameras, Mobile, Audio, Perf)
```bash
PYTHONDONTWRITEBYTECODE=1 python3 -B e2e/adversarial_live_qa.py \
  --epoch epoch1_live_qa \
  --sim-seconds 60 \
  --record-video \
  --out-dir /home/antigravity/.gemini/jetski/scratch/teamwork_tmp/precious_qa/epoch1_live_qa
```

### 3. Run All 4 E2E Tiers (`274` Structured Cases)
```bash
# Strict completion-gate mode (exits non-zero if any FAIL, NOT_YET_IMPLEMENTED, or ERROR)
PYTHONDONTWRITEBYTECODE=1 python3 -B e2e/run_e2e.py \
  --tier all \
  --epoch final_audit \
  --check-ci \
  --out-dir /home/antigravity/.gemini/jetski/scratch/teamwork_tmp/precious_qa/final_audit

# Baseline / intermediate-epoch diagnostic mode (honestly reports FAIL & NOT_YET_IMPLEMENTED, exits 0 iff ERROR == 0)
PYTHONDONTWRITEBYTECODE=1 python3 -B e2e/run_e2e.py \
  --tier all \
  --quick \
  --allow-baseline-gaps \
  --epoch baseline_diag \
  --out-dir /home/antigravity/.gemini/jetski/scratch/teamwork_tmp/precious_qa/baseline_diag
```

### 4. Filter by Tier or Feature Against an Existing Server
```bash
PYTHONDONTWRITEBYTECODE=1 python3 -B e2e/run_e2e.py \
  --tier 1,2 \
  --feature F17,F18,F23 \
  --base-url http://127.0.0.1:41799 \
  --epoch cam_audio_check
```

---

## Status Semantics

Every case returns one of four explicit statuses:
- `PASS` — Requirement empirically verified on the live build.
- `FAIL` — Requirement or Kill-Switch empirically violated (quantitative metrics included).
- `NOT_YET_IMPLEMENTED` — Target M1+..M7 capability or telemetry hook is demonstrably absent on the tested epoch (non-passing for completion gates; never faked as `PASS`).
- `ERROR` — Unexpected runtime or harness crash (always causes non-zero exit).

---

## Artifact Hygiene

All generated reports (`e2e_report.json`, `e2e_summary.md`, `live_qa_report.json`, `live_qa_summary.md`), multi-frame Pillow contact sheets (`contact_sheets/*.png`), and WebM recordings (`videos/*.webm`) are written strictly outside the repository (default `/home/antigravity/.gemini/jetski/scratch/teamwork_tmp/precious_qa/<epoch>/`). Never commit temporary QA artifacts into git.
