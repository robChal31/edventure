"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { useI18n } from "@/i18n/provider";
import type { ActivityController } from "@/game/game-options";
import { EQUIPMENT } from "@/game/equipment/equipment";
import { CRICKET_CHASE_RULES, type CricketChaseState } from "@/game/activities/catching-bugs/cricket-chase";
import styles from "./cricket-chase-panel.module.css";

export const CRICKET_EASY_KEY = "learning-world.cricket.easy-catch.v1";
type Props = { state: CricketChaseState; controller: Pick<ActivityController, "cricketChaseInput"> | null; suspended: boolean; onPause: () => void };

/** Compact world HUD, not an aiming overlay: movement and the net remain in the original field. */
export default function CricketChasePanel({ state, controller, suspended, onPause }: Props) {
    const { t } = useI18n();
    const titleId = useId(), instructionId = useId(), start = useRef<HTMLButtonElement>(null);
    const pause = useRef(onPause), loaded = useRef<string | null>(null);
    const ready = state.stage === "ready", complete = state.stage === "complete", paused = suspended || state.paused;
    useLayoutEffect(() => { pause.current = onPause; }, [onPause]);
    useLayoutEffect(() => {
        const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        start.current?.focus({ preventScroll: true });
        return () => { if (previous?.isConnected) previous.focus({ preventScroll: true }); };
    }, [state.id]);
    useLayoutEffect(() => {
        if (!ready || paused) return;
        let cancelled = false;
        queueMicrotask(() => { if (!cancelled && document.hasFocus() && !document.hidden && document.activeElement === document.body) start.current?.focus({ preventScroll: true }); });
        return () => { cancelled = true; };
    }, [state.id, ready, paused]);
    useLayoutEffect(() => {
        if (!controller || paused || loaded.current === state.id) return;
        loaded.current = state.id;
        try { controller.cricketChaseInput(state.id, { type: "easy", enabled: localStorage.getItem(CRICKET_EASY_KEY) === "true" }); }
        catch { /* Optional local preference. */ }
    }, [controller, state.id, paused]);
    useLayoutEffect(() => {
        const key = (event: KeyboardEvent) => {
            if (suspended || state.paused || !document.hasFocus() || document.hidden || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
            if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable=true]")) return;
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); pause.current(); return; }
            // While ready Phaser yields its captures. During the actual chase only
            // the world's shared input/equipment router owns F / Space and movement.
            if (state.stage !== "ready" || !["f", " "].includes(event.key.toLowerCase())) return;
            if (event.target instanceof HTMLElement && event.target.closest("button") && event.target !== start.current) return;
            event.preventDefault(); event.stopPropagation();
            if (!event.repeat) controller?.cricketChaseInput(state.id, { type: "start" });
        };
        window.addEventListener("keydown", key);
        return () => window.removeEventListener("keydown", key);
    }, [controller, state.id, state.stage, state.paused, suspended]);
    const message = paused ? "Paused" : ready ? "A little chase. A well-timed sweep." : complete ? state.result === "caught" ? "GREAT CATCH!" : state.result === "skipped" ? "Chase skipped — answer saved" : "So close — answer still correct"
        : state.stage === "count-in" ? "Ready… watch its first jump!" : state.canCatch ? "SWEEP NOW!" : state.cooldownMs > 0 ? "Missed? Keep chasing!"
            : state.pose === "hopping" ? state.hops === 3 ? "Last jump! Follow the landing." : "Jumping! Follow the landing." : "Get closer, then sweep!";
    const remaining = Math.max(0, CRICKET_CHASE_RULES.durationMs - state.elapsedMs), progress = remaining / CRICKET_CHASE_RULES.durationMs * 100;
    return <section className={`${styles.shell} world-hud-panel`} role="region" aria-labelledby={titleId} aria-describedby={instructionId}
        data-cricket-chase={state.id} data-stage={state.stage} data-time={state.elapsedMs} data-pose={state.pose} data-hops={state.hops}
        data-x={state.position.x} data-y={state.position.y} data-reach={state.inReach} data-catchable={state.canCatch} data-attempts={state.attempts}
        data-paused={paused} data-easy={state.easy} data-result={state.result} inert={suspended} aria-hidden={suspended || undefined}>
        <header className={styles.header}>
            <h2 id={titleId}><span className={styles.netIcon} aria-hidden="true" style={{ backgroundImage: `url("${EQUIPMENT.net.icon!.url}")` }} />{t("CRICKET CHASE")}</h2>
            <span className={styles.timer} aria-hidden="true">{Math.ceil(remaining / 1000)}s</span>
        </header>
        <div className={styles.progress} role="progressbar" aria-label={t("Chase time remaining")} aria-valuemin={0} aria-valuemax={7} aria-valuenow={Math.ceil(remaining / 1000)}><span style={{ width: `${progress}%` }} /></div>
        <p className={styles.cue} data-ready-to-sweep={state.canCatch} role="status">{t(message)}</p>
        {ready ? <p id={instructionId} className={styles.instruction}>{t("Move with the arrow keys or D-pad. Follow the cricket, then press F / Space or CATCH when its ring turns gold. Wait for it to land!")}</p>
            : <p id={instructionId} className={styles.hint}>{t("Walk, then sweep. F / Space or CATCH.")}</p>}
        <div className={styles.actions} onKeyDown={event => {
            if (event.key === " " || event.key === "Enter") { event.stopPropagation(); if (event.repeat) event.preventDefault(); }
        }} onKeyUp={event => { if (event.key === " " || event.key === "Enter") event.stopPropagation(); }}>
            {ready && <button ref={start} type="button" className={`${styles.start} pixel-btn`} data-chase-action="start" disabled={paused}
                onClick={() => controller?.cricketChaseInput(state.id, { type: "start" })}>{t("START CHASE")}</button>}
            <button type="button" data-chase-action="easy" className={styles.easy} disabled={paused || complete} aria-pressed={state.easy}
                title={t("Wider net reach and shorter jumps. Your score never changes.")}
                onClick={() => {
                    const enabled = !state.easy;
                    try { localStorage.setItem(CRICKET_EASY_KEY, String(enabled)); } catch { /* Optional preference. */ }
                    controller?.cricketChaseInput(state.id, { type: "easy", enabled });
                }}>{state.easy && <span aria-hidden="true">+ </span>}{t("Easy catch")}</button>
            <button type="button" data-chase-action="skip" className={styles.skip} disabled={paused || complete}
                onClick={() => controller?.cricketChaseInput(state.id, { type: "skip" })}>{t("Skip chase")}</button>
        </div>
        {ready && <p className={styles.safety}>{t("Just for fun. Your correct answer is already saved.")}</p>}
    </section>;
}
