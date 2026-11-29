import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReelingChallenge, REELING_RULES, type FishingReelState } from "../src/game/activities/fishing/reeling-challenge";
import FishingReelPanel from "../src/components/student/fishing-reel-panel";
import { hasTranslation, translate } from "../src/i18n/translate";
import { createReelDriver } from "./helpers/fishing-input";

const ids = Array.from({ length: 24 }, (_, i) => `fishing-reel-${i + 1}`);
function play(id: string, cadence = 600, untilMs = Infinity) {
    const reel = new ReelingChallenge(id), drive = createReelDriver(cadence), states: FishingReelState[] = [];
    let state = reel.snapshot();
    for (let frame = 0; frame < 2000 && (state.stage === "ready" || state.stage === "reeling") && state.elapsedMs < untilMs; frame++) {
        drive(state, input => reel.input(input)); state = reel.update(1000 / 60); states.push(state);
    }
    return { reel, states, state };
}

test("random resistance: seeded timing/strength varies per fish rather than repeating three fixed contests", () => {
    const timings = new Set<number>(), signatures = new Set<string>();
    for (const id of ids) {
        const { states } = play(id, 600, 3500);
        assert.deepEqual(play(id, 600, 3500).states, states, "same seed + inputs deterministically replays");
        signatures.add(states.map(s => s.fishForce.toFixed(4)).join(","));
        const firstSurge = states.find(s => s.fight === "surge"); assert.ok(firstSurge, id);
        timings.add(Math.round(firstSurge.elapsedMs));
    }
    assert.equal(signatures.size, ids.length); assert.ok(timings.size >= 16, `${timings.size} different pull timings`);
});

test("random resistance: wind-up and recovery blend force smoothly, including every fish/float coordinate", () => {
    for (const id of ids) {
        let previous = new ReelingChallenge(id).snapshot(), warning: FishingReelState | undefined, surges = 0;
        for (const s of play(id).states) {
            if (s.fight === "warning" && previous.fight !== "warning") warning = s;
            if (s.fight === "surge" && previous.fight !== "surge") {
                assert.ok(warning, `${id}: visible wind-up before resistance`);
                const lead = s.elapsedMs - warning.elapsedMs;
                assert.ok(lead >= 240 && lead <= 460, `${id}: ${lead}ms`); surges++; warning = undefined;
            }
            assert.ok(Math.abs(s.fishForce - previous.fishForce) < 0.035, "force never jumps at a phase edge");
            for (const key of ["fish", "float", "fishDepth", "floatDepth", "progress", "tension"] as const) {
                assert.ok(Math.abs(s[key] - previous[key]) < 0.02, `${id}: continuous ${key}`);
            }
            assert.ok(Math.abs(s.fishAngle - previous.fishAngle) < 1.2);
            assert.ok(Math.abs(s.floatAngle - previous.floatAngle) < 1.2); previous = s;
        }
        assert.ok(surges >= 2, `${id}: actual random resistance is encountered`);
    }
});

test("random resistance: continuous effort reels the fish closer and shallower than leaving the same fish unattended", () => {
    for (const id of ids) {
        const active = new ReelingChallenge(id), idle = new ReelingChallenge(id), drive = createReelDriver();
        idle.input({ type: "tap" });
        let a = active.snapshot(), b = idle.snapshot();
        for (let frame = 0; frame < 150; frame++) {
            drive(a, input => active.input(input)); a = active.update(1000 / 60); b = idle.update(1000 / 60);
            assert.ok(Math.abs(a.fishForce - b.fishForce) < 1e-10, "inputs don't reroll the fish's strength/schedule");
        }
        assert.ok(a.progress > b.progress + 0.1, id);
        assert.ok(a.fishDepth < b.fishDepth - 0.03, `${id}: the fish is actually reeled upward`);
        assert.ok(Math.abs(a.fish - a.float) < Math.abs(b.fish - b.float), `${id}: shortened visible tether`);
    }
});

test("random resistance: counter-pulls can recover ground even while tapping, with no irreversible lost-round penalty", () => {
    for (const id of ids) {
        const { states, state } = play(id, 600);
        assert.equal(state.stage, "caught", id);
        const dips = states.filter((s, i) => i > 0 && s.progress < states[i - 1].progress);
        assert.ok(dips.length > 0, `${id}: fish resistance has real stakes, not just decorative movement`);
        assert.ok(dips.some(s => s.fight === "surge"), `${id}: the pull opposes player power`);
        assert.ok(states.some(s => s.progress > 0.85));
    }
});

test("random resistance: the same fish advances comparably at 10/30/60/120 FPS, without frame-count-based strength", () => {
    for (const id of ids.slice(0, 6)) {
        const states = [10, 30, 60, 120].map(fps => {
            const reel = new ReelingChallenge(id); reel.input({ type: "tap" });
            for (let frame = 0; frame < fps * 2; frame++) reel.update(1000 / fps);
            return reel.snapshot();
        });
        for (const s of states) for (const key of ["progress", "fish", "float", "fishForce", "playerForce"] as const) {
            assert.ok(Math.abs(s[key] - states[0][key]) < 0.002, `${id}: FPS-stable ${key}`);
        }
    }
});

test("random resistance: warnings, pulls and the near-catch pose freeze in menus without a stale held input", () => {
    for (const phase of ["warning", "surge", "near-catch"] as const) {
        const reel = new ReelingChallenge("pause-fight"), drive = createReelDriver(); let state = reel.snapshot();
        for (let frame = 0; frame < 900 && !(phase === "near-catch" ? state.progress >= 0.85 : state.fight === phase); frame++) {
            drive(state, input => reel.input(input)); state = reel.update(1000 / 60);
        }
        assert.ok(phase === "near-catch" ? state.progress >= 0.85 : state.fight === phase);
        reel.input({ type: "pause", paused: true }); const paused = reel.snapshot();
        for (let i = 0; i < 100; i++) reel.update(60000);
        assert.deepEqual(reel.snapshot(), paused); reel.input({ type: "pause", paused: false });
        assert.deepEqual(reel.snapshot(), { ...paused, paused: false });
    }
});

test("random resistance: no input and a single held key lose every sampled fish without a one-slip instant loss", () => {
    for (const id of ids) for (const held of [false, true]) {
        const reel = new ReelingChallenge(id); reel.input({ type: "tap" }); reel.input({ type: "hold", held });
        let state = reel.snapshot();
        for (let frame = 0; frame < 1800 && state.stage === "reeling"; frame++) state = reel.update(1000 / 60);
        assert.equal(state.stage, "escaped", `${id}: ${held}`); assert.equal(state.progress, 0); assert.ok(state.elapsedMs > 1500);
    }
});

function render(overrides: Partial<FishingReelState> = {}, suspended = false) {
    return renderToStaticMarkup(createElement(FishingReelPanel, {
        state: { ...new ReelingChallenge("fight-ui").snapshot(), ...overrides }, controller: null, suspended, onPause() {},
    }));
}

test("random resistance UI: pulling, danger and pause use one concise localized cue, not direction/round instructions", () => {
    const active = { stage: "reeling" as const, elapsedMs: 1000 };
    for (const fight of ["warning", "surge"] as const) {
        const html = render({ ...active, fight }); assert.ok(html.includes(translate("id", "Fish pulling!")));
        assert.ok(html.includes(`data-fight="${fight}"`)); assert.ok(!html.includes("fishing-reel-surge-arrow"));
    }
    for (const overrides of [{ progress: 0.15 }, { elapsedMs: REELING_RULES.limitMs - 1500 }]) {
        const html = render({ ...active, ...overrides }); assert.ok(html.includes('data-danger="true"'));
        assert.ok(html.includes(translate("id", "Fish slipping away!")));
    }
    for (const message of ["Tap to start", "Fish pulling!", "Reeling", "Fish slipping away!"]) {
        assert.ok(hasTranslation(message)); assert.equal(translate("en", translate("id", message)), message);
    }
});

test("random resistance UI: ready has no countdown/danger; suspended or paused never claims active reeling", () => {
    const ready = render(); assert.ok(ready.includes(translate("id", "Tap to start"))); assert.ok(ready.includes('data-danger="false"'));
    for (const suspended of [false, true]) {
        const html = render({ stage: "reeling", fight: "surge", holding: true, effort: true, paused: !suspended }, suspended);
        assert.ok(html.includes('data-active="false"')); assert.ok(html.includes('data-reeling="false"'));
        assert.ok(html.includes(translate("id", "Paused"))); assert.ok(!html.includes(translate("id", "Fish pulling!")));
    }
});
