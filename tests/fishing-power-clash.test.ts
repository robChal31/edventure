import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { REELING_RULES, ReelingChallenge, type FishingReelState } from "../src/game/activities/fishing/reeling-challenge";
import FishingReelPanel, { CLASH_ASSIST_STORAGE_KEY } from "../src/components/student/fishing-reel-panel";
import { createReelDriver } from "./helpers/fishing-input";
import { hasTranslation, translate } from "../src/i18n/translate";
import { getActivity } from "../src/quiz/activities";

function advance(reel: ReelingChallenge, ms: number) {
    for (let left = ms; left > 0; left -= Math.min(100, left)) reel.update(Math.min(100, left));
    return reel.snapshot();
}
function play(id: string, { fps = 60, cadence = 500, assist = false, skip = [] as [number, number][], stalemate = false } = {}) {
    const reel = new ReelingChallenge(id); reel.input({ type: "clash-assist", enabled: assist });
    const drive = createReelDriver(cadence), history: FishingReelState[] = [];
    let state = reel.snapshot();
    for (let frame = 0; frame < 4000 && (state.stage === "ready" || state.stage === "reeling"); frame++) {
        const pulling = (!stalemate || state.progress < 0.56) && !skip.some(([from, to]) => state.elapsedMs >= from && state.elapsedMs < to);
        drive(state, input => reel.input(input), pulling); state = reel.update(1000 / fps); history.push(state);
    }
    return { state, history, reel };
}
const ids = Array.from({ length: 24 }, (_, i) => `fishing-reel-${i + 1}`);

test("random power: ONE continuous fight, no tracking/duel transitions, frozen fish, round gates or fixed win counts", () => {
    const { state, history } = play("one-real-tug");
    assert.equal(state.stage, "caught"); assert.equal(state.progress, 1);
    for (const s of history) {
        assert.ok(!("clash" in s)); assert.ok(!("zone" in s)); assert.ok(!("tracking" in s));
        assert.ok(["reeling", "caught"].includes(s.stage));
    }
    let movingPullFrames = 0, pullFrames = 0;
    for (let i = 1; i < history.length; i++) {
        const previous = history[i - 1], current = history[i];
        assert.ok(current.elapsedMs > previous.elapsedMs, "the same reel clock runs through every pull");
        if (previous.fight === "surge" && current.fight === "surge") {
            pullFrames++; movingPullFrames += Number(previous.fish !== current.fish && previous.float !== current.float);
        }
    }
    assert.ok(pullFrames > 30); assert.equal(movingPullFrames, pullFrames, "fish AND float physically respond during pulls");
});

test("random power: stable, non-frantic tapping catches all sample fish at 10/30/60/120 FPS", () => {
    for (const id of ids) for (const fps of [10, 30, 60, 120]) {
        const { state } = play(id, { fps, cadence: 500 });
        assert.equal(state.stage, "caught", `${id}: ${fps} FPS`);
        assert.ok(state.elapsedMs >= 3500 && state.elapsedMs < 11000, `${id}: ${state.elapsedMs}ms`);
    }
    for (const id of ids) for (const cadence of [400, 600, 700]) for (const fps of [10, 30, 60, 120]) {
        assert.equal(play(id, { cadence, fps }).state.stage, "caught", `${id}: ${cadence}ms tapping at ${fps} FPS`);
    }
});

test("random power: a short missed burst is recoverable, but abandoning the reel genuinely loses one fish", () => {
    for (const id of ids) for (const skip of [[[1000, 1800]], [[2200, 3000]], [[3500, 4300]]] as [number, number][][]) {
        const { state } = play(id, { skip }); assert.equal(state.stage, "caught", `${id}: pause input ${skip}`);
    }
    for (const id of ids) {
        const reel = new ReelingChallenge(id); reel.input({ type: "tap" });
        assert.equal(advance(reel, 700).stage, "reeling", "one brief lapse is not an instant loss");
        const lost = advance(reel, REELING_RULES.limitMs);
        assert.equal(lost.stage, "escaped"); assert.equal(lost.progress, 0); assert.ok(lost.elapsedMs > 1500);
    }
});

test("random power: taps are rate-capped in model time, cannot be banked, and never teleport the fish/meter", () => {
    const reel = new ReelingChallenge("spam"), initial = reel.snapshot();
    for (let i = 0; i < 1000; i++) reel.input({ type: "tap" });
    const first = reel.snapshot(); assert.equal(first.taps, 1); assert.equal(first.stage, "reeling");
    for (const key of ["progress", "fish", "float", "fishDepth", "tension"] as const) assert.equal(first[key], initial[key], key);
    advance(reel, REELING_RULES.minTapIntervalMs - 1); reel.input({ type: "tap" }); assert.equal(reel.snapshot().taps, 1);
    advance(reel, 2); reel.input({ type: "tap" }); assert.equal(reel.snapshot().taps, 2);
    assert.notEqual(reel.snapshot().stage, "caught");
    const lost = advance(reel, REELING_RULES.limitMs); assert.equal(lost.stage, "escaped"); assert.equal(lost.taps, 2);
    const boundary = new ReelingChallenge("exact-interval"); boundary.input({ type: "tap" });
    advance(boundary, REELING_RULES.minTapIntervalMs); boundary.input({ type: "tap" });
    assert.equal(boundary.snapshot().taps, 2, "a valid 150ms press isn't rejected by fractional model-time rounding");
});

test("random power: a held key cannot auto-tap; deliberate hold assistance wins without fabricated tap counts", () => {
    const reel = new ReelingChallenge("no-auto-hold");
    reel.input({ type: "hold", held: true }); assert.equal(advance(reel, 5000).stage, "ready");
    reel.input({ type: "tap" }); assert.equal(advance(reel, REELING_RULES.limitMs).stage, "escaped");
    for (const id of ids) {
        const { state, history } = play(id, { assist: true }); assert.equal(state.stage, "caught", id);
        assert.ok(history.every(s => s.taps === 0)); assert.equal(state.effort, false); assert.equal(state.holding, false);
    }
    const assisted = new ReelingChallenge("release-assisted"); assisted.input({ type: "clash-assist", enabled: true });
    assisted.input({ type: "hold", held: true }); advance(assisted, 500); assisted.input({ type: "hold", held: false });
    assert.equal(advance(assisted, REELING_RULES.limitMs).stage, "escaped", "assistance is not unattended autoplay");
});

test("random power: changing assistance clears input without starting preparation or replaying a previous press", () => {
    const reel = new ReelingChallenge("change-mode");
    reel.input({ type: "clash-assist", enabled: true }); assert.equal(reel.snapshot().stage, "ready");
    reel.input({ type: "hold", held: true }); advance(reel, 300);
    reel.input({ type: "clash-assist", enabled: false });
    assert.equal(reel.snapshot().effort, false); assert.equal(reel.snapshot().holding, false);
    const taps = reel.snapshot().taps; advance(reel, 1000); assert.equal(reel.snapshot().taps, taps);
    reel.input({ type: "clash-assist", enabled: true }); assert.equal(reel.snapshot().holding, false);
    assert.equal(advance(reel, REELING_RULES.limitMs).stage, "escaped");
});

test("random power: menu/blur pauses all forces, random-pull time and inputs; resume never replays effort", () => {
    for (const assist of [false, true]) for (const phase of ["ready", "steady", "warning", "surge"] as const) {
        const reel = new ReelingChallenge("pause-each-pull"), drive = createReelDriver();
        reel.input({ type: "clash-assist", enabled: assist });
        if (phase !== "ready") {
            for (let i = 0; i < 180; i++) {
                drive(reel.snapshot(), input => reel.input(input)); reel.update(1000 / 60);
                if (reel.snapshot().fight === phase) break;
            }
            assert.equal(reel.snapshot().fight, phase);
        }
        reel.input({ type: "pause", paused: true }); const paused = reel.snapshot();
        for (let i = 0; i < 50; i++) {
            reel.input({ type: "tap" }); reel.input({ type: "hold", held: true }); reel.input({ type: "clash-assist", enabled: !assist });
            assert.deepEqual(reel.update(60000), paused);
        }
        reel.input({ type: "pause", paused: false });
        assert.deepEqual(reel.snapshot(), { ...paused, paused: false });
        reel.update(16); assert.equal(reel.snapshot().holding, false); assert.equal(reel.snapshot().effort, false);
    }
});

test("random power: Let fish go works before/during any random pull; snapshots and terminal outcomes cannot be mutated", () => {
    for (const phase of ["ready", "warning", "surge"] as const) {
        const reel = new ReelingChallenge("let-go-anytime"), drive = createReelDriver();
        if (phase !== "ready") {
            for (let i = 0; i < 180 && reel.snapshot().fight !== phase; i++) {
                drive(reel.snapshot(), input => reel.input(input)); reel.update(1000 / 60);
            }
            assert.equal(reel.snapshot().fight, phase);
        }
        const snapshot = reel.snapshot(); snapshot.progress = 10; snapshot.fish = 10;
        assert.notEqual(reel.snapshot().progress, 10); assert.notEqual(reel.snapshot().fish, 10);
        reel.input({ type: "let-go" }); const terminal = reel.snapshot();
        assert.equal(terminal.stage, "escaped"); assert.equal(terminal.holding, false); assert.equal(terminal.effort, false);
        reel.input({ type: "tap" }); reel.input({ type: "clash-assist", enabled: true }); reel.input({ type: "pause", paused: true });
        assert.deepEqual(reel.update(60000), terminal);
    }
});

test("random power: active deadline resolves stalemates, invalid deltas do nothing and slow frames are bounded", () => {
    const { state } = play("deadline-continuous", { stalemate: true });
    assert.equal(state.stage, "escaped"); assert.equal(state.elapsedMs, REELING_RULES.limitMs);
    const reel = new ReelingChallenge("invalid"); reel.input({ type: "tap" }); const initial = reel.snapshot();
    for (const delta of [NaN, Infinity, -10, 0]) assert.deepEqual(reel.update(delta), initial);
    const slow = reel.update(60000); assert.ok(slow.elapsedMs <= 100.001); assert.equal(slow.stage, "reeling");
});

function render(changes: Partial<FishingReelState>, suspended = false) {
    return renderToStaticMarkup(createElement(FishingReelPanel, {
        state: { ...new ReelingChallenge("power-ui").snapshot(), ...changes }, controller: null, suspended, onPause() {},
    }));
}

test("random power UI: one underwater window and permanent opposing meter; no notes, tracking, round pips or changing anchor", () => {
    const html = render({ stage: "reeling", progress: 0.7, taps: 4, effort: true });
    assert.ok(html.includes('data-reel-taps="4"')); assert.ok(html.includes('aria-valuenow="70"'));
    for (const part of ["fishing-reel-bobber", "fishing-reel-fish-art", "fishing-reel-line", "fishing-reel-power-you", "fishing-reel-power-fish", "fishing-reel-power-meet"]) assert.ok(html.includes(part));
    for (const part of ["data-outcome", "data-placement", "data-clash", "fishing-reel-note", "fishing-reel-zone", "fishing-reel-clash-rounds"]) assert.ok(!html.includes(part), part);
    assert.equal((html.match(/class="fishing-reel-shell"/g) ?? []).length, 1);
    assert.equal((html.match(/role="progressbar"/g) ?? []).length, 1);
    const button = html.match(/<button[^>]*class="fishing-reel-hold[^>]*>/)![0];
    assert.ok(!button.includes("aria-pressed"), "tapping is momentary, not a misleading toggle");
    const css = readFileSync("src/app/globals.css", "utf8");
    assert.ok(css.includes("width: min(680px, calc(100% - 24px")); assert.ok(css.includes("min-height: 44px"));
});

test("random power UI: concise tap/hold/pause cues and accessible explanations are honest and translated", () => {
    for (const [changes, message] of [
        [{}, "Tap to start"], [{ assist: true }, "Hold to start"], [{ stage: "reeling", fight: "surge" }, "Fish pulling!"],
    ] as [Partial<FishingReelState>, string][]) {
        const html = render(changes); assert.ok(html.includes(translate("id", message)));
        assert.ok(html.includes(translate("id", "Let fish go"))); assert.ok(html.includes(translate("id", "Hold instead of tapping")));
    }
    const assisted = render({ stage: "reeling", assist: true, holding: true, effort: true });
    assert.ok(assisted.includes(translate("id", "HOLD"))); assert.ok(assisted.includes('aria-pressed="true"'));
    const paused = render({ stage: "reeling", effort: true }, true);
    assert.ok(paused.includes('data-reeling="false"')); assert.ok(paused.includes('data-active="false"')); assert.ok(paused.includes('inert=""'));
    assert.ok(paused.includes(translate("id", "Paused"))); assert.equal(CLASH_ASSIST_STORAGE_KEY, "learning-world.fishing.clash-assist.v1");
    const messages = ["Tap to start", "Fish pulling!", "HOLD", "Hold", "Hold instead of tapping",
        "Tap F / Space or the button to reel against random fish pulls. Fill the meter to catch it; an empty meter or expired time lets it escape. Hold instead of tapping is optional.",
        "Enter activates the button; with hold assistance it toggles the hold. Escape opens the menu. Let fish go is always available.",
        getActivity("fishing").quickInstruction, getActivity("fishing").tagline];
    for (const message of messages) { assert.ok(hasTranslation(message), message); assert.equal(translate("en", translate("id", message)), message); }
    for (const message of getActivity("fishing").guide.steps) assert.ok(hasTranslation(message), message);
});
