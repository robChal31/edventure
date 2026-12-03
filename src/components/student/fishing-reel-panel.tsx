"use client";

import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useI18n } from "@/i18n/provider";
import type { ActivityController } from "@/game/game-options";
import type { FishingReelState } from "@/game/activities/fishing/reeling-challenge";
import { easeReelPose, reelLinePath, reelPose, type ReelPose } from "@/game/activities/fishing/reeling-presentation";

// Exact 6×4 crop at (29,58) from the original idle-down fishing frame.
export const REEL_BOBBER_ICON = "/assets/images/ui/fishing-bobber.png";
export const CLASH_ASSIST_STORAGE_KEY = "learning-world.fishing.clash-assist.v1";
export const REEL_FISH_ICON = "/assets/images/farm asset pack/Icons/Fish/Sea/Clownfish.png";

type Props = {
    state: FishingReelState;
    controller: ActivityController | null;
    suspended: boolean;
    onPause: () => void;
};

function poseStyle(pose: ReelPose): CSSProperties {
    return { "--float-x": `${pose.float * 100}%`, "--float-y": `${pose.floatDepth * 100}%`, "--float-angle": `${pose.floatAngle}deg`,
        "--fish-x": `${pose.fish * 100}%`, "--fish-y": `${pose.fishDepth * 100}%`, "--fish-angle": `${pose.fishAngle}deg`,
        "--fish-flip": pose.fishDirection, "--fish-body-bend": `${pose.bodyBend}deg`,
        "--fish-tail-angle": `${pose.tailAngle}deg`, "--fish-tail-fan": pose.tailFan } as CSSProperties;
}

/** Interpolate the entire tether as ONE pose, rather than detached CSS transitions.
 * React receives model snapshots at 30Hz; the small water scene renders at display FPS.
 * No visual writes ever feed back into the catch simulation or move the window/camera. */
function UnderwaterReel({ state, active }: { state: FishingReelState; active: boolean }) {
    const [initial] = useState(() => reelPose(state));
    const water = useRef<HTMLDivElement>(null);
    const current = useRef(initial), target = useRef(initial);
    const paint = useRef<(pose: ReelPose) => void>(() => {});
    useLayoutEffect(() => {
        const node = water.current;
        if (!node) return;
        const paths = node.querySelectorAll<SVGPathElement>(".fishing-reel-line, .fishing-reel-line-shadow");
        paint.current = pose => {
            Object.entries(poseStyle(pose)).forEach(([name, value]) => node.style.setProperty(name, String(value)));
            const line = reelLinePath(pose);
            paths.forEach(path => path.setAttribute("d", line));
        };
        return () => { paint.current = () => {}; };
    }, []);
    useLayoutEffect(() => {
        target.current = reelPose(state);
        if (state.stage === "ready" || (active && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) {
            current.current = target.current; paint.current(current.current);
        }
    }, [state, active]);
    useLayoutEffect(() => {
        if (!active) return;
        const media = window.matchMedia("(prefers-reduced-motion: reduce)");
        let frame = 0, previous = 0;
        const render = (now: number) => {
            current.current = easeReelPose(current.current, target.current, previous ? now - previous : 1000 / 60);
            paint.current(current.current); previous = now;
            frame = requestAnimationFrame(render);
        };
        const sync = () => {
            cancelAnimationFrame(frame); previous = 0;
            if (media.matches) { current.current = target.current; paint.current(current.current); }
            else frame = requestAnimationFrame(render);
        };
        sync(); media.addEventListener("change", sync);
        return () => { cancelAnimationFrame(frame); media.removeEventListener("change", sync); };
    }, [active]);
    const line = reelLinePath(initial);
    return <div ref={water} className="fishing-reel-water" style={poseStyle(initial)} aria-hidden="true">
        <svg className="fishing-reel-surface" viewBox="0 0 500 100" preserveAspectRatio="none">
            <path d="M 0 0 H 500 V 18 Q 450 14 400 18 T 300 18 T 200 18 T 100 18 T 0 18 Z" />
            <path className="fishing-reel-surface-edge" d="M 0 18 Q 50 14 100 18 T 200 18 T 300 18 T 400 18 T 500 18" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="fishing-reel-seabed" />
        <span className="fishing-reel-seaweed" style={{ left: "5%" }} />
        <span className="fishing-reel-seaweed is-small" style={{ left: "28%" }} />
        <span className="fishing-reel-seaweed" style={{ left: "78%" }} />
        <span className="fishing-reel-seaweed is-small" style={{ left: "94%" }} />
        <svg className="fishing-reel-line-art" viewBox="0 0 500 100" preserveAspectRatio="none">
            <path className="fishing-reel-line-shadow" d={line} vectorEffect="non-scaling-stroke" />
            <path className="fishing-reel-line" d={line} vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="fishing-reel-wake" />
        <span className="fishing-reel-bobber" style={{ backgroundImage: `url("${REEL_BOBBER_ICON}")` }} />
        <span className="fishing-reel-fish">
            {/* Frame 0 is the fish; the other three are UI highlight/mask variants, not swim frames. */}
            <span className="fishing-reel-fish-art" style={{ "--reel-fish-art": `url("${REEL_FISH_ICON}")` } as CSSProperties}>
                <span className="fishing-reel-fish-rear">
                    <span className="fishing-reel-fish-tail" />
                    <span className="fishing-reel-fish-body" />
                </span>
                <span className="fishing-reel-fish-head" />
            </span>
        </span>
        <span className="fishing-reel-clock" style={{ width: `${Math.max(0, 1 - state.elapsedMs / state.limitMs) * 100}%` }} />
    </div>;
}

/** Reading is untimed. After the first deliberate action there is only one continuous fight. */
export default function FishingReelPanel({ state, controller, suspended, onPause }: Props) {
    const { t } = useI18n();
    const headingId = useId(), instructionsId = useId();
    const inputMode = useRef(state.assist);
    const releaseInput = useRef<() => void>(() => {});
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
            const freshPress = pressed && !sources.has(source);
            if (pressed) sources.add(source); else sources.delete(source);
            controller.fishingReelInput(id, { type: "hold", held: sources.size > 0 });
            if (freshPress && !inputMode.current) controller.fishingReelInput(id, { type: "tap" });
        };
        input.current = press;
        releaseInput.current = () => { sources.clear(); controller.fishingReelInput(id, { type: "hold", held: false }); };
        const down = (event: KeyboardEvent) => {
            if (blocked() || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
            if (event.key === "Escape") { event.preventDefault(); pauseAction.current(); return; }
            if (event.key !== " " && event.key.toLowerCase() !== "f") return;
            if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable=true]")) return;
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
        window.addEventListener("keydown", down); window.addEventListener("keyup", up);
        window.addEventListener("blur", blur); window.addEventListener("focus", focus);
        document.addEventListener("visibilitychange", sync);
        return () => {
            window.removeEventListener("keydown", down); window.removeEventListener("keyup", up);
            window.removeEventListener("blur", blur); window.removeEventListener("focus", focus);
            document.removeEventListener("visibilitychange", sync);
            input.current = () => {}; releaseInput.current = () => {};
            controller.fishingReelInput(id, { type: "hold", held: false });
            controller.fishingReelInput(id, { type: "pause", paused: true });
        };
    }, [controller, state.id, suspended]);
    useLayoutEffect(() => {
        inputMode.current = state.assist;
        // Only an explicit input-mode change clears holds; random pulls never interrupt play.
        releaseInput.current();
    }, [state.assist]);
    useLayoutEffect(() => {
        try {
            controller?.fishingReelInput(state.id, { type: "clash-assist", enabled: localStorage.getItem(CLASH_ASSIST_STORAGE_KEY) === "true" });
        } catch { /* Optional accessibility preference. Storage never gates play. */ }
    }, [controller, state.id]);

    const ready = state.stage === "ready", paused = suspended || state.paused;
    const active = state.stage === "reeling" && !paused, pulling = active && state.effort;
    const percent = Math.round(state.progress * 100);
    const danger = active && (state.progress <= 0.2 || state.limitMs - state.elapsedMs <= 2000);
    const cue = paused ? "Paused" : ready ? (state.assist ? "Hold to start" : "Tap to start")
        : danger ? "Fish slipping away!" : state.fight !== "steady" ? "Fish pulling!" : pulling ? "Reeling" : "Fish on!";
    const announcement = paused || ready || danger ? cue : state.fight === "surge" ? "Fish pulling!" : "Fish on!";
    return <section className="fishing-reel-shell" role="region" aria-labelledby={headingId} aria-describedby={instructionsId}
        inert={suspended} aria-hidden={suspended || undefined} data-reel-id={state.id} data-stage={state.stage}
        data-fish={state.fish} data-fish-direction={state.fishDirection} data-float={state.float} data-progress={state.progress}
        data-paused={paused} data-active={active} data-reeling={pulling} data-fight={state.fight} data-danger={danger}
        data-player-force={state.playerForce} data-fish-force={state.fishForce} data-reel-taps={state.taps} data-reel-assist={state.assist}>
        <div className="fishing-reel-panel pixel-panel world-hud-panel">
            <header>
                <h2 id={headingId}>{t("REEL IT IN!")}</h2>
                <span className="fishing-reel-cue" aria-hidden="true">
                    <svg className="fishing-reel-spool" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="10" cy="10" r="7" /><circle cx="10" cy="10" r="2" />
                        <path d="M10 3V8 M17 10H12 M10 17V12 M3 10H8" />
                    </svg>{t(cue)}
                </span>
                <span className="sr-only" role="status">{t(announcement)}</span>
            </header>
            <p id={instructionsId} className="sr-only">{t("Tap F / Space or the button to reel against random fish pulls. Fill the meter to catch it; an empty meter or expired time lets it escape. Hold instead of tapping is optional.")} {t("Enter activates the button; with hold assistance it toggles the hold. Escape opens the menu. Let fish go is always available.")} {t("Your answer stays correct, even if the fish escapes.")}</p>
            <UnderwaterReel state={state} active={active} />
            <div className="fishing-reel-progress" role="progressbar" aria-label={t("Reeling progress")}
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                <div style={{ width: `${state.progress * 100}%` }} />
                <span className="fishing-reel-power-you" aria-hidden="true">{t("YOU")}</span>
                <span className="fishing-reel-power-fish" aria-hidden="true">{t("FISH")}</span>
                <span className="fishing-reel-power-meet" style={{ left: `${state.progress * 100}%` }} aria-hidden="true" />
            </div>
            <div className="fishing-reel-actions">
                <button ref={hold} type="button" className="fishing-reel-hold pixel-btn" aria-pressed={state.assist ? state.holding : undefined}
                    aria-describedby={instructionsId} aria-disabled={paused || undefined}
                    onKeyDown={event => { if (event.key === "Enter" && event.repeat) event.preventDefault(); }}
                    onPointerDown={event => {
                        if (event.button !== 0) return;
                        event.preventDefault(); event.currentTarget.focus({ preventScroll: true });
                        event.currentTarget.setPointerCapture(event.pointerId);
                        input.current(`pointer:${event.pointerId}`, true);
                    }}
                    onPointerUp={event => input.current(`pointer:${event.pointerId}`, false)}
                    onPointerCancel={event => input.current(`pointer:${event.pointerId}`, false)}
                    onLostPointerCapture={event => input.current(`pointer:${event.pointerId}`, false)}
                    onClick={event => {
                        if (event.detail !== 0) return;
                        if (state.assist) input.current("assistive", !state.holding);
                        else { input.current("assistive", true); input.current("assistive", false); }
                    }}>
                    {t(state.assist ? "HOLD" : "TAP!")} <kbd>{t("F / Space")}</kbd>
                </button>
                <button type="button" className="fishing-reel-assist" aria-label={t("Hold instead of tapping")} title={t("Hold instead of tapping")}
                    aria-pressed={state.assist} onClick={() => {
                        const enabled = !state.assist;
                        try { localStorage.setItem(CLASH_ASSIST_STORAGE_KEY, String(enabled)); } catch { /* Optional preference. */ }
                        controller?.fishingReelInput(state.id, { type: "clash-assist", enabled });
                    }}><span className="fishing-reel-assist-check" aria-hidden="true" /><span>{t("Hold")}</span></button>
                <button type="button" className="fishing-reel-let-go"
                    onClick={() => controller?.fishingReelInput(state.id, { type: "let-go" })}>{t("Let fish go")}</button>
            </div>
        </div>
    </section>;
}
