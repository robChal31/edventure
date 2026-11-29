import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CLASH_RULES, REELING_RULES, ReelingChallenge, type FishingReelState } from "../src/game/activities/fishing/reeling-challenge";
import FishingReelPanel, { CLASH_ASSIST_STORAGE_KEY } from "../src/components/student/fishing-reel-panel";
import { hybridInput } from "./helpers/fishing-input";
import { hasTranslation, translate } from "../src/i18n/translate";
import { getActivity } from "../src/quiz/activities";

function advance(reel: ReelingChallenge, ms: number) {
    for (let left = ms; left > 0; left -= Math.min(100, left)) reel.update(Math.min(100, left));
    return reel.snapshot();
}
function firstClash(id = "first-clash") {
    const reel = new ReelingChallenge(id);
    for (let frame = 0; frame < 600 && reel.snapshot().clash.phase !== "ready"; frame++) {
        hybridInput(reel.snapshot(), input => reel.input(input)); reel.update(1000 / 60);
    }
    assert.equal(reel.snapshot().clash.phase, "ready");
    return reel;
}
function play(id: string, { fps = 60, trackingMs = 0, tappingMs = 400, assist = false, lose = [] as number[], stalemate = false } = {}) {
    const reel = new ReelingChallenge(id); reel.input({ type: "clash-assist", enabled: assist });
    let state = reel.snapshot(), nextTrack = 0, nextTap = 0, time = 0;
    const history: FishingReelState[] = [];
    for (let frame = 0; frame < 6000 && (state.stage === "ready" || state.stage === "reeling"); frame++) {
        if (state.stage === "ready") reel.input({ type: "hold", held: true });
        else if (state.clash.phase === "tracking") {
            if (state.elapsedMs >= nextTrack) {
                const track = !stalemate || state.progress < 0.56;
                reel.input({ type: "hold", held: track ? state.fish >= state.zone : state.fish < state.zone });
                nextTrack = state.elapsedMs + trackingMs;
            }
        } else {
            nextTrack = 0;
            const c = state.clash, win = !lose.includes(c.round);
            if (c.phase === "ready") {
                reel.input(assist ? { type: "hold", held: true } : { type: "tap" }); nextTap = tappingMs;
            } else if (c.phase === "active") {
                if (assist) reel.input({ type: "hold", held: win });
                else if (win && c.elapsedMs + 1e-6 >= nextTap) { reel.input({ type: "tap" }); nextTap = c.elapsedMs + tappingMs; }
            }
        }
        state = reel.update(1000 / fps); history.push(state); time += Math.min(100, 1000 / fps);
    }
    return { state, history, time, reel };
}

const ids = Array.from({ length: 24 }, (_, i) => `fishing-reel-${i + 1}`);

test("power clash: three distinct contests alternate with real tracking, and a filled meter cannot skip them", () => {
    const { state, history, time } = play("three-real-pulls");
    assert.equal(state.stage, "caught"); assert.deepEqual(state.clash.outcomes, ["won", "won", "won"]);
    assert.ok(time > 6000 && time < 18000);
    const rounds = history.filter((s, i) => s.clash.phase === "ready" && history[i - 1]?.clash.phase !== "ready");
    assert.deepEqual(rounds.map(s => s.clash.round), [1, 2, 3]);
    for (const [index, s] of rounds.entries()) {
        assert.ok(Math.abs(s.elapsedMs - CLASH_RULES.atTrackingMs[index]) <= 1000 / 60 + 0.01);
        assert.equal(s.holding, false, "a held tracking input never carries into a clash");
    }
    for (const s of history.filter(s => s.clash.outcomes.length < CLASH_RULES.total)) {
        assert.ok(s.progress <= CLASH_RULES.pendingProgressCap); assert.notEqual(s.stage, "caught");
    }
    for (let i = 1; i < history.length; i++) {
        if (history[i - 1].clash.phase === "active" && history[i].clash.phase === "active") {
            assert.equal(history[i].fish, history[i - 1].fish); assert.equal(history[i].zone, history[i - 1].zone);
            assert.equal(history[i].elapsedMs, history[i - 1].elapsedMs, "no tracking/quiz time is spent on a duel");
        }
    }
});

test("power clash: every new action has unlimited reading/preparation and no automatic mash from an old hold", () => {
    const reel = firstClash(); const ready = reel.snapshot();
    for (let i = 0; i < 100; i++) { reel.input({ type: "hold", held: true }); reel.update(60000); }
    assert.deepEqual(reel.snapshot(), ready);
    reel.input({ type: "tap" }); const started = reel.snapshot();
    assert.equal(started.clash.phase, "active"); assert.equal(started.clash.taps, 1); assert.equal(started.clash.elapsedMs, 0);
    assert.equal(started.elapsedMs, ready.elapsedMs);
    assert.ok(started.clash.power > ready.clash.power);
});

test("power clash: steady, non-frantic tapping wins all six routes at 10/30/60/120 FPS and coarse steering", () => {
    for (const id of ids) for (const fps of [10, 30, 60, 120]) {
        const { state } = play(id, { fps, trackingMs: 350, tappingMs: 500 });
        assert.equal(state.stage, "caught", `${id}: ${fps} FPS`);
        assert.equal(state.clash.outcomes.filter(r => r === "won").length, 3);
    }
    for (const id of ids) for (const tappingMs of [400, 600, 800]) {
        assert.equal(play(id, { trackingMs: 400, tappingMs }).state.stage, "caught", `${id}: ${tappingMs}ms tapping`);
    }
});

test("power clash: one lost round is recoverable anywhere, but too few wins genuinely loses the fish", () => {
    for (const lose of [[1], [2], [3]]) for (const id of ids) {
        const { state } = play(id, { lose, trackingMs: 350, tappingMs: 500 });
        assert.equal(state.stage, "caught", `${id}: lose ${lose}`);
        assert.equal(state.clash.outcomes.filter(r => r === "won").length, CLASH_RULES.winsRequired);
    }
    for (const lose of [[1, 2], [1, 3], [2, 3], [1, 2, 3]]) {
        const { state } = play("lost-power-duels", { lose });
        assert.equal(state.stage, "escaped"); assert.equal(state.progress, 0);
        assert.equal(state.clash.outcomes.length, 3);
    }
});

test("power clash: spam is capped by active model time; taps cannot be banked or win in one instant", () => {
    const reel = firstClash();
    for (let i = 0; i < 1000; i++) reel.input({ type: "tap" });
    assert.equal(reel.snapshot().clash.taps, 1);
    advance(reel, CLASH_RULES.minTapIntervalMs - 1); reel.input({ type: "tap" });
    assert.equal(reel.snapshot().clash.taps, 1);
    advance(reel, 2); reel.input({ type: "tap" }); assert.equal(reel.snapshot().clash.taps, 2);
    assert.equal(reel.snapshot().clash.phase, "active");
    const lost = advance(reel, CLASH_RULES.limitMs);
    assert.equal(lost.clash.phase, "result"); assert.equal(lost.clash.result, "lost");
    const count = lost.clash.taps;
    for (let i = 0; i < 100; i++) reel.input({ type: "tap" });
    assert.equal(reel.snapshot().clash.taps, count);
    advance(reel, CLASH_RULES.resultMs); const tracking = reel.snapshot();
    for (let i = 0; i < 100; i++) reel.input({ type: "tap" });
    assert.deepEqual(reel.snapshot(), tracking);
});

test("power clash: simply holding in tap mode does not auto-win; explicit hold assistance can win every round", () => {
    const reel = firstClash(); reel.input({ type: "tap" }); reel.input({ type: "hold", held: true });
    const lost = advance(reel, CLASH_RULES.limitMs);
    assert.equal(lost.clash.result, "lost"); assert.equal(lost.clash.taps, 1);
    for (const id of ids) {
        const result = play(id, { assist: true, trackingMs: 350 });
        assert.equal(result.state.stage, "caught", id); assert.deepEqual(result.state.clash.outcomes, ["won", "won", "won"]);
        assert.ok(result.history.every(s => s.clash.taps === 0), "assistance is a deliberate sustained action, not fake taps");
    }
});

test("power clash: menu/blur pauses timers, effort and all inputs; resume never replays tapping or an assisted hold", () => {
    for (const assist of [false, true]) for (const phase of ["ready", "active", "result"] as const) {
        const reel = firstClash(); reel.input({ type: "clash-assist", enabled: assist });
        if (phase !== "ready") { reel.input(assist ? { type: "hold", held: true } : { type: "tap" }); advance(reel, phase === "result" ? CLASH_RULES.limitMs : 300); }
        assert.equal(reel.snapshot().clash.phase, phase);
        reel.input({ type: "pause", paused: true }); const paused = reel.snapshot();
        for (let i = 0; i < 50; i++) {
            reel.input({ type: "tap" }); reel.input({ type: "hold", held: true }); reel.input({ type: "clash-assist", enabled: !assist });
            assert.deepEqual(reel.update(60000), paused);
        }
        reel.input({ type: "pause", paused: false }); const resumed = reel.snapshot();
        assert.equal(resumed.holding, false); assert.equal(resumed.clash.effort, false);
        assert.equal(resumed.clash.elapsedMs, paused.clash.elapsedMs); assert.equal(resumed.clash.power, paused.clash.power);
        reel.update(16); assert.equal(reel.snapshot().clash.effort, false);
    }
});

test("power clash: Let fish go works in every phase and terminal results/snapshot internals remain immutable", () => {
    for (const phase of ["tracking", "ready", "active", "result"] as const) {
        const reel = firstClash();
        if (phase === "tracking") { reel.input({ type: "tap" }); advance(reel, CLASH_RULES.limitMs + CLASH_RULES.resultMs); }
        if (phase === "active" || phase === "result") { reel.input({ type: "tap" }); if (phase === "result") advance(reel, CLASH_RULES.limitMs); }
        assert.equal(reel.snapshot().clash.phase, phase);
        const snapshot = reel.snapshot(); snapshot.clash.power = 10; (snapshot.clash.outcomes as string[]).push("won");
        assert.notEqual(reel.snapshot().clash.power, 10); assert.notDeepEqual(reel.snapshot().clash.outcomes, snapshot.clash.outcomes);
        reel.input({ type: "let-go" }); const terminal = reel.snapshot();
        assert.equal(terminal.stage, "escaped"); assert.equal(terminal.holding, false); assert.equal(terminal.clash.effort, false);
        reel.input({ type: "tap" }); reel.input({ type: "clash-assist", enabled: true }); reel.input({ type: "pause", paused: true });
        assert.deepEqual(reel.update(60000), terminal);
    }
});

test("power clash: the tracking deadline still resolves stalemates after winning duels, and invalid deltas do nothing", () => {
    const { state } = play("deadline-with-duels", { stalemate: true });
    assert.equal(state.stage, "escaped"); assert.equal(state.elapsedMs, REELING_RULES.limitMs);
    const reel = firstClash(); reel.input({ type: "tap" }); const initial = reel.snapshot();
    for (const delta of [NaN, Infinity, -10, 0]) assert.deepEqual(reel.update(delta), initial);
    const slow = reel.update(60000); assert.ok(slow.clash.elapsedMs <= 100.001); assert.equal(slow.clash.phase, "active");
});

function render(changes: Partial<FishingReelState["clash"]>, suspended = false) {
    const base = new ReelingChallenge("clash-ui").snapshot();
    return renderToStaticMarkup(createElement(FishingReelPanel, {
        state: { ...base, stage: "reeling", clash: { ...base.clash, round: 1, ...changes } }, controller: null, suspended, onPause() {},
    }));
}

test("power clash UI: one underwater window, opposing power fronts and three result pips without a camera/anchor change", () => {
    const html = render({ phase: "active", power: 0.7, taps: 4, effort: true });
    assert.ok(html.includes('data-clash-phase="active"')); assert.ok(html.includes('data-clash-round="1"'));
    assert.ok(html.includes('data-clash-taps="4"')); assert.ok(html.includes('aria-valuenow="70"'));
    assert.ok(html.includes(translate("id", "Your power against the fish")));
    for (const part of ["fishing-reel-bobber", "fishing-reel-fish-art", "fishing-reel-line", "fishing-reel-power-you", "fishing-reel-power-fish", "fishing-reel-power-meet"]) assert.ok(html.includes(part));
    assert.equal((html.match(/data-outcome=/g) ?? []).length, 3);
    assert.equal((html.match(/class="fishing-reel-shell"/g) ?? []).length, 1);
    assert.ok(!html.includes("data-placement")); assert.ok(!html.includes("fishing-reel-surge-arrow"), "no steering arrows while the fish/float are held for a clash");
    const button = html.match(/<button[^>]*class="fishing-reel-hold[^>]*>/)![0];
    assert.ok(!button.includes("aria-pressed"), "mash is a momentary action, not a misleading toggle");
    const css = readFileSync("src/app/globals.css", "utf8");
    assert.ok(css.includes('.fishing-reel-progress.is-clash::after')); assert.ok(css.includes('border-left: 1px dashed #fff8'));
});

test("power clash UI: fresh-action prompts, result/recovery, hold assistance and pause are honest and translated", () => {
    for (const [phase, message] of [["ready", "Fish pulling! Start the clash"], ["active", "Tap! Push back!"], ["result", "Clash won!"]] as const) {
        const html = render({ phase, result: phase === "result" ? "won" : null }); assert.ok(html.includes(translate("id", message)));
        assert.ok(html.includes(translate("id", "Let fish go"))); assert.ok(html.includes(translate("id", "Hold instead of tapping")));
    }
    const assisted = render({ phase: "active", assist: true, effort: true });
    assert.ok(assisted.includes(translate("id", "Hold! Push back!"))); assert.ok(assisted.includes(translate("id", "HOLD POWER")));
    const paused = render({ phase: "active", effort: true }, true);
    assert.ok(paused.includes('data-reeling="false"')); assert.ok(paused.includes('data-active="false"')); assert.ok(paused.includes('inert=""'));
    assert.ok(paused.includes(translate("id", "Paused")));
    assert.equal(CLASH_ASSIST_STORAGE_KEY, "learning-world.fishing.clash-assist.v1");
    const messages = ["POWER CLASH!", "Fish pulling! Start the clash", "Tap! Push back!", "Hold! Push back!", "Clash won!", "Fish won — recover!",
        "Power clash {round} of {total}.", "Clash {round}/{total}", "Your power against the fish", "YOU", "FISH", "GET READY", "TAP!", "HOLD POWER", "Hold instead of tapping", "Win {wins}/{total}",
        "Win two of three power clashes. Each waits for your first tap or assisted hold. Tracking time pauses during clashes. Hold instead of tapping is optional.",
        getActivity("fishing").quickInstruction, getActivity("fishing").tagline];
    for (const message of messages) { assert.ok(hasTranslation(message), message); assert.equal(translate("en", translate("id", message)), message); }
    for (const message of getActivity("fishing").guide.steps) assert.ok(hasTranslation(message), message);
});
