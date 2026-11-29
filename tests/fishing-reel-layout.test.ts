import { test } from "node:test";
import assert from "node:assert/strict";
import { padReelRect, placeReelingPanel, reelOverlap, type ReelRect } from "../src/game/activities/fishing/reeling-layout";

const inside = (rect: ReelRect, width: number, height: number) => {
    assert.ok(rect.x >= 0 && rect.y >= 0);
    assert.ok(rect.x + rect.width <= width && rect.y + rect.height <= height);
};

test("reeling layout: a low character moves the box above, a high character leaves it below; HUD/menu stay clear", () => {
    const area = { width: 1000, height: 700 }, panel = { width: 500, height: 320 };
    const obstacles = [{ x: 0, y: 0, width: 230, height: 96 }, { x: 948, y: 0, width: 52, height: 52 }];
    for (const y of [100, 540]) {
        const actor = padReelRect({ x: 470, y, width: 64, height: 64 }, 12);
        const result = placeReelingPanel(area, panel, actor, obstacles);
        assert.equal(result.overlap, 0); assert.equal(reelOverlap(result, actor), 0);
        assert.ok(obstacles.every(obstacle => reelOverlap(result, obstacle) === 0)); inside(result, area.width, area.height);
        if (y === 540) assert.ok(result.y + result.height <= actor.y);
        else assert.ok(result.y >= actor.y + actor.height);
    }
});

test("reeling layout: compact portrait and a short-landscape side rail preserve the character and both corner controls", () => {
    const area = { width: 544, height: 296 }, actor = { x: 250, y: 130, width: 46, height: 46 };
    const obstacles = [{ x: 0, y: 0, width: 220, height: 96 }, { x: 492, y: 0, width: 52, height: 52 }];
    assert.ok(placeReelingPanel(area, { width: 500, height: 190 }, actor, obstacles).overlap > 0);
    const rail = placeReelingPanel(area, { width: 220, height: 224 }, actor, obstacles);
    assert.equal(rail.overlap, 0); assert.ok(rail.x >= actor.x + actor.width); inside(rail, area.width, area.height);
    const portrait = placeReelingPanel({ width: 296, height: 456 }, { width: 296, height: 180 },
        { x: 130, y: 210, width: 45, height: 45 }, [{ x: 0, y: 0, width: 220, height: 96 }]);
    assert.equal(portrait.overlap, 0); assert.ok(portrait.y >= 255); inside(portrait, 296, 456);
});

test("reeling layout: the minimal short-portrait bar fits below the actor without sacrificing the progress HUD", () => {
    const obstacles = [{ x: -12, y: -12, width: 200, height: 110 }, { x: 248, y: -12, width: 60, height: 60 }];
    for (const [height, y, size] of [[392, 191.2, 61.6], [456, 224, 68]]) {
        const area = { width: 296, height }, actor = { x: 114, y, width: size, height: size };
        assert.ok(placeReelingPanel(area, { width: 296, height: 181.75 }, actor, obstacles).overlap > 0);
        const minimal = placeReelingPanel(area, { width: 296, height: 130 }, actor, obstacles);
        assert.equal(minimal.overlap, 0); assert.ok(minimal.y >= actor.y + actor.height); inside(minimal, area.width, area.height);
    }
});

test("reeling layout: stable, deterministic, display-only and bounded even in a tiny viewport or a non-Phaser preview", () => {
    const area = { width: 976, height: 676 }, panel = { width: 500, height: 320 };
    const actor = { x: 540, y: 420, width: 64, height: 64 }, hud = [{ x: 0, y: 0, width: 230, height: 96 }];
    const before = JSON.stringify({ area, panel, actor, hud });
    const first = placeReelingPanel(area, panel, actor, hud);
    for (let i = 0; i < 100; i++) assert.deepEqual(placeReelingPanel(area, panel, actor, hud), first);
    assert.equal(JSON.stringify({ area, panel, actor, hud }), before);
    const preview = placeReelingPanel(area, panel, null, hud); assert.equal(preview.overlap, 0); inside(preview, area.width, area.height);
    const tiny = placeReelingPanel({ width: 100, height: 80 }, panel, actor, hud); inside(tiny, 100, 80);
    assert.equal(reelOverlap({ x: 0, y: 0, width: 20, height: 20 }, { x: 20, y: 0, width: 20, height: 20 }), 0);
});
