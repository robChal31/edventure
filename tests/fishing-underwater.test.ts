import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import FishingReelPanel from "../src/components/student/fishing-reel-panel";
import { ReelingChallenge, type FishingReelState } from "../src/game/activities/fishing/reeling-challenge";
import { easeReelPose, reelLinePath, reelPose } from "../src/game/activities/fishing/reeling-presentation";
import { createReelDriver } from "./helpers/fishing-input";
import { getActivity } from "../src/quiz/activities";
import { hasTranslation, translate } from "../src/i18n/translate";

function render(changes: Partial<FishingReelState> = {}, suspended = false) {
    return renderToStaticMarkup(createElement(FishingReelPanel, {
        state: { ...new ReelingChallenge("underwater-view").snapshot(), ...changes }, controller: null, suspended, onPause() {},
    }));
}
function waterStyle(html: string) {
    const match = html.match(/class="fishing-reel-water" style="([^"]+)"/); assert.ok(match);
    return Object.fromEntries(match[1].split(";").filter(Boolean).map(property => {
        const colon = property.indexOf(":"); return [property.slice(0, colon), property.slice(colon + 1)];
    }));
}
function assertLine(html: string, state: FishingReelState) {
    const path = html.match(/class="fishing-reel-line" d="([^"]+)"/); assert.ok(path);
    const coordinates = path[1].match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    const [fx, fy, , , x, y] = coordinates;
    assert.ok(Math.abs(fx - state.float * 500) <= 0.00051);
    assert.ok(Math.abs(fy - state.floatDepth * 100) <= 0.00051);
    assert.ok(Math.abs(x - state.fish * 500) <= 0.00051);
    assert.ok(Math.abs(y - state.fishDepth * 100) <= 0.00051);
    assert.equal(path[1], reelLinePath(reelPose(state)));
}

test("underwater reel: float, fish and wake share actual power-driven coordinates, with no detached tracking band", () => {
    const reel = new ReelingChallenge("float-pull"), drive = createReelDriver(600);
    let state = reel.snapshot();
    for (let frame = 0; frame < 200; frame++) {
        drive(state, input => reel.input(input)); state = reel.update(1000 / 60);
        if (frame % 20 !== 0) continue;
        const html = render(state), style = waterStyle(html);
        assert.equal(parseFloat(style["--float-x"]), state.float * 100);
        assert.equal(parseFloat(style["--float-y"]), state.floatDepth * 100);
        assert.equal(parseFloat(style["--fish-x"]), state.fish * 100);
        assert.equal(parseFloat(style["--fish-y"]), state.fishDepth * 100);
        assert.ok(!html.includes("fishing-reel-zone")); assertLine(html, state);
    }
});

test("underwater reel: both line endpoints attach to the moving fish/float at every depth, pull, release and pause", () => {
    const base = new ReelingChallenge("tether").snapshot();
    for (const float of [0.2, 0.5, 0.8]) for (const fish of [0.18, 0.5, 0.82]) {
        for (const tension of [0.2, 0.9]) for (const paused of [false, true]) {
            const state = { ...base, stage: "reeling" as const, float, fish, floatDepth: 0.19, fishDepth: 0.61, tension, paused };
            assertLine(render(state), state); assertLine(render(state, true), state);
        }
    }
    const slack = reelLinePath({ ...reelPose(base), tension: 0.2 });
    const taut = reelLinePath({ ...reelPose(base), tension: 0.9 });
    assert.notEqual(slack, taut, "line curvature follows smoothly changing tension, not a binary mode switch");
});

test("underwater reel: display-FPS smoothing interpolates ONE connected pose, including fish facing and line tension", () => {
    const base = reelPose(new ReelingChallenge("interpolation").snapshot());
    const target = { ...base, float: 0.25, floatDepth: 0.2, floatAngle: -10, fish: 0.72, fishDepth: 0.7, fishAngle: 9, tension: 0.9 };
    let previous = base;
    for (let frame = 0; frame < 120; frame++) {
        const next = easeReelPose(previous, target, 1000 / 120);
        for (const key of ["float", "floatDepth", "fish", "fishDepth", "tension"] as const) {
            assert.ok(next[key] >= Math.min(previous[key], target[key]) && next[key] <= Math.max(previous[key], target[key]), "no interpolation overshoot");
        }
        assert.ok(Math.abs(next.fish - previous.fish) < 0.02);
        const numbers = reelLinePath(next).match(/-?\d+(?:\.\d+)?/g)!.map(Number);
        assert.ok(Math.abs(numbers[0] / 500 - next.float) < 0.00001);
        assert.ok(Math.abs(numbers[4] / 500 - next.fish) < 0.00001);
        if (Math.abs(next.fish - previous.fish) > 0.000001) assert.equal(next.fishDirection, Math.sign(next.fish - previous.fish));
        previous = next;
    }
    assert.ok(Math.abs(previous.fish - target.fish) < 1e-8);
    assert.deepEqual(easeReelPose(base, target, 0), base, "paused rendering cannot drift");
});

test("underwater reel: native fish mirrors actual swimming, while counter-pulls keep sprites inside the window", () => {
    const directions = new Set<number>();
    for (let index = 1; index <= 24; index++) {
        const reel = new ReelingChallenge(`fishing-reel-${index}`), drive = createReelDriver(600);
        let previous = reel.snapshot();
        for (let frame = 0; frame < 1000 && (previous.stage === "ready" || previous.stage === "reeling"); frame++) {
            drive(previous, input => reel.input(input)); const state = reel.update(1000 / 60), movement = state.fish - previous.fish;
            directions.add(state.fishDirection);
            if (Math.abs(movement) > 0.00002) assert.equal(Math.sign(movement), state.fishDirection);
            assert.ok(state.fish >= 0.12 && state.fish <= 0.88); assert.ok(state.fishDepth < 0.75 && state.fishDepth > state.floatDepth);
            previous = state;
        }
    }
    assert.deepEqual([...directions].sort(), [-1, 1]);
    const css = readFileSync("src/app/globals.css", "utf8");
    assert.match(css, /\.fishing-reel-fish-art\s*\{[^}]*transform: scaleX\(var\(--fish-flip\)\)/);
    assert.match(css, /\.fishing-reel-bobber\s*\{[^}]*left: var\(--float-x\); top: var\(--float-y\)/);
    assert.match(css, /\.fishing-reel-fish\s*\{[^}]*left: var\(--fish-x\); top: var\(--fish-y\)/);
});

test("underwater reel: original wood/seaweed art, same bottom anchor and reduced-motion coverage without independent sprite animations", () => {
    const frame = readFileSync("public/assets/images/ui/fishing-window.png");
    assert.equal(frame.readUInt32BE(16), 30); assert.equal(frame.readUInt32BE(20), 19);
    const seaweed = readFileSync("public/assets/images/farm asset pack/Objects/Exterior/Beach/sea coral.png");
    assert.equal(seaweed.readUInt32BE(16), 176); assert.equal(seaweed.readUInt32BE(20), 144);
    const html = render(); assert.ok(html.includes("fishing-reel-surface")); assert.ok(html.includes("fishing-reel-seabed"));
    assert.equal((html.match(/class="fishing-reel-seaweed(?: is-small)?"/g) ?? []).length, 4);
    assert.ok(!html.includes("fishing-reel-rod")); assert.ok(!html.includes("data-placement"));
    const css = readFileSync("src/app/globals.css", "utf8");
    assert.ok(css.includes('border-image: url("/assets/images/ui/fishing-window.png") 4 stretch'));
    assert.ok(css.includes("no-repeat -64px -32px / 352px 288px"));
    for (const sprite of ["bobber", "fish"]) {
        const rule = css.match(new RegExp(`\\.fishing-reel-${sprite} \\{([^}]+)\\}`))![1];
        assert.ok(!rule.includes("animation:")); assert.ok(!rule.includes("transition:"), "one shared pose, never independent smoothing");
    }
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.fishing-reel-spool, \.fishing-reel-wake \{ animation: none !important/);
    const component = readFileSync("src/components/student/fishing-reel-panel.tsx", "utf8");
    assert.ok(component.includes('window.matchMedia("(prefers-reduced-motion: reduce)")'));
    assert.ok(component.includes("cancelAnimationFrame(frame)"), "unmount/pause cleans the display loop");
});

test("underwater reel: current guide describes continuous random power in ID/EN, with a short optional intro", () => {
    const activity = getActivity("fishing");
    for (const message of [activity.quickInstruction, activity.tagline, ...activity.guide.steps]) {
        assert.ok(hasTranslation(message), message); assert.equal(translate("en", translate("id", message)), message);
    }
    const guide = activity.guide.steps.join(" ");
    assert.ok(guide.includes("Fish pull at random")); assert.ok(!guide.includes("Three power clashes")); assert.ok(!guide.includes("move the float right"));
    assert.ok(activity.quickInstruction.split(/\s+/).length <= 30);
});
