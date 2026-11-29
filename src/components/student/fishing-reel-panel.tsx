"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { useI18n } from "@/i18n/provider";
import type { ActivityController } from "@/game/game-options";
import type { FishingReelState } from "@/game/activities/fishing/reeling-challenge";

// Exact 6×4 crop at (29,58) from the original idle-down fishing frame.
export const REEL_BOBBER_ICON = "/assets/images/ui/fishing-bobber.png";
export const REEL_FISH_ICON = "/assets/images/farm asset pack/Icons/Fish/Sea/Clownfish.png";

type Props = {
    state: FishingReelState;
    controller: ActivityController | null;
    suspended: boolean;
    onPause: () => void;
};

/** Only the post-answer fishing challenge is timed. Reading, menus and background tabs never are. */
export default function FishingReelPanel({ state, controller, suspended, onPause }: Props) {
    const { t } = useI18n();
    const headingId = useId(), instructionsId = useId();
    const hold = useRef<HTMLButtonElement>(null);
    const input = useRef<(source: string, pressed: boolean) => void>(() => {});
    const pauseAction = useRef(onPause);
    useLayoutEffect(() => { pauseAction.current = onPause; }, [onPause]);

    useLayoutEffect(() => {
        const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        hold.current?.focus({ preventScroll: true });
        return () => { if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true }); };
    }, [state.id]);

    useLayoutEffect(() => {
        if (!controller) return;
        const id = state.id, sources = new Set<string>();
        let blurred = !document.hasFocus();
        const blocked = () => suspended || blurred || document.hidden;
        const sync = () => {
            sources.clear();
            controller.fishingReelInput(id, { type: "hold", held: false });
            controller.fishingReelInput(id, { type: "pause", paused: blocked() });
        };
        const press = (source: string, pressed: boolean) => {
            if (blocked()) return;
            if (pressed) sources.add(source); else sources.delete(source);
            controller.fishingReelInput(id, { type: "hold", held: sources.size > 0 });
        };
        input.current = press;
        const down = (event: KeyboardEvent) => {
            if (blocked() || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
            if (event.key === "Escape") { event.preventDefault(); pauseAction.current(); return; }
            if (event.key !== " " && event.key.toLowerCase() !== "f") return;
            // Space on Menu/Let fish go keeps its native button meaning. Enter on Hold
            // offers a toggle alternative for assistive/single-switch activation.
            const button = event.target instanceof HTMLElement ? event.target.closest("button") : null;
            if (event.key === " " && button && button !== hold.current) return;
            event.preventDefault(); event.stopPropagation();
            if (!event.repeat) press(`key:${event.code}`, true);
        };
        const up = (event: KeyboardEvent) => {
            if (!sources.has(`key:${event.code}`)) return;
            event.preventDefault(); event.stopPropagation(); press(`key:${event.code}`, false);
        };
        const blur = () => { blurred = true; sync(); };
        const focus = () => { blurred = false; sync(); };
        sync();
        window.addEventListener("keydown", down);
        window.addEventListener("keyup", up);
        window.addEventListener("blur", blur);
        window.addEventListener("focus", focus);
        document.addEventListener("visibilitychange", sync);
        return () => {
            window.removeEventListener("keydown", down); window.removeEventListener("keyup", up);
            window.removeEventListener("blur", blur); window.removeEventListener("focus", focus);
            document.removeEventListener("visibilitychange", sync);
            input.current = () => {};
            controller.fishingReelInput(id, { type: "hold", held: false });
            controller.fishingReelInput(id, { type: "pause", paused: true });
        };
    }, [controller, state.id, suspended]);

    const percent = Math.round(state.progress * 100);
    const ready = state.stage === "ready";
    const paused = suspended || state.paused;
    const active = state.stage === "reeling" && !paused;
    const pulling = active && state.holding;
    const remainingMs = Math.max(0, state.limitMs - state.elapsedMs);
    const danger = active && (state.progress <= 0.2 || remainingMs <= 2000);
    const cue = paused ? "Paused" : ready ? "Watch the surge arrow!"
        : state.fight === "warning" ? (state.fightDirection > 0 ? "Surge right soon →" : "← Surge left soon")
        : state.fight === "surge" ? (state.fightDirection > 0 ? "Surging right →" : "← Surging left")
        : danger ? "Fish slipping away!" : state.finishing ? "Last push!"
        : state.tracking ? "In the zone!" : "Follow the fish!";
    // Announce meaningful phase changes, not every tracking-edge crossing or timer tick.
    const announcement = paused ? "Paused" : ready ? "Ready when you are"
        : state.fight !== "steady" || danger ? cue : state.finishing ? "Last push!" : "Fish on!";
    const floatX = Math.round(state.zone * 500), fishX = Math.round(state.fish * 500);
    const middleX = Math.round((floatX + fishX) / 2);
    // The float and catch band share the live control position. Both endpoints use
    // the same 500×100 coordinate space as the surface (18%) and fish depth (66%).
    const line = `M ${floatX} 18 Q ${pulling ? middleX : Math.min(500, middleX + 28)} ${pulling ? 42 : 84} ${fishX} 66`;
    return <section className="fishing-reel-shell" role="region" aria-labelledby={headingId} aria-describedby={instructionsId}
        inert={suspended} aria-hidden={suspended || undefined} data-reel-id={state.id} data-stage={state.stage}
        data-fish={state.fish} data-fish-direction={state.fishDirection} data-zone={state.zone} data-zone-width={state.zoneWidth} data-progress={state.progress} data-paused={paused}
        data-active={active} data-reeling={pulling} data-fight={state.fight} data-fight-direction={state.fightDirection}
        data-finishing={state.finishing} data-danger={danger}>
        <div className="fishing-reel-panel pixel-panel world-hud-panel">
            <header className="flex items-center justify-between gap-3">
                <h2 id={headingId} className="font-pixel text-[10px] leading-relaxed text-amber-200 sm:text-xs">{t("REEL IT IN!")}</h2>
                <span className="fishing-reel-action-status flex shrink-0 items-center gap-1.5 text-xs font-semibold text-sky-100">
                    <svg className="fishing-reel-spool" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <circle cx="10" cy="10" r="7" /><circle cx="10" cy="10" r="2" />
                        <path d="M10 3V8 M17 10H12 M10 17V12 M3 10H8" />
                    </svg>
                    <span aria-hidden="true">{t(paused ? "Paused" : ready ? "Ready when you are" : pulling ? "Reeling" : "Line released")}</span>
                    <span className="sr-only" role="status">{t(announcement)}</span>
                </span>
            </header>
            <p id={instructionsId} className="fishing-reel-instructions mt-2 text-sm leading-snug text-slate-100">
                <span className="fishing-reel-instruction-full">{t("Keep the fish in the glow below the float. Hold: right. Release: left.")}</span>
                <span className="fishing-reel-instruction-short">{t("Float over fish. Hold → Release ←")}</span>
                <span className="sr-only"> {t("An arrow warns before each surge. The zone narrows near the catch.")}</span>
            </p>
            <div className={`fishing-reel-water ${state.tracking ? "is-tracking" : "is-slipping"}`} aria-hidden="true">
                <svg className="fishing-reel-surface" viewBox="0 0 500 100" preserveAspectRatio="none">
                    <path d="M 0 0 H 500 V 18 Q 450 14 400 18 T 300 18 T 200 18 T 100 18 T 0 18 Z" />
                    <path className="fishing-reel-surface-edge" d="M 0 18 Q 50 14 100 18 T 200 18 T 300 18 T 400 18 T 500 18" vectorEffect="non-scaling-stroke" />
                </svg>
                <span className="fishing-reel-seabed" />
                <span className="fishing-reel-seaweed" style={{ left: "5%" }} />
                <span className="fishing-reel-seaweed is-small" style={{ left: "28%" }} />
                <span className="fishing-reel-seaweed" style={{ left: "78%" }} />
                <span className="fishing-reel-seaweed is-small" style={{ left: "94%" }} />
                <span className="fishing-reel-zone" style={{ left: `${(state.zone - state.zoneWidth / 2) * 100}%`, width: `${state.zoneWidth * 100}%` }} />
                <svg className="fishing-reel-line-art" viewBox="0 0 500 100" preserveAspectRatio="none">
                    <path className="fishing-reel-line-shadow" d={line} vectorEffect="non-scaling-stroke" />
                    <path className="fishing-reel-line" d={line} vectorEffect="non-scaling-stroke" />
                </svg>
                <span className="fishing-reel-wake" style={{ left: `${state.zone * 100}%` }} />
                <span className="fishing-reel-bobber" style={{ left: `${state.zone * 100}%`, backgroundImage: `url("${REEL_BOBBER_ICON}")` }} />
                <span className="fishing-reel-fish" style={{ left: `${state.fish * 100}%` }}>
                    <span className="fishing-reel-fish-art" style={{ backgroundImage: `url("${REEL_FISH_ICON}")` }} />
                </span>
                {active && state.fight !== "steady" && <span className="fishing-reel-surge-arrow" style={{ left: `${state.fish * 100}%` }}>{state.fightDirection > 0 ? "»" : "«"}</span>}
                <span className="fishing-reel-direction">{state.holding ? "→" : "←"}</span>
                <span className="fishing-reel-clock" style={{ width: `${remainingMs / state.limitMs * 100}%` }} />
            </div>
            <div className="fishing-reel-status mt-2 flex items-center justify-between gap-3 text-xs text-slate-100" aria-hidden="true">
                <span className="fishing-reel-cue">{t(cue)}</span>
                <span className="shrink-0 tabular-nums">{ready ? t("Hold to start") : t("{seconds}s left", { seconds: Math.ceil(remainingMs / 1000) })}</span>
            </div>
            <div className="fishing-reel-progress" role="progressbar" aria-label={t("Reeling progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                <div style={{ width: `${percent}%` }} />
            </div>
            <div className="fishing-reel-actions mt-3 flex items-center gap-3">
                <button ref={hold} type="button" className="fishing-reel-hold pixel-btn min-h-12 flex-1 rounded-lg px-3 py-2 font-pixel text-[10px] leading-relaxed"
                    aria-pressed={state.holding} aria-describedby={instructionsId}
                    onPointerDown={event => {
                        if (event.button !== 0) return;
                        event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
                        input.current(`pointer:${event.pointerId}`, true);
                    }}
                    onPointerUp={event => input.current(`pointer:${event.pointerId}`, false)}
                    onPointerCancel={event => input.current(`pointer:${event.pointerId}`, false)}
                    onLostPointerCapture={event => input.current(`pointer:${event.pointerId}`, false)}
                    onClick={event => { if (event.detail === 0) input.current("assistive", !state.holding); }}>
                    {t(state.holding ? "REELING →" : "HOLD →")} <kbd className="ml-1 text-[8px] opacity-75">{t("F / Space")}</kbd>
                </button>
                <button type="button" className="fishing-reel-let-go min-h-12 shrink-0 rounded-lg border-2 border-slate-500 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                    onClick={() => controller?.fishingReelInput(state.id, { type: "let-go" })}>{t("Let fish go")}</button>
            </div>
            <p className="fishing-reel-note mt-2 text-xs leading-snug text-slate-300">{t("Your answer stays correct, even if the fish escapes.")}</p>
            <p className="sr-only">{t("Hold F or Space, or hold the button. Enter toggles the button. Escape opens the menu. You can let the fish go without changing your answer.")}</p>
        </div>
    </section>;
}
