#!/usr/bin/env python3
"""Unified CLI entrypoint for the Precious Opaque-Box E2E (Tiers 1-4) & Adversarial Live QA Suite.

Usage examples:
  PYTHONDONTWRITEBYTECODE=1 python3 -B e2e/run_e2e.py --list
  PYTHONDONTWRITEBYTECODE=1 python3 -B e2e/run_e2e.py --tier all --epoch baseline --allow-baseline-gaps
  PYTHONDONTWRITEBYTECODE=1 python3 -B e2e/run_e2e.py --tier 1 --feature F1,F2,F17 --base-url http://127.0.0.1:41799
"""
from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import argparse
import collections
import datetime
import json
import math
import time
from pathlib import Path
from typing import Any

_THIS_DIR = Path(__file__).resolve().parent
_REPO_ROOT = _THIS_DIR.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from e2e.adversarial_live_qa import run_adversarial_live_qa
from e2e.harness import (
    ALL_FEATURES,
    ALL_KILL_SWITCHES,
    DEFAULT_OUT_ROOT,
    FEATURE_NAMES,
    EphemeralViteServer,
    PlaywrightSession,
    TestResult,
    install_signal_cleanup_handlers,
    is_terminating,
    write_json_report,
)
from e2e.tiers import CaseSpec, RunContext, execute_case, get_all_cases


def _parse_tier_selection(raw: str) -> set[int]:
    val = raw.strip().lower()
    if val == "all":
        return {1, 2, 3, 4}
    out: set[int] = set()
    for part in val.split(","):
        part = part.strip()
        if part in {"1", "2", "3", "4"}:
            out.add(int(part))
        else:
            raise ValueError(f"Invalid --tier value: {raw!r} (expected 1|2|3|4|all)")
    return out


def _parse_feature_selection(raw: str | None) -> set[str] | None:
    if not raw:
        return None
    out: set[str] = set()
    for part in raw.split(","):
        f = part.strip().upper()
        if f not in ALL_FEATURES:
            raise ValueError(f"Unknown feature {f!r}; valid: F1..F24")
        out.add(f)
    return out


def _filter_cases(cases: list[CaseSpec], tiers: set[int], features: set[str] | None) -> list[CaseSpec]:
    return [c for c in cases if c.tier in tiers and (features is None or c.feature in features)]


def _print_catalog(cases: list[CaseSpec]) -> None:
    by_tier = collections.Counter(c.tier for c in cases)
    by_feat_t1 = collections.Counter(c.feature for c in cases if c.tier == 1)
    by_feat_t2 = collections.Counter(c.feature for c in cases if c.tier == 2)

    print("Precious Opaque-Box E2E Catalog")
    print("===============================")
    print(f"Total cases selected: {len(cases)}")
    for t in (1, 2, 3, 4):
        print(f"  Tier {t}: {by_tier.get(t, 0)} cases")
    print("\nFeature Coverage (F1-F24):")
    for f in ALL_FEATURES:
        print(f"  {f:>3} | T1={by_feat_t1.get(f, 0)} | T2={by_feat_t2.get(f, 0)} | {FEATURE_NAMES[f]}")
    print("\nCase List:")
    for c in cases:
        ks = ",".join(c.kill_switches) if c.kill_switches else "-"
        print(f"  [{c.id}] (T{c.tier} {c.feature} KS:{ks}) {c.title}")


def _build_summary(
    *,
    epoch: str,
    base_url: str,
    out_dir: Path,
    results: list[TestResult],
    live_qa_report: dict[str, Any] | None,
    elapsed_s: float,
) -> dict[str, Any]:
    status_counts = collections.Counter(r.status for r in results)
    by_tier: dict[str, dict[str, int]] = {}
    for t in (1, 2, 3, 4):
        sub = [r for r in results if r.tier == t]
        if sub:
            c = collections.Counter(r.status for r in sub)
            by_tier[f"tier{t}"] = {
                "total": len(sub),
                "PASS": c.get("PASS", 0),
                "FAIL": c.get("FAIL", 0),
                "NOT_YET_IMPLEMENTED": c.get("NOT_YET_IMPLEMENTED", 0),
                "ERROR": c.get("ERROR", 0),
            }

    by_feature: dict[str, dict[str, int]] = {}
    for f in ALL_FEATURES:
        sub = [r for r in results if r.feature == f]
        if sub:
            c = collections.Counter(r.status for r in sub)
            by_feature[f] = {
                "total": len(sub),
                "PASS": c.get("PASS", 0),
                "FAIL": c.get("FAIL", 0),
                "NOT_YET_IMPLEMENTED": c.get("NOT_YET_IMPLEMENTED", 0),
                "ERROR": c.get("ERROR", 0),
            }

    ks_rollup: dict[str, dict[str, Any]] = {}
    for ks in ALL_KILL_SWITCHES:
        related = [r for r in results if ks in r.kill_switches]
        fails = [r.id for r in related if r.status in ("FAIL", "ERROR")]
        nyis = [r.id for r in related if r.status == "NOT_YET_IMPLEMENTED"]
        if fails:
            st = "ACTIVE"
        elif nyis:
            st = "NOT_YET_IMPLEMENTED"
        elif related:
            st = "PASS"
        else:
            st = "NOT_TESTED"
        ks_rollup[ks] = {"status": st, "cases": len(related), "failing_ids": fails[:10], "nyi_ids": nyis[:10]}

    return {
        "epoch": epoch,
        "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "base_url": base_url,
        "out_dir": str(out_dir),
        "elapsed_s": round(elapsed_s, 2),
        "counts": {
            "total": len(results),
            "PASS": status_counts.get("PASS", 0),
            "FAIL": status_counts.get("FAIL", 0),
            "NOT_YET_IMPLEMENTED": status_counts.get("NOT_YET_IMPLEMENTED", 0),
            "ERROR": status_counts.get("ERROR", 0),
        },
        "by_tier": by_tier,
        "by_feature": by_feature,
        "kill_switches": ks_rollup,
        "live_qa_summary": (
            {
                "overall_status": live_qa_report["overall_status"],
                "kill_switches": {k: v["status"] for k, v in live_qa_report["kill_switches"].items()},
                "report_path": str(Path(live_qa_report["out_dir"]) / "live_qa_report.json"),
            }
            if live_qa_report
            else None
        ),
        "results": [r.to_dict() for r in results],
    }


def _render_summary_md(report: dict[str, Any]) -> str:
    c = report["counts"]
    lines = [
        f"# Precious E2E Suite Report — Epoch `{report['epoch']}`",
        "",
        f"- **Timestamp (UTC):** `{report['timestamp_utc']}`",
        f"- **Base URL:** `{report['base_url']}`",
        f"- **Elapsed:** `{report['elapsed_s']}s`",
        f"- **Totals:** `{c['total']}` cases — **{c['PASS']} PASS**, **{c['FAIL']} FAIL**, **{c['NOT_YET_IMPLEMENTED']} NOT_YET_IMPLEMENTED**, **{c['ERROR']} ERROR**",
        "",
        "## Scorecard by Tier",
        "",
        "| Tier | Total | PASS | FAIL | NOT_YET_IMPLEMENTED | ERROR |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for tier_name, stats in report["by_tier"].items():
        lines.append(
            f"| `{tier_name}` | {stats['total']} | {stats['PASS']} | {stats['FAIL']} | {stats['NOT_YET_IMPLEMENTED']} | {stats['ERROR']} |"
        )

    lines.extend(
        [
            "",
            "## Kill-Switch Rollup (`KS-A`–`KS-H`)",
            "",
            "| Kill-Switch | Status | Cases | Failing IDs | NYI IDs |",
            "|---|---|---:|---|---|",
        ]
    )
    for ks, info in report["kill_switches"].items():
        f_ids = ", ".join(info["failing_ids"]) or "-"
        n_ids = ", ".join(info["nyi_ids"][:5]) + ("..." if len(info["nyi_ids"]) > 5 else "") if info["nyi_ids"] else "-"
        lines.append(f"| `{ks}` | **{info['status']}** | {info['cases']} | {f_ids} | {n_ids} |")

    lines.extend(
        [
            "",
            "## Scorecard by Feature (`F1`–`F24`)",
            "",
            "| Feature | Name | Total | PASS | FAIL | NYI | ERROR |",
            "|---|---|---:|---:|---:|---:|---:|",
        ]
    )
    for f, stats in report["by_feature"].items():
        lines.append(
            f"| `{f}` | {FEATURE_NAMES[f]} | {stats['total']} | {stats['PASS']} | {stats['FAIL']} | {stats['NOT_YET_IMPLEMENTED']} | {stats['ERROR']} |"
        )

    failures = [r for r in report["results"] if r["status"] in ("FAIL", "ERROR")]
    if failures:
        lines.extend(["", "## Failures & Errors", ""])
        for r in failures:
            lines.append(f"- **`{r['id']}`** (`{r['status']}`, {r['feature']}): {r['title']} — {r['reason']}")
    lines.append("")
    return "\n".join(lines)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Precious Opaque-Box E2E Suite (Tiers 1-4) & Live QA CLI")
    parser.add_argument("--tier", default="all", help="Tiers to execute: 1|2|3|4|all or comma-separated (default: all)")
    parser.add_argument("--feature", default=None, help="Optional comma-separated feature filter, e.g. F1,F5,F17")
    parser.add_argument("--epoch", default="e2e_run", help="Epoch label for reports and default output dir")
    parser.add_argument("--out-dir", type=Path, default=None, help="Artifact output dir (strictly outside git)")
    parser.add_argument("--base-url", default=None, help="Existing Vite URL (if omitted, starts ephemeral Vite server)")
    parser.add_argument("--live-qa", action="store_true", help="Also run standalone adversarial_live_qa.py suite")
    parser.add_argument("--record-video", action="store_true", help="Record .webm video during continuous sim (S06 / Live QA)")
    parser.add_argument("--sim-seconds", type=float, default=None, help="Continuous simulation duration (default 60s; 10s with --quick)")
    parser.add_argument("--quick", action="store_true", help="Use shorter continuous sim window (10s) while still genuinely executing all selected cases")
    parser.add_argument("--check-ci", action="store_true", help="Execute pnpm typecheck/lint/test/build during CI-gated cases")
    parser.add_argument("--allow-baseline-gaps", action="store_true", help="Exit 0 when ERROR==0 even if FAIL/NOT_YET_IMPLEMENTED exist")
    parser.add_argument("--list", action="store_true", help="Print test catalog & counts and exit 0")
    args = parser.parse_args(argv)
    try:
        args.parsed_tiers = _parse_tier_selection(args.tier)
        args.parsed_features = _parse_feature_selection(args.feature)
    except ValueError as exc:
        parser.error(str(exc))
    if args.sim_seconds is not None and (not math.isfinite(args.sim_seconds) or args.sim_seconds <= 0):
        parser.error(f"--sim-seconds must be a finite number > 0 (got {args.sim_seconds})")
    return args


def main(argv: list[str] | None = None) -> int:
    install_signal_cleanup_handlers()
    args = parse_args(argv)
    tiers = args.parsed_tiers
    features = args.parsed_features
    all_cases = get_all_cases()
    selected = _filter_cases(all_cases, tiers, features)

    if args.list:
        try:
            _print_catalog(selected)
        except BrokenPipeError:
            pass
        return 0

    out_dir = Path(args.out_dir) if args.out_dir else (DEFAULT_OUT_ROOT / args.epoch)
    out_dir.mkdir(parents=True, exist_ok=True)
    sim_seconds = args.sim_seconds if args.sim_seconds is not None else (10.0 if args.quick else 60.0)

    t0 = time.monotonic()
    results: list[TestResult] = []
    live_qa_report: dict[str, Any] | None = None
    server_factory = None if args.base_url else (lambda: EphemeralViteServer(log_path=out_dir / "vite_e2e.log"))

    session = PlaywrightSession(headless=True)
    rctx = RunContext(
        session=session,
        base_url=args.base_url,
        server_factory=server_factory,
        out_dir=out_dir,
        quick=args.quick,
        sim_seconds=sim_seconds,
        record_video=args.record_video,
        check_ci=args.check_ci,
    )
    try:
        try:
            group_order = {"desktop": 0, "mobile": 1, "isolated": 2}
            exec_plan = sorted(selected, key=lambda c: group_order.get(c.group, 0))
            by_id: dict[str, TestResult] = {}
            for idx, spec in enumerate(exec_plan, start=1):
                if is_terminating():
                    break
                print(
                    f"[E2E] ({idx}/{len(exec_plan)}) START {spec.id} ({spec.group})",
                    file=sys.stderr,
                    flush=True,
                )
                res = execute_case(spec, rctx)
                if is_terminating():
                    break
                by_id[spec.id] = res
                print(
                    f"[E2E] ({idx}/{len(exec_plan)}) DONE  {spec.id} -> {res.status} ({res.duration_ms}ms)",
                    file=sys.stderr,
                    flush=True,
                )
            results = [by_id[spec.id] for spec in selected if spec.id in by_id]
        finally:
            rctx.close()
            session.close()

        if args.live_qa and not is_terminating():
            live_qa_report = run_adversarial_live_qa(
                epoch=args.epoch,
                out_dir=out_dir / "live_qa",
                base_url=rctx.ensure_base_url(),
                sim_seconds=sim_seconds,
                record_video=args.record_video,
                check_ci=args.check_ci,
            )
    finally:
        rctx.stop_server()

    elapsed_s = time.monotonic() - t0
    report = _build_summary(
        epoch=args.epoch,
        base_url=rctx.current_base_url,
        out_dir=out_dir,
        results=results,
        live_qa_report=live_qa_report,
        elapsed_s=elapsed_s,
    )
    write_json_report(out_dir / "e2e_report.json", report)
    (out_dir / "e2e_summary.md").write_text(_render_summary_md(report), encoding="utf-8")

    print(
        json.dumps(
            {
                "epoch": report["epoch"],
                "out_dir": report["out_dir"],
                "elapsed_s": report["elapsed_s"],
                "counts": report["counts"],
                "by_tier": report["by_tier"],
                "kill_switches": {k: v["status"] for k, v in report["kill_switches"].items()},
            },
            indent=2,
        )
    )

    counts = report["counts"]
    if counts["ERROR"] > 0:
        return 1
    if counts["FAIL"] == 0 and counts["NOT_YET_IMPLEMENTED"] == 0:
        if live_qa_report and live_qa_report["overall_status"] != "PASS" and not args.allow_baseline_gaps:
            return 1
        return 0
    if args.allow_baseline_gaps:
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
