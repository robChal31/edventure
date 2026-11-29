"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { useI18n } from "@/i18n/provider";
import type { ActivityController } from "@/game/game-options";
import type { FishingReelState } from "@/game/activities/fishing/reeling-challenge";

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
    return <section className="fishing-reel-shell" role="region" aria-labelledby={headingId} aria-describedby={instructionsId}
        inert={suspended} aria-hidden={suspended || undefined} data-reel-id={state.id} data-stage={state.stage}
        data-fish={state.fish} data-zone={state.zone} data-progress={state.progress} data-paused={state.paused}>
        <div className="fishing-reel-panel pixel-panel world-hud-panel">
            <header className="flex items-center justify-between gap-3">
                <h2 id={headingId} className="font-pixel text-[10px] leading-relaxed text-amber-200 sm:text-xs">{t("REEL IT IN!")}</h2>
                <span className="shrink-0 text-xs font-semibold text-sky-100" role="status">
                    {t(state.paused ? "Paused" : ready ? "Ready when you are" : "Fish on!")}
                </span>
            </header>
            <p id={instructionsId} className="fishing-reel-instructions mt-2 text-sm leading-snug text-slate-100">{t("Keep the fish in the green zone. Hold: right. Release: left.")}</p>
            <div className={`fishing-reel-water ${state.tracking ? "is-tracking" : "is-slipping"}`} aria-hidden="true">
                <span className="fishing-reel-zone" style={{ left: `${(state.zone - state.zoneWidth / 2) * 100}%`, width: `${state.zoneWidth * 100}%` }} />
                <span className="fishing-reel-fish" style={{ left: `${state.fish * 100}%`, backgroundImage: `url("${REEL_FISH_ICON}")` }} />
                <span className="fishing-reel-direction">{state.holding ? "→" : "←"}</span>
            </div>
            <div className="fishing-reel-status mt-2 flex items-center justify-between gap-3 text-xs text-slate-100" aria-hidden="true">
                <span>{t(state.tracking ? "In the zone!" : "Follow the fish!")}</span>
                <span className="tabular-nums">{ready ? t("Hold to start") : t("{seconds}s left", { seconds: Math.max(0, Math.ceil((state.limitMs - state.elapsedMs) / 1000)) })}</span>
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
