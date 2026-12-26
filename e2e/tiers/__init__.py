"""Tier registry and shared runtime context for the Precious opaque-box E2E suite."""
from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import contextlib
import dataclasses
import re
import time
from pathlib import Path
from typing import Any, Callable, Iterator

from playwright.sync_api import BrowserContext, Page

from e2e.harness import (
    REPO_ROOT,
    ConsoleLogCollector,
    EphemeralViteServer,
    PlaywrightSession,
    TestResult,
    close_modal_escape,
    dev_teleport,
    enable_dev_mode,
    get_audio_debug,
    get_memorial,
    get_perf_debug,
    get_saved_life,
    goto_menu,
    probe_capabilities,
    read_hud_state,
    read_text_safe,
    robust_click,
    run_all_ci_gates,
    scan_core_purity_static,
    start_new_life,
    timed_result,
    wait_raf,
)

CaseFn = Callable[["RunContext"], tuple[str, str, dict[str, Any], list[str]]]


@dataclasses.dataclass(frozen=True)
class CaseSpec:
    id: str
    tier: int
    feature: str
    title: str
    kill_switches: list[str]
    fn: CaseFn
    group: str = "desktop"  # "desktop" | "mobile" | "isolated"


class RunContext:
    """Shared execution context enforcing strict single-WebGL-tab discipline under CPU SwiftShader."""

    def __init__(
        self,
        *,
        session: PlaywrightSession,
        base_url: str | None = None,
        server_factory: Callable[[], EphemeralViteServer] | None = None,
        out_dir: Path,
        repo_root: Path = REPO_ROOT,
        quick: bool = False,
        sim_seconds: float = 60.0,
        record_video: bool = False,
        check_ci: bool = False,
    ) -> None:
        self.session = session
        self._base_url: str | None = base_url
        self._server_factory = server_factory
        self._server: EphemeralViteServer | None = None
        self.out_dir = out_dir
        self.repo_root = repo_root
        self.quick = quick
        self.sim_seconds = sim_seconds
        self.record_video = record_video
        self.check_ci = check_ci

        self._desk_ctx: BrowserContext | None = None
        self._desk_page: Page | None = None
        self._desk_logs: ConsoleLogCollector | None = None

        self._mob_ctx: BrowserContext | None = None
        self._mob_page: Page | None = None
        self._mob_logs: ConsoleLogCollector | None = None

        self._saved_desk_logs: list[dict[str, Any]] = []
        self._saved_mob_logs: list[dict[str, Any]] = []

        self.cache: dict[str, Any] = {}

    @property
    def current_base_url(self) -> str:
        """Returns the current base URL without triggering lazy server startup."""
        return self._base_url or ""

    def ensure_base_url(self) -> str:
        """Lazily starts the ephemeral Vite server on first browser/HTTP access."""
        if self._base_url:
            return self._base_url
        if self._server_factory is None:
            raise RuntimeError("RunContext has neither base_url nor server_factory configured.")
        self._server = self._server_factory()
        self._base_url = self._server.start()
        return self._base_url

    @property
    def base_url(self) -> str:
        return self.ensure_base_url()

    def stop_server(self) -> None:
        if self._server is not None:
            try:
                self._server.stop()
            finally:
                self._server = None

    def _close_desktop(self) -> None:
        if self._desk_logs is not None:
            self._saved_desk_logs.append(self._desk_logs.summary())
        if self._desk_ctx is not None:
            self.session.close_context(self._desk_ctx)
            self._desk_ctx = None
            self._desk_page = None
            self._desk_logs = None

    def _close_mobile(self) -> None:
        if self._mob_logs is not None:
            self._saved_mob_logs.append(self._mob_logs.summary())
        if self._mob_ctx is not None:
            self.session.close_context(self._mob_ctx)
            self._mob_ctx = None
            self._mob_page = None
            self._mob_logs = None

    def log_totals(self) -> dict[str, Any]:
        all_d = list(self._saved_desk_logs)
        if self._desk_logs is not None:
            all_d.append(self._desk_logs.summary())
        all_m = list(self._saved_mob_logs)
        if self._mob_logs is not None:
            all_m.append(self._mob_logs.summary())
        return {
            "errors": sum(x["console_error_count"] + x["pageerror_count"] for x in all_d + all_m),
            "warnings": sum(x["console_warning_count"] for x in all_d + all_m),
            "desktop": all_d,
            "mobile": all_m,
        }

    def desktop_page(self) -> tuple[Page, ConsoleLogCollector]:
        # Never hold Mobile and Desktop WebGL2 contexts simultaneously under CPU SwiftShader
        self._close_mobile()
        if self._desk_page is None or self._desk_page.is_closed():
            self._desk_ctx, self._desk_page, self._desk_logs = self.session.new_desktop_context(
                init_local_storage={"precious:onboardingDismissed": "true", "precious:devMode": "true"}
            )
            goto_menu(self._desk_page, self.base_url)
            self.cache.setdefault("desktop_menu_perf", get_perf_debug(self._desk_page))
            self.cache.setdefault("desktop_menu_audio", get_audio_debug(self._desk_page))
            start_new_life(self._desk_page, seed="e2e-shared-desk", dismiss_onboarding_card=True)
        assert self._desk_logs is not None
        return self._desk_page, self._desk_logs

    def mobile_page(self) -> tuple[Page, ConsoleLogCollector]:
        self._close_desktop()
        if self._mob_page is None or self._mob_page.is_closed():
            self._mob_ctx, self._mob_page, self._mob_logs = self.session.new_mobile_context(
                init_local_storage={"precious:onboardingDismissed": "true", "precious:devMode": "true"}
            )
            goto_menu(self._mob_page, self.base_url)
            self.cache.setdefault("mobile_menu_perf", get_perf_debug(self._mob_page))
            self.cache.setdefault("mobile_menu_audio", get_audio_debug(self._mob_page))
            start_new_life(self._mob_page, seed="e2e-shared-mob", dismiss_onboarding_card=True)
        assert self._mob_logs is not None
        return self._mob_page, self._mob_logs

    @contextlib.contextmanager
    def isolated_desktop(
        self,
        *,
        init_local_storage: dict[str, str] | None = None,
        extra_init_script: str | None = None,
        record_video_dir: Path | None = None,
    ) -> Iterator[tuple[Page, ConsoleLogCollector]]:
        self._close_desktop()
        self._close_mobile()
        ctx, page, logs = self.session.new_desktop_context(
            init_local_storage=init_local_storage,
            extra_init_script=extra_init_script,
            record_video_dir=record_video_dir,
        )
        try:
            yield page, logs
        finally:
            self.session.close_context(ctx)

    @contextlib.contextmanager
    def isolated_mobile(
        self,
        *,
        init_local_storage: dict[str, str] | None = None,
        extra_init_script: str | None = None,
    ) -> Iterator[tuple[Page, ConsoleLogCollector]]:
        self._close_desktop()
        self._close_mobile()
        ctx, page, logs = self.session.new_mobile_context(
            init_local_storage=init_local_storage,
            extra_init_script=extra_init_script,
        )
        try:
            yield page, logs
        finally:
            self.session.close_context(ctx)

    def clean_menu_probe(self) -> dict[str, Any]:
        """Runs one real clean MainMenu + New Life preview session covering read-only menu/preview checks."""
        if "clean_menu_probe" in self.cache:
            return self.cache["clean_menu_probe"]

        with self.isolated_desktop() as (p, logs):
            goto_menu(p, self.base_url)
            menu_perf = get_perf_debug(p)
            menu_audio = get_audio_debug(p)
            time.sleep(0.35)
            wait_raf(p, 2)
            phantom_saved = get_saved_life(p)

            # Empty Memorial modal
            robust_click(p.get_by_role("button", name=re.compile(r"Memorial", re.I)).first)
            mem_modal = p.locator('div.modal-backdrop[aria-label="Memorial de Vidas"]')
            mem_modal.first.wait_for(state="visible", timeout=15000)
            mem_ok = mem_modal.first.is_visible()
            close_modal_escape(p)

            # Changelog modal
            robust_click(p.locator("button.main-menu-version-btn").first)
            chg_modal = p.locator('div.modal-backdrop[aria-label="Histórico de mudanças e versão"]')
            chg_modal.first.wait_for(state="visible", timeout=15000)
            chg_ok = chg_modal.first.is_visible()
            close_modal_escape(p)

            # Open New Life preview card
            robust_click(p.get_by_role("button", name=re.compile(r"Nova Vida", re.I)).first)
            p.locator(".new-life-preview-card").wait_for(state="visible", timeout=30000)

            portrait_info = p.evaluate(
                """() => {
                    const img = document.querySelector('.new-life-identity-row img.character-portrait-img');
                    if (img) return { kind: 'img', complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, srcPrefix: (img.src || '').slice(0, 32) };
                    const svg = document.querySelector('.new-life-identity-row svg.character-portrait-fallback');
                    if (svg) { const r = svg.getBoundingClientRect(); return { kind: 'svg', width: r.width, height: r.height }; }
                    return { kind: 'missing' };
                }"""
            )

            inp = p.locator("input.new-life-seed-input")
            inp.fill("det-seed-alpha")
            wait_raf(p, 2)
            chips_a = p.locator(".new-life-trait-chips .trait-chip").all_inner_texts()
            src_a = p.evaluate("() => document.querySelector('.new-life-identity-row img.character-portrait-img')?.src || ''")

            inp.fill("det-seed-beta")
            wait_raf(p, 2)
            inp.fill("det-seed-alpha")
            wait_raf(p, 2)
            chips_b = p.locator(".new-life-trait-chips .trait-chip").all_inner_texts()
            src_b = p.evaluate("() => document.querySelector('.new-life-identity-row img.character-portrait-img')?.src || ''")

            # Overlong seed clamping (> 32 chars)
            inp.fill("x" * 64)
            long_seed_len = len(inp.input_value())

            # Reroll stress (10x)
            reroll = p.locator('button.new-life-reroll-btn[aria-label="Sortear nova aparência e seed"]')
            reroll_seeds: set[str] = set()
            for _ in range(10):
                robust_click(reroll.first)
                reroll_seeds.add(inp.input_value())
            reroll_chips = p.locator(".new-life-trait-chips .trait-chip").all_inner_texts()

            data = {
                "menu_perf": menu_perf,
                "menu_audio": menu_audio,
                "phantom_saved": phantom_saved,
                "empty_memorial_ok": mem_ok,
                "changelog_ok": chg_ok,
                "portrait_info": portrait_info,
                "chips_a": chips_a,
                "chips_b": chips_b,
                "portrait_src_a": src_a,
                "portrait_src_b": src_b,
                "long_seed_len": long_seed_len,
                "reroll_unique_seeds": len(reroll_seeds),
                "reroll_chips": reroll_chips,
                "logs": logs.summary(),
            }
        self.cache["clean_menu_probe"] = data
        return data

    def reload_and_permadeath_probe(self) -> dict[str, Any]:
        """Runs one genuine isolated full lifecycle: Start -> CareerHub -> +$10k -> Reload -> Continue -> Indoor Permadeath -> Memorial."""
        if "reload_and_permadeath_probe" in self.cache:
            return self.cache["reload_and_permadeath_probe"]

        from e2e.harness import continue_life

        with self.isolated_desktop(
            init_local_storage={"precious:onboardingDismissed": "true", "precious:devMode": "true"}
        ) as (p, logs):
            goto_menu(p, self.base_url)
            start_new_life(p, seed="bva-lifecycle-1", dismiss_onboarding_card=True)

            # Browse CareerHub tabs
            p.keyboard.press("KeyJ")
            modal = p.locator('div.modal-backdrop[aria-label="Central de Carreira, Entregas e Melhorias"]')
            modal.first.wait_for(state="visible", timeout=15000)
            for tab in modal.first.locator('[role="tab"]').all():
                robust_click(tab)
                wait_raf(p, 1)
            close_modal_escape(p)

            # Grant +$10k and return to Main Menu to persist immediately
            enable_dev_mode(p, keep_settings_open=True)
            robust_click(p.locator("button.dev-chip-money", has_text="+$10k").first)
            wait_raf(p, 2)
            robust_click(p.get_by_role("button", name="Menu Principal").first)
            p.locator(".main-menu-overlay").wait_for(state="visible", timeout=30000)

            # Real page reload & verify Continue Life + saved state
            p.reload(wait_until="domcontentloaded")
            p.locator("h1.main-menu-title").wait_for(state="visible", timeout=60000)
            cont = p.locator("button.main-menu-continue-card")
            continue_visible = cont.count() > 0 and cont.first.is_visible()
            saved_after_reload = get_saved_life(p)
            reloaded_money = None
            if continue_visible:
                continue_life(p, dismiss_onboarding_card=True)
                reloaded_money = read_hud_state(p).get("money_value")

            # Indoor permadeath (Saúde=0%)
            dev_teleport(p, "home_interior")
            enable_dev_mode(p, keep_settings_open=True)
            sl = p.locator('input[type="range"][aria-label="Ajustar Saúde"]')
            sl.first.fill("0")
            sl.first.dispatch_event("input")
            sl.first.dispatch_event("change")
            close_modal_escape(p)
            wait_raf(p, 4)
            time.sleep(0.35)

            death_modal = p.locator('div.modal-backdrop[aria-label="Fim da Vida"]')
            death_visible = death_modal.count() > 0 and death_modal.first.is_visible()
            p.keyboard.press("Escape")
            wait_raf(p, 2)
            escape_blocked = death_modal.count() > 0 and death_modal.first.is_visible()
            saved_after_death = get_saved_life(p)
            mem = get_memorial(p)

            data = {
                "seed": "bva-lifecycle-1",
                "continue_visible": continue_visible,
                "saved_after_reload": saved_after_reload,
                "reloaded_money": reloaded_money,
                "death_visible": death_visible,
                "escape_blocked": escape_blocked,
                "saved_after_death": saved_after_death,
                "memorial": mem,
                "logs": logs.summary(),
            }
        self.cache["reload_and_permadeath_probe"] = data
        return data

    def permadeath_probe(self) -> dict[str, Any]:
        return self.reload_and_permadeath_probe()

    def corrupted_prefs_probe(self) -> dict[str, Any]:
        """Boots one real isolated session with all 16 localStorage keys corrupted/out-of-range/tampered."""
        if "corrupted_prefs_probe" in self.cache:
            return self.cache["corrupted_prefs_probe"]

        from e2e.harness import toggle_car

        corrupted = {
            "precious:current-life:v1": "[[[broken",
            "precious:memorial:v1": "{not_array",
            "precious:minimapVisible": "maybe",
            "precious:showLogs": "42",
            "precious:devMode": "true",
            "precious:soundEnabled": "loud",
            "precious:vol:master": "99.9",
            "precious:vol:ambience": "-999",
            "precious:vol:sfx": "-5.0",
            "precious:vol:ui": "NaN",
            "precious:onboardingDismissed": "true",
            "precious:cam:foot": "bogus_cam_mode",
            "precious:cam:vehicle": "isometric",
            "precious:touchControlsMode": "telepathy",
            "precious:graphicsQuality": "ultra_max",
            "precious:radioEnabled": "fm",
        }
        with self.isolated_desktop(init_local_storage=corrupted) as (p, logs):
            goto_menu(p, self.base_url)
            cont = p.locator("button.main-menu-continue-card")
            continue_offered_on_corrupt = cont.count() > 0 and cont.first.is_visible()
            start_new_life(p, seed="bva-corrupt-prefs", dismiss_onboarding_card=True)
            hud_foot = read_hud_state(p)
            vols = (get_audio_debug(p) or {}).get("volumes") or {}
            dev_teleport(p, "car")
            toggle_car(p)
            wait_raf(p, 3)
            hud_car = read_hud_state(p)
            data = {
                "continue_offered_on_corrupt": continue_offered_on_corrupt,
                "foot_camera_text": hud_foot.get("camera_text"),
                "volumes": vols,
                "in_car": hud_car.get("in_car"),
                "vehicle_camera_text": hud_car.get("camera_text"),
                "logs": logs.summary(),
            }
        self.cache["corrupted_prefs_probe"] = data
        return data

    def sanitized_save_probe(self) -> dict[str, Any]:
        """Boots one real isolated session with a partial v1 save having OOB coords (-50,999) and invalid needs."""
        if "sanitized_save_probe" in self.cache:
            return self.cache["sanitized_save_probe"]

        import json

        bad_save = json.dumps(
            {
                "schemaVersion": 1,
                "seed": "bva-sanitize-v1",
                "status": "alive",
                "playerX": -50,
                "playerY": 999,
                "needs": {"health": 250, "energy": -40, "hunger": None, "money": -999},
            }
        )
        with self.isolated_desktop(
            init_local_storage={"precious:current-life:v1": bad_save, "precious:onboardingDismissed": "true"}
        ) as (p, logs):
            goto_menu(p, self.base_url)
            cont = p.locator("button.main-menu-continue-card")
            if cont.count() > 0 and cont.first.is_visible():
                robust_click(cont.first)
                p.locator("header.hud-top").wait_for(state="visible", timeout=90000)
                wait_raf(p, 3)
            else:
                start_new_life(p, seed="bva-sanitize-v1", dismiss_onboarding_card=True)
            hud = read_hud_state(p)
            data = {"hud": hud, "logs": logs.summary()}
        self.cache["sanitized_save_probe"] = data
        return data

    def capabilities(self, page: Page | None = None) -> dict[str, Any]:
        if "capabilities" not in self.cache:
            if page is not None:
                target = page
            elif self._mob_page is not None and not self._mob_page.is_closed():
                target = self._mob_page
            elif self._desk_page is not None and not self._desk_page.is_closed():
                target = self._desk_page
            else:
                target, _ = self.desktop_page()
            self.cache["capabilities"] = probe_capabilities(target)
        return self.cache["capabilities"]

    def repo_text(self, rel_path: str) -> str:
        key = f"repo_text:{rel_path}"
        if key not in self.cache:
            self.cache[key] = read_text_safe(self.repo_root / rel_path)
        return self.cache[key]

    def core_purity_scan(self) -> dict[str, Any]:
        if "core_purity" not in self.cache:
            self.cache["core_purity"] = scan_core_purity_static(self.repo_root)
        return self.cache["core_purity"]

    def ci_gates(self) -> dict[str, Any]:
        if "ci_gates" not in self.cache:
            self.cache["ci_gates"] = run_all_ci_gates(self.repo_root)
        return self.cache["ci_gates"]

    def close(self) -> None:
        self._close_desktop()
        self._close_mobile()


def execute_case(spec: CaseSpec, ctx: RunContext) -> TestResult:
    return timed_result(
        case_id=spec.id,
        tier=spec.tier,
        feature=spec.feature,
        title=spec.title,
        kill_switches=list(spec.kill_switches),
        fn=lambda: spec.fn(ctx),
    )


def get_all_cases() -> list[CaseSpec]:
    from e2e.tiers.tier1_features import TIER1_CASES
    from e2e.tiers.tier2_boundaries import TIER2_CASES
    from e2e.tiers.tier3_pairwise import TIER3_CASES
    from e2e.tiers.tier4_scenarios import TIER4_CASES

    return [*TIER1_CASES, *TIER2_CASES, *TIER3_CASES, *TIER4_CASES]
