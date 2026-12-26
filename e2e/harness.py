"""Opaque-box E2E & Adversarial Live QA harness for Precious.

Strictly uses public browser UI, DOM/ARIA, localStorage, read-only window telemetry
hooks, Pillow image analysis, and subprocess CI/Vite commands. Never imports from
packages/core/src or apps/web/src.
"""
from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import dataclasses
import json
import math
import os
import re
import shutil
import signal
import socket
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable, Iterable, Sequence

from PIL import Image, ImageChops, ImageDraw, ImageStat
from playwright.sync_api import Browser, BrowserContext, ConsoleMessage, Page, Playwright, Response, sync_playwright

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT_ROOT = Path("/home/antigravity/.gemini/jetski/scratch/teamwork_tmp/precious_qa")
FFMPEG_BIN = Path("/opt/ms-playwright/ffmpeg-1013/ffmpeg-linux")

CHROMIUM_ARGS: list[str] = [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
    "--enable-unsafe-swiftshader",
    "--disable-dev-shm-usage",
    "--no-sandbox",
    "--autoplay-policy=no-user-gesture-required",
]

DESKTOP_VIEWPORT = {"width": 1280, "height": 720}
MOBILE_VIEWPORT = {"width": 390, "height": 844}

VALID_STATUSES = {"PASS", "FAIL", "NOT_YET_IMPLEMENTED", "ERROR"}
ALL_FEATURES = [f"F{i}" for i in range(1, 25)]
ALL_KILL_SWITCHES = ["KS-A", "KS-B", "KS-C", "KS-D", "KS-E", "KS-F", "KS-G", "KS-H"]

FEATURE_NAMES: dict[str, str] = {
    "F1": "Repo & CI Hygiene",
    "F2": "Read-Only QA Telemetry & Audio Signal Tap",
    "F3": "Rubric v2 Reset & Honest Baseline QA",
    "F4": "CC0 Asset Pipeline, Loader & PWA Caching",
    "F5": "Realistic 3D Humanoid SkinnedMesh Characters",
    "F6": "Full Skeletal Animation Blend Tree & Zero Frozen LOD2",
    "F7": "Cohesive The Sims-Style 3D Portraits",
    "F8": "Unified Crosswalk & Stop-Line Source of Truth",
    "F9": "Sidewalk-Strict Pedestrian Routing, Curb Waiting & Separation",
    "F10": "Ackermann / Pure-Pursuit Traffic & Intersection Controller",
    "F11": "GTA-Grade Progressive Speed-Sensitive Player Driving",
    "F12": "2-Layer Living City Macro-Schedule & Active-Bubble Hydration",
    "F13": "Real Resident Homes & Fixing at_home Vanishing",
    "F14": "Guaranteed Venue Workers & Interior Customers (All 10 Venue Types)",
    "F15": "Emergent NPC<->NPC Social Life",
    "F16": "Clean Isometric Cutaway & Zero Drywall Bleed",
    "F17": "GTA-Grade 3P On-Foot & 3P Chase Cam",
    "F18": "Industry-Standard 1P On-Foot (FPS/Immersive Sim) & Refined Cockpit",
    "F19": "Expanded Needs, Physiological/Psychological States & Moodlets",
    "F20": "Monday-Sunday Weekly Cycle & Community Events",
    "F21": "Multi-Venue Active Jobs, Cooking, Shopping, Hobbies, Housing & Reputation",
    "F22": "3D World Visual Leap with Coherent CC0/PBR Assets",
    "F23": "Spatialized Audio, Venue Soundscapes, Game Feel & UI/UX Polish",
    "F24": "Autonomous Discovery, Desktop/Mobile Performance & Final Total Audit",
}

FIXED_VENUES: list[dict[str, Any]] = [
    {"id": "player_home", "kind": "player_home", "name": "Sua Casa", "city": "vila_aurora", "tx": 6, "ty": 7, "door": (6, 9)},
    {"id": "market_building:16,4", "kind": "market_building", "name": "Mercado da Esquina", "city": "vila_aurora", "tx": 18, "ty": 6, "door": (18, 8)},
    {"id": "bakery:24,6", "kind": "bakery", "name": "Padaria Pão Quente", "city": "vila_aurora", "tx": 26, "ty": 8, "door": (26, 10)},
    {"id": "cafe:18,27", "kind": "cafe", "name": "Café Aurora", "city": "vila_aurora", "tx": 20, "ty": 29, "door": (20, 31)},
    {"id": "civic_hall:31,7", "kind": "civic_hall", "name": "Centro Cívico Aurora", "city": "vila_aurora", "tx": 34, "ty": 9, "door": (34, 11)},
    {"id": "gas_station:42,11", "kind": "gas_station", "name": "Posto Sol", "city": "vila_aurora", "tx": 44, "ty": 12, "door": (44, 14)},
    {"id": "work_building:232,26", "kind": "work_building", "name": "Seu Trabalho", "city": "porto_sol", "tx": 234, "ty": 28, "door": (234, 30)},
    {"id": "market_building:232,44", "kind": "market_building", "name": "Mercado do Porto", "city": "porto_sol", "tx": 234, "ty": 46, "door": (234, 48)},
    {"id": "clinic:249,23", "kind": "clinic", "name": "Hospital Saúde Vital", "city": "porto_sol", "tx": 252, "ty": 25, "door": (252, 28)},
    {"id": "office_plaza:258,24", "kind": "office_plaza", "name": "Centro Comercial Porto Sol", "city": "porto_sol", "tx": 261, "ty": 26, "door": (261, 28)},
    {"id": "cafe:258,56", "kind": "cafe", "name": "Café do Cais", "city": "porto_sol", "tx": 260, "ty": 58, "door": (260, 60)},
    {"id": "gas_station:190,174", "kind": "gas_station", "name": "Posto da Serra", "city": "serra_verde", "tx": 192, "ty": 175, "door": (192, 177)},
    {"id": "bookstore:122,202", "kind": "bookstore", "name": "Livraria da Serra", "city": "serra_verde", "tx": 124, "ty": 204, "door": (124, 206)},
    {"id": "cafe:156,218", "kind": "cafe", "name": "Café da Serra", "city": "serra_verde", "tx": 158, "ty": 220, "door": (158, 222)},
    {"id": "civic_hall:164,218", "kind": "civic_hall", "name": "Centro Comunitário da Serra", "city": "serra_verde", "tx": 166, "ty": 220, "door": (166, 222)},
    {"id": "market_building:158,240", "kind": "market_building", "name": "Empório da Serra", "city": "serra_verde", "tx": 160, "ty": 242, "door": (160, 244)},
]

DEV_TELEPORT_LABELS: dict[str, str] = {
    "home_interior": "Casa (Dentro)",
    "home_outside": "Casa (Fora)",
    "vila_aurora": "Vila Aurora",
    "porto_sol": "Porto Sol",
    "serra_verde": "Serra Verde",
    "car": "Meu Carro",
}

WEATHER_LABELS: dict[str, str] = {
    "clear": "Céu Limpo",
    "overcast": "Nublado",
    "rain": "Chuva",
    "storm": "Tempestade",
}

# ---------------------------------------------------------------------------
# Data Models
# ---------------------------------------------------------------------------


@dataclasses.dataclass
class TestResult:
    id: str
    tier: int
    feature: str
    title: str
    kill_switches: list[str]
    status: str  # PASS | FAIL | NOT_YET_IMPLEMENTED | ERROR
    duration_ms: float
    metrics: dict[str, Any] = dataclasses.field(default_factory=dict)
    reason: str = ""
    artifacts: list[str] = dataclasses.field(default_factory=list)

    def __post_init__(self) -> None:
        if self.status not in VALID_STATUSES:
            raise ValueError(f"Invalid TestResult.status: {self.status!r}")

    def to_dict(self) -> dict[str, Any]:
        return dataclasses.asdict(self)


class ConsoleLogCollector:
    """Collects console errors/warnings, pageerrors, and HTTP >= 400 responses."""

    def __init__(self) -> None:
        self.errors: list[str] = []
        self.warnings: list[str] = []
        self.pageerrors: list[str] = []
        self.http_errors: list[dict[str, Any]] = []

    def attach(self, page: Page) -> None:
        page.on("console", self._on_console)
        page.on("pageerror", self._on_pageerror)
        page.on("response", self._on_response)

    def _on_console(self, msg: ConsoleMessage) -> None:
        msg_type = msg.type
        text = msg.text
        if msg_type == "error":
            self.errors.append(text)
        elif msg_type == "warning":
            self.warnings.append(text)

    def _on_pageerror(self, exc: Any) -> None:
        self.pageerrors.append(str(exc))

    def _on_response(self, resp: Response) -> None:
        try:
            status = resp.status
            if status >= 400:
                self.http_errors.append({"url": resp.url, "status": status})
        except Exception:
            pass

    def clear(self) -> None:
        self.errors.clear()
        self.warnings.clear()
        self.pageerrors.clear()
        self.http_errors.clear()

    def summary(self) -> dict[str, Any]:
        return {
            "console_error_count": len(self.errors),
            "console_warning_count": len(self.warnings),
            "pageerror_count": len(self.pageerrors),
            "http_error_count": len(self.http_errors),
            "console_errors": self.errors[:20],
            "console_warnings": self.warnings[:20],
            "pageerrors": self.pageerrors[:20],
            "http_errors": self.http_errors[:20],
        }


# ---------------------------------------------------------------------------
# Ephemeral Vite Dev Server
# ---------------------------------------------------------------------------


def find_free_port(host: str = "127.0.0.1") -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind((host, 0))
        s.listen(1)
        return int(s.getsockname()[1])


def resolve_cmd(args: Sequence[str]) -> list[str]:
    """Resolves executables cleanly, wrapping shebang-less sh scripts (like pnpm 12 shims) with /bin/sh."""
    cmd = list(args)
    if not cmd:
        return cmd
    resolved = shutil.which(cmd[0])
    if resolved:
        try:
            with open(resolved, "rb") as f:
                magic = f.read(4)
            # ELF (\x7fELF) or Mach-O or shebang (#!) can be execve'd directly; plain text shims need /bin/sh
            if not (magic.startswith(b"#!") or magic.startswith(b"\x7fELF")):
                return ["/bin/sh", resolved, *cmd[1:]]
        except OSError:
            pass
    return cmd


class EphemeralViteServer:
    """Starts Vite on a collision-free ephemeral loopback port and tears it down cleanly."""

    def __init__(
        self,
        repo_root: Path = REPO_ROOT,
        host: str = "127.0.0.1",
        port: int | None = None,
        log_path: Path | None = None,
        startup_timeout_s: float = 45.0,
    ) -> None:
        self.repo_root = Path(repo_root)
        self.host = host
        self.port = port or find_free_port(host)
        self.log_path = log_path
        self.startup_timeout_s = startup_timeout_s
        self.proc: subprocess.Popen[str] | None = None
        self._log_file: Any = None

    @property
    def base_url(self) -> str:
        return f"http://{self.host}:{self.port}"

    def _ensure_core_built(self) -> None:
        core_entry = self.repo_root / "packages" / "core" / "dist" / "index.js"
        if not core_entry.exists():
            res = subprocess.run(
                resolve_cmd(["pnpm", "--filter", "@precious/core", "build"]),
                cwd=str(self.repo_root),
                capture_output=True,
                text=True,
                timeout=120,
                check=False,
            )
            if res.returncode != 0 or not core_entry.exists():
                raise RuntimeError(
                    f"Failed to build @precious/core before launching Vite (rc={res.returncode}):\n"
                    f"{res.stdout[-800:]}\n{res.stderr[-800:]}"
                )

    def start(self) -> str:
        if self.proc is not None and self.proc.poll() is None:
            return self.base_url
        self._ensure_core_built()
        cmd = resolve_cmd([
            "pnpm",
            "--filter",
            "@precious/web",
            "exec",
            "vite",
            "--port",
            str(self.port),
            "--strictPort",
            "--host",
            self.host,
            "--clearScreen",
            "false",
        ])
        if self.log_path is not None:
            self.log_path.parent.mkdir(parents=True, exist_ok=True)
            self._log_file = open(self.log_path, "w", encoding="utf-8")
            stdout_dst: Any = self._log_file
            stderr_dst: Any = subprocess.STDOUT
        else:
            stdout_dst = subprocess.DEVNULL
            stderr_dst = subprocess.DEVNULL

        self.proc = subprocess.Popen(
            cmd,
            cwd=str(self.repo_root),
            stdout=stdout_dst,
            stderr=stderr_dst,
            text=True,
            start_new_session=True,
        )

        deadline = time.monotonic() + self.startup_timeout_s
        last_err = ""
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                log_tail = ""
                if self.log_path and self.log_path.exists():
                    log_tail = self.log_path.read_text(encoding="utf-8", errors="replace")[-1200:]
                raise RuntimeError(f"Vite exited prematurely with code {self.proc.returncode}:\n{log_tail}")
            try:
                with urllib.request.urlopen(self.base_url + "/", timeout=1.5) as resp:
                    if resp.status == 200:
                        body = resp.read().decode("utf-8", errors="replace")
                        if "Precious" in body and 'id="root"' in body:
                            return self.base_url
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                last_err = str(exc)
            time.sleep(0.25)

        self.stop()
        raise TimeoutError(f"Timed out waiting for Vite at {self.base_url}: {last_err}")

    def stop(self) -> None:
        if self.proc is not None:
            try:
                pgid = os.getpgid(self.proc.pid)
                os.killpg(pgid, signal.SIGTERM)
                self.proc.wait(timeout=5.0)
            except ProcessLookupError:
                pass
            except subprocess.TimeoutExpired:
                try:
                    pgid = os.getpgid(self.proc.pid)
                    os.killpg(pgid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                try:
                    self.proc.wait(timeout=2.0)
                except Exception:
                    pass
            finally:
                self.proc = None
        if self._log_file is not None:
            try:
                self._log_file.close()
            except Exception:
                pass
            self._log_file = None

    def __enter__(self) -> "EphemeralViteServer":
        self.start()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.stop()


# ---------------------------------------------------------------------------
# Playwright Session Manager
# ---------------------------------------------------------------------------


class PlaywrightSession:
    """Manages a single SwiftShader WebGL2 Chromium instance and Desktop/Mobile contexts."""

    def __init__(self, headless: bool = True) -> None:
        self.headless = headless
        self._pw: Playwright | None = None
        self._browser: Browser | None = None
        self._contexts: list[BrowserContext] = []

    def start(self) -> Browser:
        if self._browser is None:
            self._pw = sync_playwright().start()
            self._browser = self._pw.chromium.launch(
                headless=self.headless,
                args=CHROMIUM_ARGS,
                ignore_default_args=["--mute-audio"],
            )
        return self._browser

    def _create_context(
        self,
        *,
        viewport: dict[str, int],
        device_scale_factor: int,
        has_touch: bool = False,
        is_mobile: bool = False,
        record_video_dir: Path | None = None,
        init_local_storage: dict[str, str] | None = None,
        extra_init_script: str | None = None,
    ) -> tuple[BrowserContext, Page, ConsoleLogCollector]:
        browser = self.start()
        kwargs: dict[str, Any] = {
            "viewport": viewport,
            "device_scale_factor": device_scale_factor,
            "has_touch": has_touch,
            "is_mobile": is_mobile,
            "ignore_https_errors": True,
        }
        if record_video_dir is not None:
            record_video_dir.mkdir(parents=True, exist_ok=True)
            kwargs["record_video_dir"] = str(record_video_dir)
            kwargs["record_video_size"] = dict(viewport)

        ctx = browser.new_context(**kwargs)
        self._contexts.append(ctx)

        if init_local_storage:
            serialized = json.dumps(init_local_storage)
            ctx.add_init_script(
                f"""(() => {{
                    if (window.__e2eStorageSeeded) return;
                    window.__e2eStorageSeeded = true;
                    const data = {serialized};
                    for (const [k, v] of Object.entries(data)) {{
                        try {{ window.localStorage.setItem(k, String(v)); }} catch (_) {{}}
                    }}
                }})();"""
            )
        if extra_init_script:
            ctx.add_init_script(extra_init_script)

        page = ctx.new_page()
        page.set_default_timeout(90000)
        logs = ConsoleLogCollector()
        logs.attach(page)
        return ctx, page, logs

    def new_desktop_context(
        self,
        *,
        record_video_dir: Path | None = None,
        init_local_storage: dict[str, str] | None = None,
        extra_init_script: str | None = None,
    ) -> tuple[BrowserContext, Page, ConsoleLogCollector]:
        return self._create_context(
            viewport=DESKTOP_VIEWPORT,
            device_scale_factor=1,
            has_touch=False,
            is_mobile=False,
            record_video_dir=record_video_dir,
            init_local_storage=init_local_storage,
            extra_init_script=extra_init_script,
        )

    def new_mobile_context(
        self,
        *,
        record_video_dir: Path | None = None,
        init_local_storage: dict[str, str] | None = None,
        extra_init_script: str | None = None,
    ) -> tuple[BrowserContext, Page, ConsoleLogCollector]:
        return self._create_context(
            viewport=MOBILE_VIEWPORT,
            device_scale_factor=2,
            has_touch=True,
            is_mobile=True,
            record_video_dir=record_video_dir,
            init_local_storage=init_local_storage,
            extra_init_script=extra_init_script,
        )

    def close_context(self, ctx: BrowserContext) -> None:
        if ctx in self._contexts:
            self._contexts.remove(ctx)
        try:
            ctx.close()
        except Exception:
            pass

    def close(self) -> None:
        for ctx in list(self._contexts):
            self.close_context(ctx)
        if self._browser is not None:
            try:
                self._browser.close()
            except Exception:
                pass
            self._browser = None
        if self._pw is not None:
            try:
                self._pw.stop()
            except Exception:
                pass
            self._pw = None

    def __enter__(self) -> "PlaywrightSession":
        self.start()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.close()


# ---------------------------------------------------------------------------
# Core UI Navigation & Telemetry Helpers
# ---------------------------------------------------------------------------


def safe_screenshot(
    page: Page,
    path: Path | str,
    timeout_ms: int = 90000,
    *,
    freeze_for_readback: bool = True,
) -> Path:
    """Captures a real full-quality PNG screenshot cleanly under CPU SwiftShader.

    When freeze_for_readback=True and the simulation is actively running in gameplay,
    briefly toggles Precious's official Pause (0x) control so ThreeWorldRenderer's
    INV-SIM-01 stationary-skip drains the SwiftShader GPU queue (~0.7s vs 45-90s stall)
    without altering any rendered 3D pixels or graphics quality, then restores prior speed.
    """
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    prior_speed_label: str | None = None
    if freeze_for_readback:
        try:
            active_btn = page.locator(".speed-pill button.speed-seg.active")
            if active_btn.count() > 0 and active_btn.first.is_visible():
                lbl = active_btn.first.get_attribute("aria-label")
                if lbl and lbl != "Pausar":
                    prior_speed_label = lbl
                    pause_btn = page.locator('.speed-pill button[aria-label="Pausar"]')
                    if pause_btn.count() > 0:
                        for idx in range(pause_btn.count()):
                            if pause_btn.nth(idx).is_visible():
                                pause_btn.nth(idx).dispatch_event("click")
                                break
                        time.sleep(0.32)
        except Exception:
            prior_speed_label = None
    try:
        page.screenshot(path=str(out), animations="disabled", timeout=timeout_ms)
    finally:
        if prior_speed_label:
            try:
                restore_btn = page.locator(f'.speed-pill button[aria-label="{prior_speed_label}"]')
                if restore_btn.count() > 0:
                    for idx in range(restore_btn.count()):
                        if restore_btn.nth(idx).is_visible():
                            restore_btn.nth(idx).dispatch_event("click")
                            break
            except Exception:
                pass
    return out


def wait_raf(page: Page, count: int = 3, timeout_ms: int = 25000) -> None:
    """Wait for N real browser requestAnimationFrame ticks."""
    page.evaluate(
        """(n) => new Promise((resolve) => {
            let rem = Math.max(1, n | 0);
            const tick = () => {
                rem -= 1;
                if (rem <= 0) resolve(true);
                else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        })""",
        count,
    )


def wait_for_renderer_ready(page: Page, timeout_ms: int = 90000) -> None:
    page.wait_for_function(
        """() => {
            const p = typeof window.__preciousPerfDebug === 'function' ? window.__preciousPerfDebug() : null;
            const c = document.querySelector('.canvas-host canvas');
            if (!c) return false;
            const rect = c.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && (!p || p.rendererMode !== 'unmounted');
        }""",
        timeout=timeout_ms,
    )


def goto_menu(page: Page, base_url: str, timeout_ms: int = 90000) -> None:
    page.goto(base_url, wait_until="domcontentloaded", timeout=timeout_ms)
    page.locator("h1.main-menu-title").wait_for(state="visible", timeout=timeout_ms)
    wait_for_renderer_ready(page, timeout_ms=timeout_ms)
    wait_raf(page, 2)


def robust_click(locator: Any, timeout_ms: int = 1500) -> None:
    """Clicks a genuinely visible, enabled element; handles SwiftShader Viz compositor ack stalls cleanly."""
    locator.wait_for(state="visible", timeout=60000)
    try:
        locator.click(timeout=timeout_ms)
    except Exception as exc:
        if "Timeout" not in str(exc):
            raise
        # Under heavy SwiftShader load, Chromium can execute the click and unmount the button
        # before sending the CDP Input ack. Only dispatch DOM click if still visible & enabled.
        try:
            if locator.count() == 0 or not locator.is_visible():
                return
            if locator.is_enabled():
                locator.dispatch_event("click", timeout=10000)
                return
        except Exception:
            return
        raise


def dismiss_onboarding(page: Page, timeout_ms: int = 1500) -> bool:
    card = page.locator("aside.onboarding-card")
    if card.count() == 0:
        return False
    try:
        if card.first.is_visible():
            cta = page.get_by_role("button", name="Entendi — Começar")
            if cta.count() > 0 and cta.first.is_visible():
                robust_click(cta.first, timeout_ms=timeout_ms)
            else:
                robust_click(page.locator("button.onboarding-close-btn").first, timeout_ms=timeout_ms)
            card.first.wait_for(state="detached", timeout=30000)
            wait_raf(page, 1)
            return True
    except Exception:
        return False
    return False


def start_new_life(
    page: Page,
    seed: str = "e2e-seed-1",
    *,
    dismiss_onboarding_card: bool = True,
    timeout_ms: int = 90000,
) -> None:
    """Starts a fresh life from MainMenu using verified Portuguese UI selectors."""
    nova_btn = page.get_by_role("button", name=re.compile(r"Nova Vida", re.I))
    robust_click(nova_btn.first, timeout_ms=1500)

    seed_input = page.locator("input.new-life-seed-input")
    seed_input.wait_for(state="visible", timeout=timeout_ms)
    if seed is not None:
        seed_input.fill(seed, timeout=timeout_ms)

    start_btn = page.get_by_role("button", name="Começar Esta Vida")
    robust_click(start_btn.first, timeout_ms=1500)

    page.locator(".main-menu-overlay").wait_for(state="detached", timeout=timeout_ms)
    page.locator("header.hud-top").wait_for(state="visible", timeout=timeout_ms)
    wait_for_renderer_ready(page, timeout_ms=timeout_ms)
    wait_raf(page, 2)

    if dismiss_onboarding_card:
        dismiss_onboarding(page)


def continue_life(
    page: Page,
    *,
    dismiss_onboarding_card: bool = True,
    timeout_ms: int = 90000,
) -> None:
    btn = page.locator("button.main-menu-continue-card")
    robust_click(btn.first, timeout_ms=1500)
    page.locator(".main-menu-overlay").wait_for(state="detached", timeout=timeout_ms)
    page.locator("header.hud-top").wait_for(state="visible", timeout=timeout_ms)
    wait_for_renderer_ready(page, timeout_ms=timeout_ms)
    wait_raf(page, 2)
    if dismiss_onboarding_card:
        dismiss_onboarding(page)


def probe_capabilities(page: Page) -> dict[str, Any]:
    """Safely inspects which read-only debug hooks and dev actions exist on the live build."""
    return page.evaluate(
        """() => {
            const hasPerf = typeof window.__preciousPerfDebug === 'function';
            const hasAudio = typeof window.__preciousAudioDebug === 'function';
            const hasQa = typeof window.__preciousQaDebug === 'function';
            const hasDev = typeof window.__preciousDevActions === 'object' && window.__preciousDevActions !== null;
            let qaKeys = [];
            let hasAnalyserSignal = false;
            if (hasQa) {
                try {
                    const snap = window.__preciousQaDebug();
                    if (snap && typeof snap === 'object') {
                        qaKeys = Object.keys(snap);
                        hasAnalyserSignal = Boolean(
                            snap.audioSignal &&
                            typeof snap.audioSignal.masterRms === 'number' &&
                            typeof snap.audioSignal.masterPeak === 'number'
                        );
                    }
                } catch (_) {}
            }
            if (!hasAnalyserSignal && hasAudio) {
                try {
                    const a = window.__preciousAudioDebug();
                    if (a && typeof a === 'object') {
                        if (typeof a.masterRms === 'number' || (a.signal && typeof a.signal.masterRms === 'number')) {
                            hasAnalyserSignal = true;
                        }
                    }
                } catch (_) {}
            }
            const devActionKeys = hasDev ? Object.keys(window.__preciousDevActions) : [];
            return {
                has_perf_debug: hasPerf,
                has_audio_debug: hasAudio,
                has_qa_debug: hasQa,
                has_dev_actions: hasDev,
                qa_keys: qaKeys,
                dev_action_keys: devActionKeys,
                has_analyser_signal: hasAnalyserSignal,
            };
        }"""
    )


def get_perf_debug(page: Page, breakdown: bool = False) -> dict[str, Any] | None:
    return page.evaluate(
        """(bd) => {
            if (typeof window.__preciousPerfDebug !== 'function') return null;
            try { return window.__preciousPerfDebug(bd ? { breakdown: true } : undefined); }
            catch (_) { return null; }
        }""",
        breakdown,
    )


def get_audio_debug(page: Page) -> dict[str, Any] | None:
    return page.evaluate(
        """() => {
            if (typeof window.__preciousAudioDebug !== 'function') return null;
            try { return window.__preciousAudioDebug(); }
            catch (_) { return null; }
        }"""
    )


def get_qa_debug(page: Page) -> dict[str, Any] | None:
    return page.evaluate(
        """() => {
            if (typeof window.__preciousQaDebug !== 'function') return null;
            try { return window.__preciousQaDebug(); }
            catch (_) { return null; }
        }"""
    )


def get_saved_life(page: Page) -> dict[str, Any] | None:
    raw = page.evaluate("() => window.localStorage.getItem('precious:current-life:v1')")
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def get_memorial(page: Page) -> list[dict[str, Any]]:
    raw = page.evaluate("() => window.localStorage.getItem('precious:memorial:v1')")
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, list) else []
    except Exception:
        return []


def read_hud_state(page: Page) -> dict[str, Any]:
    """Reads observable HUD state directly from the DOM without touching core internals."""
    return page.evaluate(
        """() => {
            const textOf = (sel) => {
                const el = document.querySelector(sel);
                return el ? (el.textContent || '').trim() : null;
            };
            const attrOf = (sel, attr) => {
                const el = document.querySelector(sel);
                return el ? el.getAttribute(attr) : null;
            };
            const isVis = (sel) => {
                const el = document.querySelector(sel);
                if (!el) return false;
                const style = window.getComputedStyle(el);
                if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') <= 0.01) {
                    return false;
                }
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
            };
            const parsePct = (title) => {
                if (!title) return null;
                const m = title.match(/(\\d+(?:\\.\\d+)?)%/);
                return m ? parseFloat(m[1]) : null;
            };
            const camBtn = document.querySelector('button.camera-mode-btn');
            const camText = camBtn ? (camBtn.textContent || '').trim() : null;
            const camAria = camBtn ? camBtn.getAttribute('aria-label') : null;
            const inCar = Boolean(
                (camBtn && camBtn.classList.contains('in-car')) ||
                isVis('.desktop-driving-telemetry') ||
                isVis('.driving-controls')
            );
            const activeSpeedBtn = document.querySelector('.speed-pill button.speed-seg.active');
            const moodles = Array.from(document.querySelectorAll('.moodle-circle')).map(el => ({
                aria: el.getAttribute('aria-label'),
                cls: el.className,
            }));
            const contextPills = Array.from(document.querySelectorAll('button.context-pill')).map(el => (el.textContent || '').trim());
            const moneyTitle = attrOf('.money-badge', 'title');
            const moneyText = textOf('.money-badge');
            let moneyNum = null;
            if (moneyTitle) {
                const mm = moneyTitle.replace(/[^0-9.-]/g, '');
                if (mm) moneyNum = parseFloat(mm);
            }
            return {
                time: textOf('.clock-time'),
                day: textOf('.clock-day'),
                age: textOf('.clock-age'),
                weather_aria: attrOf('.weather-badge', 'aria-label'),
                money_text: moneyText,
                money_title: moneyTitle,
                money_value: moneyNum,
                health_pct: parsePct(attrOf('.hud-vital-bar.hp', 'title')),
                energy_pct: parsePct(attrOf('.hud-vital-bar.en', 'title')),
                hunger_pct: parsePct(attrOf('.hud-vital-bar.hu', 'title')),
                camera_text: camText,
                camera_aria: camAria,
                in_car: inCar,
                active_speed_label: activeSpeedBtn ? activeSpeedBtn.getAttribute('aria-label') : null,
                fp_reticle_visible: isVis('.fp-reticle'),
                joystick_visible: isVis('.virtual-joystick'),
                compass_visible: isVis('.camera-compass-anchor'),
                driving_desktop_visible: isVis('.desktop-driving-telemetry'),
                driving_mobile_visible: isVis('.driving-controls'),
                gear_text: textOf('.driving-gear'),
                storage_warning_visible: isVis('.storage-warning-banner'),
                moodles: moodles,
                context_pills: contextPills,
                menu_open: isVis('.main-menu-overlay'),
                death_modal_open: isVis('div.modal-backdrop[aria-label="Fim da Vida"]'),
            };
        }"""
    )


def open_settings(page: Page, timeout_ms: int = 20000) -> None:
    modal = page.locator('div.modal-backdrop[aria-label="Configurações"]')
    if modal.count() > 0 and modal.first.is_visible():
        return
    hud_btn = page.locator('button.hud-ghost-btn[aria-label="Abrir configurações"]')
    if hud_btn.count() > 0 and hud_btn.first.is_visible():
        robust_click(hud_btn.first, timeout_ms=1500)
    else:
        robust_click(page.get_by_role("button", name="Configurações").first, timeout_ms=1500)
    modal.first.wait_for(state="visible", timeout=timeout_ms)
    wait_raf(page, 1)


def close_modal_escape(page: Page, count: int = 1) -> None:
    for _ in range(count):
        page.keyboard.press("Escape")
        wait_raf(page, 1)


def enable_dev_mode(page: Page, keep_settings_open: bool = False) -> bool:
    open_settings(page)
    dev_panel = page.locator(".dev-panel")
    if dev_panel.count() == 0 or not dev_panel.first.is_visible():
        dev_row = page.locator(".settings-row", has_text="Modo Dev")
        if dev_row.count() > 0:
            btn = dev_row.first.locator("button")
            if btn.count() > 0:
                robust_click(btn.first, timeout_ms=1500)
            else:
                robust_click(dev_row.first, timeout_ms=1500)
            wait_raf(page, 1)
    visible = dev_panel.count() > 0 and dev_panel.first.is_visible()
    if not keep_settings_open:
        close_modal_escape(page)
    return visible


def dev_set_time(page: Page, hour: int, minute: int = 0) -> dict[str, Any]:
    """Sets simulation clock using __preciousDevActions if present, else Dev Panel presets."""
    used = page.evaluate(
        """([h, m]) => {
            if (window.__preciousDevActions && typeof window.__preciousDevActions.setTime === 'function') {
                window.__preciousDevActions.setTime(h, m);
                return true;
            }
            return false;
        }""",
        [hour, minute],
    )
    if used:
        wait_raf(page, 2)
        return {"via": "dev_actions", "applied": True, "exact": True}

    enabled = enable_dev_mode(page, keep_settings_open=True)
    if not enabled:
        close_modal_escape(page)
        return {"via": "ui_fallback", "applied": False, "exact": False}

    target_str = f"{hour:02d}:{minute:02d}"
    preset_hours = [(6, 0, "06:00"), (12, 0, "12:00"), (17, 30, "17:30"), (23, 15, "23:15")]
    best_preset = "06:00"
    best_clicks = 0
    exact = False
    for ph, pm, label in preset_hours:
        if ph == hour and pm == minute:
            best_preset = label
            best_clicks = 0
            exact = True
            break
    if not exact:
        candidates = [(ph, pm, label) for ph, pm, label in preset_hours if ph <= hour]
        if candidates:
            ph, pm, label = candidates[-1]
            best_preset = label
            best_clicks = max(0, hour - ph)
        else:
            best_preset = "23:15"
            best_clicks = (hour + 1) % 24

    try:
        panel = page.locator(".dev-panel")
        btn = panel.get_by_role("button", name=best_preset, exact=True)
        if btn.count() > 0:
            robust_click(btn.first, timeout_ms=1500)
        plus_btn = panel.get_by_role("button", name="+1h", exact=True)
        for _ in range(min(best_clicks, 8)):
            if plus_btn.count() > 0:
                robust_click(plus_btn.first, timeout_ms=1500)
    finally:
        close_modal_escape(page)
    wait_raf(page, 2)
    return {"via": "ui_fallback", "applied": True, "exact": exact, "requested": target_str}


def dev_set_weather(page: Page, kind: str, intensity: float | None = None) -> dict[str, Any]:
    used = page.evaluate(
        """([k, inten]) => {
            if (window.__preciousDevActions && typeof window.__preciousDevActions.setWeather === 'function') {
                window.__preciousDevActions.setWeather(k, inten === null ? undefined : inten);
                return true;
            }
            return false;
        }""",
        [kind, intensity],
    )
    if used:
        wait_raf(page, 2)
        return {"via": "dev_actions", "applied": True}

    label = WEATHER_LABELS.get(kind)
    if not label:
        return {"via": "ui_fallback", "applied": False}
    enabled = enable_dev_mode(page, keep_settings_open=True)
    if not enabled:
        close_modal_escape(page)
        return {"via": "ui_fallback", "applied": False}
    try:
        btn = page.locator(".dev-panel").get_by_role("button", name=label, exact=True)
        if btn.count() > 0:
            robust_click(btn.first, timeout_ms=1500)
    finally:
        close_modal_escape(page)
    wait_raf(page, 2)
    return {"via": "ui_fallback", "applied": True}


def dev_teleport(page: Page, target: Any) -> dict[str, Any]:
    used = page.evaluate(
        """(t) => {
            if (window.__preciousDevActions && typeof window.__preciousDevActions.teleport === 'function') {
                window.__preciousDevActions.teleport(t);
                return true;
            }
            return false;
        }""",
        target,
    )
    if used:
        wait_raf(page, 2)
        return {"via": "dev_actions", "applied": True}

    if not isinstance(target, str) or target not in DEV_TELEPORT_LABELS:
        return {"via": "ui_fallback", "applied": False, "reason": f"Unsupported UI fallback teleport target: {target!r}"}

    enabled = enable_dev_mode(page, keep_settings_open=True)
    if not enabled:
        close_modal_escape(page)
        return {"via": "ui_fallback", "applied": False}
    try:
        btn = page.locator(".dev-panel").get_by_role("button", name=DEV_TELEPORT_LABELS[target], exact=True)
        if btn.count() > 0:
            robust_click(btn.first, timeout_ms=1500)
    finally:
        close_modal_escape(page)
    wait_raf(page, 2)
    return {"via": "ui_fallback", "applied": True}


def _cam_label_to_mode(label: str | None) -> str | None:
    if not label:
        return None
    low = label.strip().lower()
    if "iso" in low:
        return "isometric"
    if "3ª" in low or "3a" in low or "3p" in low:
        return "third_person"
    if "1ª" in low or "1a" in low or "cockpit" in low or "1p" in low:
        return "first_person"
    return None


def set_camera_mode(page: Page, target_mode: str) -> dict[str, Any]:
    """Switches camera to target_mode ('isometric' | 'third_person' | 'first_person')."""
    used = page.evaluate(
        """(m) => {
            if (window.__preciousDevActions && typeof window.__preciousDevActions.setCameraMode === 'function') {
                window.__preciousDevActions.setCameraMode(m);
                return true;
            }
            return false;
        }""",
        target_mode,
    )
    if used:
        wait_raf(page, 2)
        hud = read_hud_state(page)
        actual = _cam_label_to_mode(hud.get("camera_text"))
        return {"via": "dev_actions", "requested": target_mode, "actual": actual, "matched": actual == target_mode}

    btn = page.locator("button.camera-mode-btn")
    for _ in range(4):
        hud = read_hud_state(page)
        actual = _cam_label_to_mode(hud.get("camera_text"))
        if actual == target_mode:
            return {"via": "ui_cycle", "requested": target_mode, "actual": actual, "matched": True}
        if btn.count() > 0 and btn.first.is_visible():
            robust_click(btn.first, timeout_ms=1500)
        else:
            page.keyboard.press("KeyV")
        wait_raf(page, 1)

    hud = read_hud_state(page)
    actual = _cam_label_to_mode(hud.get("camera_text"))
    return {"via": "ui_cycle", "requested": target_mode, "actual": actual, "matched": actual == target_mode}


def toggle_car(page: Page) -> dict[str, Any]:
    before = read_hud_state(page).get("in_car", False)
    used = page.evaluate(
        """() => {
            if (window.__preciousDevActions && typeof window.__preciousDevActions.enterOrExitCar === 'function') {
                window.__preciousDevActions.enterOrExitCar();
                return true;
            }
            return false;
        }"""
    )
    if not used:
        car_btn = page.locator('button.dock-btn[aria-label="Entrar no carro"], button.dock-btn[aria-label="Sair do carro"]')
        if car_btn.count() > 0 and car_btn.first.is_visible():
            robust_click(car_btn.first, timeout_ms=1500)
        else:
            page.keyboard.press("KeyE")
    for _ in range(5):
        wait_raf(page, 1)
        after = read_hud_state(page).get("in_car", False)
        if after != before:
            return {"via": "dev_actions" if used else "ui_toggle", "before": before, "after": after, "toggled": True}
    after = read_hud_state(page).get("in_car", False)
    return {"via": "dev_actions" if used else "ui_toggle", "before": before, "after": after, "toggled": after != before}


def set_speed(page: Page, speed: int) -> dict[str, Any]:
    used = page.evaluate(
        """(s) => {
            if (window.__preciousDevActions && typeof window.__preciousDevActions.setSpeed === 'function') {
                window.__preciousDevActions.setSpeed(s);
                return true;
            }
            return false;
        }""",
        speed,
    )
    if used:
        wait_raf(page, 1)
        return {"via": "dev_actions", "speed": speed, "applied": True}

    label_map = {0: "Pausar", 1: "Velocidade 1x", 2: "Velocidade 2x", 5: "Velocidade 5x", 20: "Velocidade 20x"}
    target_label = label_map.get(speed)
    if not target_label:
        return {"via": "ui_click", "speed": speed, "applied": False}

    desktop_btn = page.locator(f'.speed-pill-desktop button[aria-label="{target_label}"]')
    if desktop_btn.count() > 0 and desktop_btn.first.is_visible():
        robust_click(desktop_btn.first, timeout_ms=1500)
        wait_raf(page, 1)
        return {"via": "ui_desktop", "speed": speed, "applied": True}

    if speed in (0, 1):
        mob_btn = page.locator(f'.speed-pill-mobile button[aria-label="{target_label}"]')
        if mob_btn.count() > 0 and mob_btn.first.is_visible():
            robust_click(mob_btn.first, timeout_ms=1500)
            wait_raf(page, 1)
            return {"via": "ui_mobile", "speed": speed, "applied": True}
    else:
        for _ in range(4):
            hud = read_hud_state(page)
            lbl = (hud.get("active_speed_label") or "").lower()
            if f"{speed}x" in lbl:
                return {"via": "ui_mobile", "speed": speed, "applied": True}
            fast_btn = page.locator(".speed-pill-mobile button.speed-seg").nth(2)
            if fast_btn.count() > 0 and fast_btn.first.is_visible():
                robust_click(fast_btn.first, timeout_ms=1500)
                wait_raf(page, 1)
    return {"via": "ui_mobile", "speed": speed, "applied": True}


def audit_touch_targets(page: Page, min_px: float = 44.0) -> dict[str, Any]:
    """Audits visible interactive controls for >= 44x44px size, zero overlaps, zero overflow."""
    return page.evaluate(
        """(minPx) => {
            const selectors = [
                'header.hud-top button',
                '.hud-left-rail button',
                '.hud-action-dock button',
                '.context-action-bar button',
                '.driving-controls button',
                '.desktop-driving-telemetry button',
                '.virtual-joystick',
                '.main-menu-overlay button',
                '.modal-backdrop button',
                '.minimap-anchor button',
                '.melee-fab-btn',
            ];
            const seen = new Set();
            const items = [];
            for (const sel of selectors) {
                for (const el of document.querySelectorAll(sel)) {
                    if (seen.has(el)) continue;
                    seen.add(el);
                    const style = window.getComputedStyle(el);
                    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') <= 0.05) {
                        continue;
                    }
                    if (style.pointerEvents === 'none') continue;
                    const rect = el.getBoundingClientRect();
                    if (rect.width <= 0 || rect.height <= 0) continue;
                    items.push({
                        el,
                        label: el.getAttribute('aria-label') || (el.textContent || '').trim().slice(0, 32) || el.className,
                        cls: el.className,
                        x: rect.x,
                        y: rect.y,
                        w: rect.width,
                        h: rect.height,
                        right: rect.right,
                        bottom: rect.bottom,
                    });
                }
            }
            const undersized = [];
            for (const it of items) {
                // Allow small decorative close/hide buttons only if >= minPx; check strict contract!
                if (it.w + 0.5 < minPx || it.h + 0.5 < minPx) {
                    undersized.push({
                        label: it.label,
                        cls: it.cls,
                        width: Math.round(it.w * 10) / 10,
                        height: Math.round(it.h * 10) / 10,
                    });
                }
            }
            const overlaps = [];
            const TOL = 2.0; // ignore subpixel / 1-2px border touching
            for (let i = 0; i < items.length; i++) {
                for (let j = i + 1; j < items.length; j++) {
                    const a = items[i];
                    const b = items[j];
                    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
                    const ox = Math.min(a.right, b.right) - Math.max(a.x, b.x);
                    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
                    if (ox > TOL && oy > TOL) {
                        overlaps.push({
                            a: a.label,
                            b: b.label,
                            overlap_w: Math.round(ox * 10) / 10,
                            overlap_h: Math.round(oy * 10) / 10,
                        });
                    }
                }
            }
            const scrollW = document.documentElement.scrollWidth;
            const innerW = window.innerWidth;
            const overflow = scrollW > innerW + 1;
            return {
                total_checked: items.length,
                min_px_required: minPx,
                undersized_count: undersized.length,
                undersized: undersized.slice(0, 20),
                overlap_count: overlaps.length,
                overlaps: overlaps.slice(0, 20),
                scroll_width: scrollW,
                inner_width: innerW,
                horizontal_overflow: overflow,
                passed: undersized.length === 0 && overlaps.length === 0 && !overflow,
            };
        }""",
        min_px,
    )


# ---------------------------------------------------------------------------
# Pillow 13.0.0 & FFmpeg Utilities
# ---------------------------------------------------------------------------


def build_contact_sheet(
    image_paths: Sequence[Path | str],
    labels: Sequence[str],
    out_path: Path | str,
    *,
    cols: int = 3,
    thumb_size: tuple[int, int] = (426, 240),
    header_h: int = 26,
    pad: int = 8,
) -> Path:
    """Stitches multiple PNG/WebP frames into a labeled Pillow contact sheet."""
    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    paths = [Path(p) for p in image_paths if Path(p).exists()]
    if not paths:
        raise ValueError("build_contact_sheet requires at least one existing image path")

    n = len(paths)
    cols = max(1, min(cols, n))
    rows = math.ceil(n / cols)
    tw, th = thumb_size
    cell_w = tw
    cell_h = th + header_h
    sheet_w = pad + cols * (cell_w + pad)
    sheet_h = pad + rows * (cell_h + pad)

    canvas = Image.new("RGB", (sheet_w, sheet_h), color=(18, 22, 28))
    draw = ImageDraw.Draw(canvas)

    for idx, img_path in enumerate(paths):
        r = idx // cols
        c = idx % cols
        x0 = pad + c * (cell_w + pad)
        y0 = pad + r * (cell_h + pad)

        draw.rectangle([x0, y0, x0 + cell_w, y0 + header_h], fill=(30, 38, 48))
        lbl = labels[idx] if idx < len(labels) else img_path.name
        draw.text((x0 + 6, y0 + 6), str(lbl)[:62], fill=(235, 240, 248))

        with Image.open(img_path) as im:
            rgb = im.convert("RGB")
            rgb.thumbnail((tw, th), Image.Resampling.LANCZOS)
            ox = x0 + (tw - rgb.width) // 2
            oy = y0 + header_h + (th - rgb.height) // 2
            canvas.paste(rgb, (ox, oy))
        draw.rectangle([x0, y0, x0 + cell_w - 1, y0 + cell_h - 1], outline=(70, 82, 98), width=1)

    canvas.save(out, format="PNG")
    return out


def compute_image_diff_ratio(
    path_a: Path | str,
    path_b: Path | str,
    pixel_threshold: int = 8,
) -> dict[str, Any]:
    """Computes exact file equality and per-pixel difference ratio between two frames."""
    pa, pb = Path(path_a), Path(path_b)
    bytes_a = pa.read_bytes()
    bytes_b = pb.read_bytes()
    exact_match = bytes_a == bytes_b

    with Image.open(pa) as ima, Image.open(pb) as imb:
        ra = ima.convert("RGB")
        rb = imb.convert("RGB")
        if ra.size != rb.size:
            rb = rb.resize(ra.size, Image.Resampling.BILINEAR)
        diff = ImageChops.difference(ra, rb)
        gray = diff.convert("L")
        stat = ImageStat.Stat(gray)
        mean_diff = float(stat.mean[0]) if stat.mean else 0.0
        extrema = gray.getextrema()
        max_diff = int(extrema[1]) if isinstance(extrema, tuple) else 0
        hist = gray.histogram()
        total_px = sum(hist) or 1
        changed_px = sum(hist[pixel_threshold:])
        changed_ratio = changed_px / total_px

    return {
        "exact_file_match": exact_match,
        "mean_abs_diff": round(mean_diff, 4),
        "max_diff": max_diff,
        "changed_pixel_ratio": round(changed_ratio, 6),
    }


def analyze_frame_entropy(path: Path | str) -> dict[str, Any]:
    """Verifies a captured screenshot is non-blank and has real rendered visual entropy."""
    with Image.open(path) as im:
        rgb = im.convert("RGB")
        w, h = rgb.size
        gray = rgb.convert("L")
        stat = ImageStat.Stat(gray)
        mean_luma = float(stat.mean[0]) if stat.mean else 0.0
        stddev = float(stat.stddev[0]) if stat.stddev else 0.0
        hist = gray.histogram()
        total = sum(hist) or 1
        entropy = 0.0
        for count in hist:
            if count > 0:
                p = count / total
                entropy -= p * math.log2(p)
        small = rgb.resize((64, 36), Image.Resampling.BILINEAR)
        unique_colors = len(set(small.getdata()))

    return {
        "width": w,
        "height": h,
        "mean_luma": round(mean_luma, 3),
        "stddev": round(stddev, 3),
        "entropy": round(entropy, 4),
        "unique_colors_64x36": unique_colors,
        "non_blank": stddev > 6.0 and entropy > 2.0 and unique_colors > 12,
    }


def extract_webm_frames(
    webm_path: Path | str,
    out_dir: Path | str,
    *,
    scale: str = "1280:720",
    max_frames: int = 6,
) -> list[Path]:
    """Extracts frames from Playwright .webm using ONLY supported ffmpeg `-vf scale=W:H` filter."""
    src = Path(webm_path)
    dst = Path(out_dir)
    dst.mkdir(parents=True, exist_ok=True)
    if not src.exists() or not FFMPEG_BIN.exists():
        return []

    raw_dir = dst / "_raw_webm_frames"
    raw_dir.mkdir(parents=True, exist_ok=True)
    cmd = [
        str(FFMPEG_BIN),
        "-y",
        "-i",
        str(src),
        "-vf",
        f"scale={scale}",
        str(raw_dir / "frame_%04d.png"),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=90, check=False)
    if res.returncode != 0:
        return []

    all_frames = sorted(raw_dir.glob("frame_*.png"))
    if not all_frames:
        return []

    n = len(all_frames)
    if n <= max_frames:
        chosen_indices = list(range(n))
    else:
        chosen_indices = sorted({round(i * (n - 1) / (max_frames - 1)) for i in range(max_frames)})

    selected: list[Path] = []
    for idx_pos, frame_idx in enumerate(chosen_indices):
        target = dst / f"video_frame_{idx_pos:02d}.png"
        all_frames[frame_idx].replace(target)
        selected.append(target)

    # Clean up remaining raw frames
    for leftover in raw_dir.glob("*.png"):
        try:
            leftover.unlink()
        except OSError:
            pass
    try:
        raw_dir.rmdir()
    except OSError:
        pass
    return selected


# ---------------------------------------------------------------------------
# Repo / CI Black-Box Inspection Helpers
# ---------------------------------------------------------------------------


def run_ci_gate(repo_root: Path, args: Sequence[str], timeout_s: float = 180.0) -> dict[str, Any]:
    t0 = time.monotonic()
    try:
        res = subprocess.run(
            resolve_cmd(args),
            cwd=str(repo_root),
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
        return {
            "cmd": " ".join(args),
            "returncode": res.returncode,
            "passed": res.returncode == 0,
            "duration_ms": round((time.monotonic() - t0) * 1000.0, 1),
            "stdout_tail": res.stdout[-600:],
            "stderr_tail": res.stderr[-600:],
        }
    except subprocess.TimeoutExpired as exc:
        return {
            "cmd": " ".join(args),
            "returncode": -1,
            "passed": False,
            "duration_ms": round((time.monotonic() - t0) * 1000.0, 1),
            "stdout_tail": "",
            "stderr_tail": f"Timeout after {timeout_s}s: {exc}",
        }


def run_all_ci_gates(repo_root: Path = REPO_ROOT) -> dict[str, Any]:
    gates = {
        "typecheck": run_ci_gate(repo_root, ["pnpm", "typecheck"], timeout_s=180.0),
        "lint": run_ci_gate(repo_root, ["pnpm", "lint"], timeout_s=120.0),
        "test": run_ci_gate(repo_root, ["pnpm", "test"], timeout_s=240.0),
        "build": run_ci_gate(repo_root, ["pnpm", "build"], timeout_s=180.0),
    }
    all_passed = all(g["passed"] for g in gates.values())
    return {"all_passed": all_passed, "gates": gates}


def read_text_safe(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def scan_core_purity_static(repo_root: Path = REPO_ROOT) -> dict[str, Any]:
    """Opaque-box static repo hygiene scan of packages/core/src for forbidden runtime calls."""
    core_src = repo_root / "packages" / "core" / "src"
    forbidden_patterns = {
        "Math.random": re.compile(r"\bMath\.random\s*\("),
        "Date.now": re.compile(r"\bDate\.now\s*\("),
        "window_dom": re.compile(r"(?<!['\"])\b(?:window|document|localStorage)\s*\."),
        "three_react": re.compile(r"""from\s+['"](?:three|react)['"]"""),
    }
    hits: dict[str, list[str]] = {k: [] for k in forbidden_patterns}
    files_scanned = 0
    for ts_file in sorted(core_src.rglob("*.ts")):
        files_scanned += 1
        text = read_text_safe(ts_file)
        # Strip line comments to avoid flagging doc comments
        lines = text.splitlines()
        for lineno, line in enumerate(lines, start=1):
            stripped = line.strip()
            if stripped.startswith("//") or stripped.startswith("*"):
                continue
            for key, pat in forbidden_patterns.items():
                if pat.search(line):
                    hits[key].append(f"{ts_file.relative_to(repo_root)}:{lineno}")
    total_hits = sum(len(v) for v in hits.values())
    return {"files_scanned": files_scanned, "total_violations": total_hits, "violations": hits}


def write_json_report(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def timed_result(
    *,
    case_id: str,
    tier: int,
    feature: str,
    title: str,
    kill_switches: list[str],
    fn: Callable[[], tuple[str, str, dict[str, Any], list[str]]],
) -> TestResult:
    """Executes a test function and wraps it cleanly into a TestResult."""
    t0 = time.monotonic()
    try:
        status, reason, metrics, artifacts = fn()
        if status not in VALID_STATUSES:
            status = "ERROR"
            reason = f"Invalid returned status: {status}"
    except Exception as exc:
        status = "ERROR"
        reason = f"{type(exc).__name__}: {exc}"
        metrics = {}
        artifacts = []
    dt_ms = round((time.monotonic() - t0) * 1000.0, 1)
    return TestResult(
        id=case_id,
        tier=tier,
        feature=feature,
        title=title,
        kill_switches=kill_switches,
        status=status,
        duration_ms=dt_ms,
        metrics=metrics,
        reason=reason,
        artifacts=artifacts,
    )
