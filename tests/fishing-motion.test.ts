import { test } from "node:test";
import assert from "node:assert/strict";
import { ReelingChallenge, type FishingReelState } from "../src/game/activities/fishing/reeling-challenge";
import { reelLinePath, reelPose } from "../src/game/activities/fishing/reeling-presentation";
import { createReelDriver } from "./helpers/fishing-input";

function firstPull(index: number) {
    const reel = new ReelingChallenge(`fishing-reel-${index}`);
    reel.input({ type: "clash-assist", enabled: true }); reel.input({ type: "hold", held: true });
    const states = Array.from({ length: 260 }, () => reel.update(1000 / 60));
    const warning = states.find(s => s.fight === "warning");
    const surge = states.find(s => s.fight === "surge");
    assert.ok(warning && surge);
    const recovery = states.find(s => s.elapsedMs > surge.elapsedMs && s.fight === "steady");
    assert.ok(recovery);
    const settled = states.find(s => s.elapsedMs >= recovery.elapsedMs + 780);
    assert.ok(settled);
    const strokes = states.filter(s => s.elapsedMs >= surge.elapsedMs - 50 && s.elapsedMs < recovery.elapsedMs + 100);
    return { states, warning, strokes, settled };
}

// These public power checkpoints come from merged PR #29 (bbcf4b7), before this
// animation-only polish. More line payout must not secretly change catch difficulty.
const powerCheckpoints = [
    [1, [[0.597402659, 0.893970172, 0.857640121, 4], [0.761399471, 0.504456872, 0.781971581, 7]]],
    [2, [[0.627323454, 0.953588644, 0.857640121, 4], [0.779691417, 0.361498678, 0.781971581, 7]]],
    [13, [[0.587716678, 0.714483077, 0.857640121, 4], [0.755449369, 0.846189625, 0.781971581, 7]]],
    [24, [[0.617465128, 0.867537206, 0.857640121, 4], [0.83768421, 0.677031317, 0.781971581, 7]]],
] as const;

test("fish motion: longer visible runs preserve the accepted power curve and paced-input rules", () => {
    for (const [index, expected] of powerCheckpoints) {
        const reel = new ReelingChallenge(`fishing-reel-${index}`), drive = createReelDriver(600);
        let state = reel.snapshot(); const checkpoints: number[][] = [];
        for (let frame = 1; frame <= 240; frame++) {
            drive(state, input => reel.input(input)); state = reel.update(1000 / 60);
            if (frame % 120 === 0) checkpoints.push([state.progress, state.fishForce, state.playerForce, state.taps].map(n => +n.toFixed(9)));
        }
        assert.deepEqual(checkpoints, expected, `fish ${index}: animation is not a difficulty increase`);
    }
});

test("fish motion: a counter-pull pays out a meaningful distance, then reels back instead of stretching a detached line", () => {
    for (let index = 1; index <= 24; index++) {
        const { states, warning, strokes, settled } = firstPull(index);
        const distance = (s: FishingReelState) => Math.abs(s.fish - s.float);
        const peak = strokes.reduce((a, b) => distance(a) > distance(b) ? a : b);
        const payout = distance(peak) - distance(warning);
        assert.ok(payout > 0.06 && payout < 0.16, `fish ${index}: noticeable but bounded outward travel (${payout})`);
        assert.ok((peak.fish - warning.fish) * peak.fishDirection > 0.06, "the fish actually runs farther; not just a moving control point");
        assert.ok(distance(peak) - distance(settled) > 0.075, "paid-out line visibly winds back after the pull");
        for (const s of states) {
            const coordinates = reelLinePath(reelPose(s)).match(/-?\d+(?:\.\d+)?/g)!.map(Number);
            assert.ok(Math.abs(coordinates[4] / 500 - s.fish) < 0.00001);
            assert.ok(Math.abs(coordinates[5] / 100 - s.fishDepth) < 0.00001);
            assert.ok(s.fish >= 0.12 && s.fish <= 0.88 && s.fishDepth <= 0.68);
            assert.equal(s.fishDirection, Math.sign(s.fish - s.float));
        }
    }
});

test("fish motion: the rear body leads a delayed, fanning tail through a small travelling swimming bend", () => {
    for (let index = 1; index <= 24; index++) {
        const { states, strokes } = firstPull(index);
        const peaks = (key: "bodyBend" | "tailAngle") => strokes.filter((s, i) => i > 0 && i < strokes.length - 1
            && s[key] > strokes[i - 1][key] && s[key] >= strokes[i + 1][key]);
        assert.ok(peaks("bodyBend").some(body => peaks("tailAngle").some(tail => {
            const lag = tail.elapsedMs - body.elapsedMs; return lag >= 20 && lag <= 100;
        })), `fish ${index}: motion travels down the body instead of rotating one rigid icon`);
        assert.ok(strokes.filter(s => s.bodyBend * s.tailAngle < -0.5).length >= 5, "the joints can oppose each other in an S-bend");
        const range = (key: "bodyBend" | "tailFan") => Math.max(...strokes.map(s => s[key])) - Math.min(...strokes.map(s => s[key]));
        assert.ok(range("bodyBend") > 6 && range("bodyBend") < 12);
        assert.ok(range("tailFan") > 0.1, "the caudal fin fans as it strokes, rather than wobbling like a flat leaf");
        for (const s of states) {
            assert.ok(Math.abs(s.bodyBend) < 6); assert.ok(s.tailFan >= 0.8 && s.tailFan <= 1);
        }
    }
});
