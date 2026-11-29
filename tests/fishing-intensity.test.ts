import { hybridInput } from "./helpers/fishing-input";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReelingChallenge, REELING_RULES, type FishingReelState } from "../src/game/activities/fishing/reeling-challenge";
import FishingReelPanel from "../src/components/student/fishing-reel-panel";
import { hasTranslation, translate } from "../src/i18n/translate";
import { getActivity } from "../src/quiz/activities";

function play(id: string, fps = 60, sampleMs = 0, untilMs = Infinity) {
    const reel = new ReelingChallenge(id), states: FishingReelState[] = [];
    reel.input({ type: "hold", held: true });
    let state = reel.snapshot(), nextInput = 0;
    for (let frame = 0; frame < 2000 && state.stage === "reeling" && state.elapsedMs < untilMs; frame++) {
        if (state.clash.phase !== "tracking") {
            hybridInput(state, input => reel.input(input)); nextInput = 0;
        } else if (state.elapsedMs >= nextInput) {
            reel.input({ type: "hold", held: state.fish >= state.zone });
            nextInput = state.elapsedMs + sampleMs;
        }
        state = reel.update(1000 / fps); states.push(state);
    }
    return { reel, state, states };
}

const ids = Array.from({ length: 24 }, (_, index) => `fishing-reel-${index + 1}`);

test("intense reeling: consecutive catches have six deterministic, smooth trajectories rather than one memorized route", () => {
    const signatures = new Set<string>();
    for (const id of ids) {
        const { states } = play(id, 60, 0, 3500);
        assert.deepEqual(play(id, 60, 0, 3500).states, states, "same id and inputs replay exactly");
        signatures.add(states.map(s => s.fish.toFixed(5)).join(","));
        let previousFish = 0.5;
        for (const s of states) {
            assert.ok(s.fish >= 0.18 - 1e-8 && s.fish <= 0.82 + 1e-8, "fish art stays inside the bar");
            assert.ok(Math.abs(s.fish - previousFish) < 0.02, "no teleports or unreadable one-frame jumps");
            assert.ok(s.zone >= s.zoneWidth / 2 && s.zone <= 1 - s.zoneWidth / 2);
            assert.ok([-1, 0, 1].includes(s.fightDirection));
            previousFish = s.fish;
        }
    }
    assert.equal(signatures.size, 6);
});

test("intense reeling: every early surge has a full directional warning before movement accelerates", () => {
    for (const id of ids) {
        let previous: FishingReelState | undefined, warning: FishingReelState | undefined, surges = 0;
        for (const s of play(id, 60, 0, 3500).states) {
            if (s.fight === "warning" && previous?.fight !== "warning") warning = s;
            if (s.fight === "surge" && previous?.fight !== "surge") {
                assert.ok(warning, id); assert.equal(warning.fightDirection, s.fightDirection, id);
                assert.ok(Math.abs(s.elapsedMs - warning.elapsedMs - REELING_RULES.warningMs) <= 1000 / 60 + 0.01, id);
                surges++; warning = undefined;
            }
            if (previous && s.fight === "surge" && Math.abs(s.fish - previous.fish) > 1e-8) {
                assert.equal(Math.sign(s.fish - previous.fish), s.fightDirection, "cue matches the actual dart");
            }
            previous = s;
        }
        assert.equal(surges, 2, id);
    }
});

test("intense reeling: all routes remain catchable at 10/30/60/120 FPS and with coarse hold/release inputs", () => {
    for (const id of ids) {
        for (const fps of [10, 30, 60, 120]) {
            const { state } = play(id, fps);
            assert.equal(state.stage, "caught", `${id}: ${fps} FPS`);
            assert.ok(state.elapsedMs >= 3300 && state.elapsedMs < 6000);
        }
        // No one-frame-perfect input: sample only every 150–400ms, without anticipating warnings.
        for (const sampleMs of [150, 200, 250, 300, 350, 400]) {
            const { state } = play(id, 60, sampleMs);
            assert.equal(state.stage, "caught", `${id}: ${sampleMs}ms inputs`);
            assert.ok(state.elapsedMs < REELING_RULES.limitMs);
        }
    }
});

test("intense reeling: the final zone narrows smoothly once, and never expands/oscillates when the catch meter falls", () => {
    for (const id of ids.slice(0, 6)) {
        const { states } = play(id);
        let previousWidth = REELING_RULES.zoneWidth as number;
        for (const s of states) {
            assert.ok(s.zoneWidth <= previousWidth && s.zoneWidth >= REELING_RULES.finishingZoneWidth);
            assert.ok(previousWidth - s.zoneWidth <= REELING_RULES.finishingShrinkPerSecond / 60 + 1e-8);
            if (!s.finishing) assert.equal(s.zoneWidth, REELING_RULES.zoneWidth);
            previousWidth = s.zoneWidth;
        }
        assert.equal(states.at(-1)?.zoneWidth, REELING_RULES.finishingZoneWidth);
    }
    const { reel } = play("final-comeback", 60, 0, 2400);
    let state = reel.snapshot(); assert.equal(state.finishing, true);
    for (let i = 0; i < 1000 && state.progress >= 0.7; i++) {
        const width = state.zoneWidth;
        hybridInput(state, input => reel.input(input), { track: false, winClash: false }); state = reel.update(1000 / 60);
        assert.equal(state.finishing, true); assert.ok(state.zoneWidth <= width);
    }
    assert.ok(state.progress < REELING_RULES.finishingProgress);
    assert.equal(state.stage, "reeling", "a mistake is recoverable, not a sudden forced failure");
});

test("intense reeling: a short slip gets recovery time, but staying out drains the meter", () => {
    const { reel } = play("edge-recovery", 60, 0, 1400);
    let state = reel.snapshot();
    reel.input({ type: "hold", held: state.fish < state.zone });
    for (let i = 0; i < 100 && state.tracking; i++) state = reel.update(10);
    assert.equal(state.tracking, false);
    const before = state.progress;
    for (let i = 0; i < Math.floor(REELING_RULES.slipGraceMs / 10) - 2; i++) {
        state = reel.update(10); assert.equal(state.tracking, false); assert.equal(state.progress, before);
    }
    for (let i = 0; i < 10; i++) state = reel.update(10);
    assert.ok(state.progress < before); assert.equal(state.stage, "reeling");
});

test("intense reeling: warnings, surges and the narrowed final zone all freeze during pause and require a fresh hold", () => {
    for (const phase of ["warning", "surge", "finishing"] as const) {
        const reel = new ReelingChallenge("pause-fight"); reel.input({ type: "hold", held: true });
        let state = reel.snapshot();
        for (let i = 0; i < 400 && !(phase === "finishing" ? state.finishing : state.fight === phase); i++) {
            hybridInput(state, input => reel.input(input)); state = reel.update(1000 / 60);
        }
        assert.ok(phase === "finishing" ? state.finishing : state.fight === phase);
        reel.input({ type: "pause", paused: true }); const paused = reel.snapshot();
        for (let i = 0; i < 100; i++) reel.update(60000);
        assert.deepEqual(reel.snapshot(), paused);
        reel.input({ type: "pause", paused: false });
        assert.deepEqual(reel.snapshot(), { ...paused, paused: false, holding: false });
    }
});

test("intense reeling: ignoring the fight still genuinely loses every pattern without a one-slip instant loss", () => {
    for (const id of ids) for (const held of [false, true]) {
        const reel = new ReelingChallenge(id); reel.input({ type: "hold", held: true }); reel.input({ type: "hold", held });
        let state = reel.snapshot();
        for (let i = 0; i < 1800 && state.stage === "reeling"; i++) {
            if (state.clash.phase === "tracking") reel.input({ type: "hold", held });
            else hybridInput(state, input => reel.input(input), { winClash: false });
            state = reel.update(1000 / 60);
        }
        assert.equal(state.stage, "escaped", `${id}: ${held}`);
        assert.equal(state.progress, 0); assert.ok(state.elapsedMs > 1000);
    }
});

function render(overrides: Partial<FishingReelState> = {}, suspended = false) {
    return renderToStaticMarkup(createElement(FishingReelPanel, {
        state: { ...new ReelingChallenge("fight-ui").snapshot(), ...overrides },
        controller: null, suspended, onPause() {},
    }));
}

test("intense reeling UI: directional warnings, surges, final push and danger use honest localized cues", () => {
    const active = { stage: "reeling" as const, elapsedMs: 1000 };
    for (const [fight, direction, cue] of [
        ["warning", 1, "Surge right soon →"], ["warning", -1, "← Surge left soon"],
        ["surge", 1, "Surging right →"], ["surge", -1, "← Surging left"],
    ] as const) {
        const html = render({ ...active, fight, fightDirection: direction });
        assert.ok(html.includes(translate("id", cue))); assert.ok(html.includes("fishing-reel-surge-arrow"));
        assert.ok(html.includes(`data-fight="${fight}"`)); assert.ok(html.includes(`data-fight-direction="${direction}"`));
    }
    const final = render({ ...active, finishing: true, zoneWidth: REELING_RULES.finishingZoneWidth });
    assert.ok(final.includes(translate("id", "Last push!"))); assert.ok(final.includes(`data-zone-width="${REELING_RULES.finishingZoneWidth}"`));
    for (const overrides of [{ progress: 0.15 }, { elapsedMs: 7100 }]) {
        const danger = render({ ...active, ...overrides });
        assert.ok(danger.includes('data-danger="true"')); assert.ok(danger.includes(translate("id", "Fish slipping away!")));
    }
    for (const message of ["Watch the surge arrow!", "Surge right soon →", "← Surge left soon", "Surging right →", "← Surging left",
        "Last push!", "Fish slipping away!", "An arrow warns before each surge. The zone narrows near the catch."]) {
        assert.ok(hasTranslation(message), message); assert.equal(translate("en", translate("id", message)), message);
    }
    assert.ok(getActivity("fishing").guide.steps.includes("An arrow warns before each surge. The zone narrows near the catch."));
});

test("intense reeling UI: ready has no running countdown, paused cues never pretend to be active", () => {
    const ready = render();
    assert.ok(ready.includes(translate("id", "Hold to start"))); assert.ok(ready.includes(translate("id", "Watch the surge arrow!")));
    assert.equal(ready.includes("fishing-reel-surge-arrow"), false); assert.equal(ready.includes('data-danger="true"'), false);
    for (const suspended of [false, true]) {
        const html = render({ stage: "reeling", fight: "surge", fightDirection: 1, holding: true, paused: !suspended }, suspended);
        assert.ok(html.includes('data-active="false"')); assert.ok(html.includes('data-reeling="false"'));
        assert.ok(html.includes(translate("id", "Paused"))); assert.equal(html.includes("fishing-reel-surge-arrow"), false);
        assert.equal(html.includes(translate("id", "Surging right →")), false);
    }
});
