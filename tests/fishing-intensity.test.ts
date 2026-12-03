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
            assert.ok(Math.abs(s.bodyBend - previous.bodyBend) < 1.3, "the rear joint eases through phase edges");
            assert.ok(Math.abs(s.tailAngle - previous.tailAngle) < 3.8, "tail strokes never snap to a new phase");
            assert.ok(Math.abs(s.tailFan - previous.tailFan) < 0.06, "the caudal fin opens/closes continuously");
            assert.ok(Math.abs(s.floatAngle - previous.floatAngle) < 1.2); previous = s;
        }
        assert.ok(surges >= 2, `${id}: actual random resistance is encountered`);
    }
});

test("random resistance: repeated tail strokes lunge away/down, then drag the damped float instead of moving one rigid pair", () => {
    for (const id of ids) {
        const reel = new ReelingChallenge(id);
        reel.input({ type: "clash-assist", enabled: true }); reel.input({ type: "hold", held: true });
        const states = Array.from({ length: 240 }, () => reel.update(1000 / 60));
        const first = states.find(s => s.fight === "surge")!;
        const end = states.find(s => s.elapsedMs > first.elapsedMs && s.fight === "steady")!;
        const stroke = states.filter(s => s.elapsedMs >= first.elapsedMs - 50 && s.elapsedMs < end.elapsedMs + 100);
        const side = first.fishDirection;
        const peaks = (key: "fish" | "float" | "tailAngle") => {
            const direction = key === "tailAngle" ? 1 : side;
            return stroke.filter((s, i) => i > 0 && i < stroke.length - 1 && s[key] * direction > stroke[i - 1][key] * direction
                && s[key] * direction >= stroke[i + 1][key] * direction);
        };
        const fishPeaks = peaks("fish"), floatPeaks = peaks("float");
        assert.ok(peaks("tailAngle").length >= 2, `${id}: multiple tail strokes within ONE continuous pull`);
        assert.ok(fishPeaks.length >= 1, `${id}: a lunge and recoil, not monotonous sliding`);
        assert.ok(fishPeaks.some(fish => floatPeaks.some(float => {
            const lag = float.elapsedMs - fish.elapsedMs; return lag >= 20 && lag <= 150;
        })), `${id}: fish leads; the loaded float follows, not a simultaneous decorative bob`);
        const range = (key: "fish" | "tailAngle") => Math.max(...stroke.map(s => s[key])) - Math.min(...stroke.map(s => s[key]));
        assert.ok(range("fish") > 0.02, `${id}: visible counter-pull, not only a meter change`);
        assert.ok(range("tailAngle") > 16 && range("tailAngle") < 28, `${id}: stronger but bounded tail work`);
        const divingStrokes = stroke.filter((s, i) => i > 0 && (s.fish - stroke[i - 1].fish) * side > 0.0005
            && s.fishDepth > stroke[i - 1].fishDepth);
        assert.ok(divingStrokes.length >= 12, `${id}: the fish actually pulls away AND deeper`);
    }
});

test("random resistance: spring momentum and tail phase freeze through long suspension without a resume kick or reroll", () => {
    const paused = new ReelingChallenge("spring-pause"), reference = new ReelingChallenge("spring-pause");
    for (const reel of [paused, reference]) {
        reel.input({ type: "clash-assist", enabled: true }); reel.input({ type: "hold", held: true });
        for (let frame = 0; frame < 110; frame++) reel.update(1000 / 60);
        reel.input({ type: "pause", paused: true });
    }
    const frozen = paused.snapshot();
    for (let frame = 0; frame < 200; frame++) assert.deepEqual(paused.update(60000), frozen);
    for (const reel of [paused, reference]) { reel.input({ type: "pause", paused: false }); reel.input({ type: "hold", held: true }); }
    for (let frame = 0; frame < 120; frame++) assert.deepEqual(paused.update(1000 / 60), reference.update(1000 / 60));
});

test("random resistance: continuous effort reels the fish closer and shallower than leaving the same fish unattended", () => {
    for (const id of ids) {
        const active = new ReelingChallenge(id), idle = new ReelingChallenge(id), drive = createReelDriver();
        idle.input({ type: "tap" });
        let a = active.snapshot(), b = idle.snapshot();
        for (let frame = 0; frame < 150; frame++) {
            drive(a, input => active.input(input)); a = active.update(1000 / 60); b = idle.update(1000 / 60);
            for (const key of ["fishForce", "pull", "bodyBend", "tailAngle", "tailFan"] as const) {
                assert.ok(Math.abs(a[key] - b[key]) < 1e-10, `inputs don't reroll the fish's seeded ${key}`);
            }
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
        for (const s of states) for (const key of ["progress", "fish", "float", "fishDepth", "floatDepth", "fishAngle", "floatAngle", "bodyBend", "tailAngle", "tailFan", "pull", "tension", "fishForce", "playerForce"] as const) {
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
