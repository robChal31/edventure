"use client";

import { useId, useLayoutEffect, useRef, type CSSProperties } from "react";
import { useI18n } from "@/i18n/provider";
import type { ActivityController } from "@/game/game-options";
import { rhythmNotePosition, SERENADE_RHYTHM_KEYS, SERENADE_RHYTHM_RULES, type SerenadeRhythmState } from "@/game/activities/forest-serenade/serenade-rhythm";
import styles from "./serenade-rhythm-panel.module.css";

export const SERENADE_GENTLE_KEY = "learning-world.serenade.gentle-timing.v1";
type Props = { state: SerenadeRhythmState; controller: Pick<ActivityController, "serenadeRhythmInput"> | null; suspended: boolean; onPause: () => void };
const colors = ["#f3ab9b", "#efce80", "#94d8b4", "#9bc9ed"];

/** Four real lanes: input selects a lane, while the scene/model alone judges timing. */
export default function SerenadeRhythmPanel({ state, controller, suspended, onPause }: Props) {
    const { t } = useI18n();
    const titleId = useId(), instructionsId = useId();
    const start = useRef<HTMLButtonElement>(null), pause = useRef(onPause);
    const sendTap = useRef<(lane: number) => void>(() => {}), sendStart = useRef<() => void>(() => {});
    const preferenceLoaded = useRef<string | null>(null);
    useLayoutEffect(() => { pause.current = onPause; }, [onPause]);
    useLayoutEffect(() => {
        const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        start.current?.focus({ preventScroll: true });
        return () => { if (previous?.isConnected) previous.focus({ preventScroll: true }); };
    }, [state.id]);
    useLayoutEffect(() => {
        if (suspended || state.paused) return;
        let cancelled = false;
        queueMicrotask(() => {
            if (!cancelled && document.hasFocus() && !document.hidden && document.activeElement === document.body) start.current?.focus({ preventScroll: true });
        });
        return () => { cancelled = true; };
    }, [state.id, state.paused, suspended]);
    useLayoutEffect(() => {
        if (!controller) return;
        const keys = new Set<string>();
        const canPlay = () => !suspended && !state.paused && !document.hidden && document.hasFocus();
        const tap = (lane: number) => { if (canPlay()) controller.serenadeRhythmInput(state.id, { type: "tap", lane }); };
        sendTap.current = tap;
        sendStart.current = () => { if (canPlay()) controller.serenadeRhythmInput(state.id, { type: "start" }); };
        const down = (event: KeyboardEvent) => {
            if (!canPlay() || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
            if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable=true]")) return;
            if (event.key === "Escape") { event.preventDefault(); pause.current(); return; }
            const lane = SERENADE_RHYTHM_KEYS.findIndex(key => key.toLowerCase() === event.key.toLowerCase());
            if (lane < 0) return;
            event.preventDefault(); event.stopPropagation();
            if (!event.repeat && !keys.has(event.code)) { keys.add(event.code); tap(lane); }
        };
        const up = (event: KeyboardEvent) => {
            if (!keys.delete(event.code)) return;
            event.preventDefault(); event.stopPropagation();
        };
        const clear = () => keys.clear();
        window.addEventListener("keydown", down); window.addEventListener("keyup", up);
        window.addEventListener("blur", clear); document.addEventListener("visibilitychange", clear);
        return () => {
            window.removeEventListener("keydown", down); window.removeEventListener("keyup", up);
            window.removeEventListener("blur", clear); document.removeEventListener("visibilitychange", clear);
            sendTap.current = () => {}; sendStart.current = () => {};
        };
    }, [controller, state.id, state.paused, suspended]);
    useLayoutEffect(() => {
        if (!controller || suspended || state.paused || preferenceLoaded.current === state.id) return;
        preferenceLoaded.current = state.id;
        // Read once: a failed storage write must not undo the current timing aid on resume.
        try { controller.serenadeRhythmInput(state.id, { type: "gentle", enabled: localStorage.getItem(SERENADE_GENTLE_KEY) === "true" }); }
        catch { /* The local preference is optional. */ }
    }, [controller, state.id, state.paused, suspended]);

    const paused = suspended || state.paused, ready = state.stage === "ready", complete = state.stage === "complete";
    const status = paused ? "Paused" : ready ? "D F J K — or tap the four pads" : state.stage === "count-in" ? "Get ready — notes are coming!"
        : complete ? state.hits === state.notes.length ? "Beautiful harmony!" : "Your frog is joining the circle" : "Press the matching lane at the line";
    const feedback = state.feedback && state.elapsedMs - state.feedback.atMs < 380 ? state.feedback : null;
    const poses = state.notes.map((_, i) => rhythmNotePosition(state, i));
    const progress = Math.round(state.elapsedMs / SERENADE_RHYTHM_RULES.durationMs * 100);
    return <section className={styles.shell} data-serenade-rhythm={state.id} data-stage={state.stage} data-time={state.elapsedMs}
        data-hits={state.hits} data-total={state.notes.length} data-combo={state.combo} data-best-combo={state.bestCombo} data-offbeats={state.offbeats} data-gentle={state.gentle} data-paused={paused}
        role="region" aria-labelledby={titleId} aria-describedby={instructionsId} inert={suspended} aria-hidden={suspended || undefined}>
        <div className={`${styles.panel} world-hud-panel`}>
            <header className={styles.header}>
                <h2 id={titleId} className="font-pixel">{t("FOREST RESONANCE")}</h2>
                <span className={styles.harmony}>{t("Harmony {hits}/{total}", { hits: state.hits, total: state.notes.length })}</span>
            </header>
            <div className={styles.meta}><p className={styles.cue}>{t(status)}</p><span className={styles.combo}>{t("Combo {count}", { count: state.combo })}</span></div>
            <span className="sr-only" role="status">{t(status)}</span>
            <p id={instructionsId} className="sr-only">{t("Start when ready. Notes fall down four lanes. Press D, F, J or K, or tap the matching pad, when a note reaches the bright line. One key per note; no holds or chords. The melody lasts seven seconds, including a one-second lead-in. Gentle timing widens the window. Misses never change your answer or take away your frog. Escape opens the menu.")}</p>
            <div className={styles.progress} role="progressbar" aria-label={t("Melody progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                <span style={{ width: `${progress}%` }} />
            </div>
            <div className={styles.board} role="group" aria-label={t("Four rhythm lanes")}>
                {SERENADE_RHYTHM_KEYS.map((key, lane) => {
                    const active = !paused && poses.some((pose, i) => pose.open && state.notes[i].lane === lane);
                    const judgement = feedback?.lane === lane ? feedback.kind : null;
                    return <div key={key} className={styles.column} style={{ "--lane-color": colors[lane] } as CSSProperties}>
                        <div className={styles.rail} data-rhythm-lane={lane} data-open={active} data-feedback={judgement} aria-hidden="true">
                            <span className={styles.laneNumber}>{lane + 1}</span>
                            {ready && <span className={`${styles.fallingNote} ${styles.ghost}`} style={{ "--note-progress": 0.15 + lane * 0.15 } as CSSProperties}>{key}</span>}
                            {state.notes.map((note, index) => note.lane === lane && poses[index].visible && <span key={index} className={styles.fallingNote}
                                data-rhythm-note={index} data-note-lane={lane} data-at={note.atMs} data-open={poses[index].open}
                                style={{ "--note-progress": poses[index].progress } as CSSProperties}>{key}</span>)}
                            <span className={styles.receptor} />
                            {judgement && <span className={styles.judgement}>{t(judgement === "perfect" ? "Perfect!" : judgement === "good" ? "Good!" : "Next note!")}</span>}
                        </div>
                        <button type="button" className={`${styles.pad} pixel-btn`} data-rhythm-pad={lane} disabled={paused || complete}
                            aria-label={t("Lane {number}: {key}. Tap when its note reaches the line.", { number: lane + 1, key })}
                            onKeyDown={event => { if ((event.key === "Enter" || event.key === " ") && event.repeat) event.preventDefault(); }}
                            onPointerDown={event => {
                                if (event.button !== 0) return;
                                event.preventDefault(); event.currentTarget.focus({ preventScroll: true }); sendTap.current(lane);
                            }}
                            onClick={event => { if (event.detail === 0) sendTap.current(lane); }}><kbd>{key}</kbd></button>
                    </div>;
                })}
                <div className={styles.hitLine} aria-hidden="true"><span>{t("HIT LINE")}</span></div>
            </div>
            <div className={styles.actions}>
                <button ref={start} type="button" data-rhythm-action="start" className={`${styles.start} pixel-btn`}
                    aria-disabled={!ready || paused || undefined} aria-describedby={instructionsId}
                    onKeyDown={event => { if ((event.key === "Enter" || event.key === " ") && event.repeat) event.preventDefault(); }}
                    onClick={() => sendStart.current()}>{t(ready ? "START" : complete ? "TOGETHER!" : paused ? "Paused" : "Playing…")}</button>
                <button type="button" className={styles.gentle} data-rhythm-action="gentle" aria-pressed={state.gentle} disabled={paused || complete}
                    onClick={() => {
                        const enabled = !state.gentle;
                        try { localStorage.setItem(SERENADE_GENTLE_KEY, String(enabled)); } catch { /* Optional preference. */ }
                        controller?.serenadeRhythmInput(state.id, { type: "gentle", enabled });
                    }}>{state.gentle && <span aria-hidden="true">+ </span>}{t("Gentle timing")}</button>
                <button type="button" className={styles.skip} data-rhythm-action="skip" disabled={paused || complete}
                    onClick={() => controller?.serenadeRhythmInput(state.id, { type: "skip" })}>{t("Skip rhythm")}</button>
            </div>
            <p className={styles.safety}>{t("Rhythm is optional. Your frog always joins.")}</p>
        </div>
    </section>;
}
