import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import FishingReelPanel from "../src/components/student/fishing-reel-panel";
import { ReelingChallenge } from "../src/game/activities/fishing/reeling-challenge";

test("reeling layout: the original bottom-centre anchor is fixed in CSS, never selected from actor/HUD positions", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const shell = css.match(/\.fishing-reel-shell\s*\{([^}]+)\}/)![1];
    assert.ok(shell.includes("position: absolute")); assert.ok(shell.includes("left: 50%"));
    assert.ok(shell.includes("bottom: max(12px, env(safe-area-inset-bottom, 0px))"));
    assert.ok(shell.includes("transform: translateX(-50%)")); assert.ok(shell.includes("width: min(540px"));
    assert.ok(!shell.includes("top:")); assert.ok(!css.includes("fishing-reel-layer"));
    assert.ok(!css.includes('[data-layout="rail"]')); assert.ok(!css.includes('[data-layout="compact"]'));
});

test("reeling layout: ready, held, released and paused always render the same fixed footer, without inline placement", () => {
    const reel = new ReelingChallenge("fixed-footer");
    const states = [reel.snapshot()];
    reel.input({ type: "hold", held: true }); states.push(reel.update(100));
    reel.input({ type: "hold", held: false }); states.push(reel.update(100));
    reel.input({ type: "pause", paused: true }); states.push(reel.snapshot());
    for (const state of states) {
        const html = renderToStaticMarkup(createElement(FishingReelPanel, { state, controller: null, suspended: false, onPause() {} }));
        const section = html.match(/<section[^>]*>/)![0];
        assert.ok(section.includes('class="fishing-reel-shell"')); assert.ok(section.includes('role="region"'));
        assert.ok(!section.includes("style=")); assert.ok(!section.includes("data-layout")); assert.ok(!section.includes("data-placement"));
        assert.ok(html.includes("fishing-reel-bobber")); assert.ok(html.includes("fishing-reel-fish")); assert.ok(html.includes("fishing-reel-line"));
        assert.ok(!html.includes("fishing-reel-rod"));
    }
});

test("reeling layout: responsive density keeps one anchor and accessible touch actions without influencing fishing's camera", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    assert.ok(css.includes("@media (max-height: 600px), (max-width: 600px)"));
    assert.ok(css.includes("@media (max-height: 420px)")); assert.ok(css.includes("min-height: 44px"));
    const hook = readFileSync("src/components/student/use-game-camera-frame.ts", "utf8");
    assert.ok(hook.includes("ResizeObserver")); assert.ok(hook.includes("resize?.disconnect()"));
    assert.ok(hook.includes("controller.setCameraOcclusions?.([])"));
    assert.ok(!hook.includes(".style")); assert.ok(!hook.includes("setAttribute"));
    const panel = readFileSync("src/components/student/fishing-reel-panel.tsx", "utf8");
    assert.ok(!panel.includes("data-camera-obstacle")); assert.ok(!panel.includes("useFishingReelPlacement"));
    assert.ok(hook.includes('if (mapId === "beach") return;'), "fishing never observes its boxes");
    assert.ok(readFileSync("src/components/student/game-screen.tsx", "utf8").includes("useGameCameraFrame(stage, controller, mapId)"));
});
