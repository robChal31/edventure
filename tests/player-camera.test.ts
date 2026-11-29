import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { PlayerCamera } from "../src/game/camera/player-camera";
import { CameraActorBounds } from "../src/game/camera/actor-bounds";
import { framePlayerCamera, playerCameraZoom, type CameraRect, type CameraFrame } from "../src/game/camera/camera-framing";

// Adaptive framing is retained for non-fishing maps. These synthetic solver/actor fixtures
// (including legacy rod-sized bounds) are NOT Fishing's active camera policy; see fishing-camera.test.ts.
const map = { x: 0, y: 0, width: 960, height: 640 };
const actorAt = (x: number, y: number) => ({ x: x - 10, y: y - 22, width: 20, height: 30 });
const overlap = (a: CameraRect, b: CameraRect) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
    * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
function project(actor: CameraRect, f: CameraFrame, width: number, height: number): CameraRect {
    return { x: width / 2 + (actor.x - f.x) * f.zoom, y: height / 2 + (actor.y - f.y) * f.zoom, width: actor.width * f.zoom, height: actor.height * f.zoom };
}
function bounded(f: CameraFrame, width: number, height: number, bounds = map) {
    assert.ok(f.x - width / (2 * f.zoom) >= bounds.x - 0.00001, "left never exposes void");
    assert.ok(f.y - height / (2 * f.zoom) >= bounds.y - 0.00001, "top never exposes void");
    assert.ok(f.x + width / (2 * f.zoom) <= bounds.x + bounds.width + 0.00001, "right never exposes void");
    assert.ok(f.y + height / (2 * f.zoom) <= bounds.y + bounds.height + 0.00001, "bottom never exposes void");
}

test("bounded camera: integer exploration zoom also fills small maps on tall/wide displays", () => {
    for (const [w, h, mw, mh, zoom] of [[1280, 800, 960, 640, 2], [1440, 900, 960, 640, 3], [1920, 1080, 960, 640, 4],
        [1280, 800, 640, 320, 3], [390, 844, 640, 320, 3], [844, 390, 640, 320, 2], [3440, 1440, 640, 320, 6]]) {
        assert.equal(playerCameraZoom(w, h, mw, mh), zoom);
        assert.ok(w / zoom <= mw && h / zoom <= mh);
    }
});

test("adaptive solver (non-fishing): without obstacles, base follow clamps independently at each map edge", () => {
    for (const target of [{ x: 480, y: 320 }, { x: 456, y: 536 }, { x: 24, y: 24 }, { x: 936, y: 616 }, { x: 24, y: 320 }]) {
        const f = framePlayerCamera({ width: 1280, height: 800, map, target, actor: actorAt(target.x, target.y), obstacles: [] });
        assert.equal(f.x, Math.max(320, Math.min(640, target.x)));
        assert.equal(f.y, Math.max(200, Math.min(440, target.y)));
        bounded(f, 1280, 800); assert.equal(f.zoom, 2);
    }
});

test("bounded camera: an overlapping box reframes above it with the smallest legal pan, without moving UI or zooming", () => {
    const target = { x: 1000, y: 700 }, actor = actorAt(target.x, target.y), obstacles = [{ x: 370, y: 300, width: 540, height: 488 }];
    const f = framePlayerCamera({ width: 1280, height: 800, map: { ...map, width: 2000, height: 1400 }, target, actor, obstacles });
    assert.equal(f.clear, true); assert.equal(f.zoom, 2); assert.equal(f.x, target.x); assert.equal(f.y, 762);
    assert.equal(overlap(project(actor, f, 1280, 800), obstacles[0]), 0);
});

test("adaptive solver (non-fishing): at a bottom map edge, pans beside a fixed overlay without leaving the map", () => {
    const target = { x: 456, y: 536 }, actor = actorAt(target.x, target.y), obstacles = [{ x: 370, y: 459, width: 540, height: 329 }];
    const f = framePlayerCamera({ width: 1280, height: 800, map, target, actor, obstacles });
    assert.equal(f.clear, true); assert.equal(f.zoom, 2); assert.ok(f.x > target.x); assert.equal(f.y, 440);
    bounded(f, 1280, 800); assert.equal(overlap(project(actor, f, 1280, 800), obstacles[0]), 0);
});

test("adaptive solver (non-fishing): limited zoom can solve a portrait edge when no safe pan exists; it restores when UI closes", () => {
    const target = { x: 456, y: 536 }, actor = actorAt(target.x, target.y), obstacles = [{ x: 12, y: 650, width: 366, height: 182 }];
    const f = framePlayerCamera({ width: 390, height: 844, map, target, actor, obstacles });
    assert.equal(f.clear, true); assert.equal(f.zoom, 3); bounded(f, 390, 844);
    assert.equal(overlap(project(actor, f, 390, 844), obstacles[0]), 0);
    const normal = framePlayerCamera({ width: 390, height: 844, map, target, actor, obstacles: [] });
    assert.equal(normal.zoom, 2); bounded(normal, 390, 844);
});

test("adaptive solver (non-fishing): tall actor bounds at a map edge can clear overlays in narrow portrait and short landscape", () => {
    const target = { x: 520, y: 560 };
    // Keep the legacy tall-sprite geometry as a solver regression, not a fishing visibility requirement.
    const actor = { x: target.x - 9, y: target.y - 14, width: 21, height: 44 };
    for (const [width, height] of [[600, 800], [540, 720], [390, 844], [320, 568], [320, 480], [480, 320], [568, 320]]) {
        const panelHeight = height < 420 ? 130 : 181.75;
        const obstacles = [{ x: Math.max(12, (width - 540) / 2), y: height - 12 - panelHeight, width: Math.min(540, width - 24), height: panelHeight },
            { x: 8, y: 8, width: 166, height: 92 }, { x: width - 52, y: 8, width: 44, height: 44 }];
        const f = framePlayerCamera({ width, height, map, target, actor, obstacles });
        assert.equal(f.clear, true, `${width}x${height}`); bounded(f, width, height);
        assert.ok(f.zoom <= playerCameraZoom(width, height, map.width, map.height) + 2);
        for (const r of obstacles) assert.equal(overlap(project(actor, f, width, height), r), 0);
    }
});

test("adaptive solver (non-fishing): on a 480x320 view, tight legal clearance wins over hiding a tall actor", () => {
    const target = { x: 520, y: 560 }, actor = { x: 511, y: 546, width: 21, height: 44 };
    const obstacles = [{ x: 12, y: 178, width: 456, height: 130 }, { x: 8, y: 8, width: 167.703125, height: 87.75 },
        { x: 120, y: 8, width: 240, height: 35 }, { x: 428, y: 8, width: 44, height: 44 }];
    const f = framePlayerCamera({ width: 480, height: 320, map, target, actor, obstacles });
    assert.equal(f.clear, true); assert.equal(f.zoom, 3); bounded(f, 480, 320);
    for (const r of obstacles) assert.equal(overlap(project(actor, f, 480, 320), r), 0);
});

test("bounded camera: multiple boxes, HUD and menu are considered together, not just a full-width footer inset", () => {
    const target = { x: 1000, y: 700 }, actor = actorAt(target.x, target.y), obstacles = [
        { x: 370, y: 100, width: 540, height: 688 }, { x: 0, y: 0, width: 370, height: 800 }, { x: 1224, y: 12, width: 44, height: 44 },
    ];
    const world = { ...map, width: 2000, height: 1400 };
    const f = framePlayerCamera({ width: 1280, height: 800, map: world, target, actor, obstacles });
    assert.equal(f.clear, true); assert.equal(f.zoom, 2); bounded(f, 1280, 800, world);
    const projected = project(actor, f, 1280, 800);
    assert.ok(projected.x >= 918); for (const r of obstacles) assert.equal(overlap(projected, r), 0);
});

test("bounded camera: impossible/full-screen UI never causes blank space, extreme zoom, viewport split or mutated world/UI", () => {
    const target = { x: 480, y: 320 }, actor = actorAt(target.x, target.y), obstacles = [{ x: 0, y: 0, width: 1280, height: 800 }];
    const before = JSON.stringify({ target, actor, obstacles, map });
    const f = framePlayerCamera({ width: 1280, height: 800, map, target, actor, obstacles });
    assert.equal(f.clear, false); assert.equal(f.zoom, 2); bounded(f, 1280, 800);
    assert.equal(JSON.stringify({ target, actor, obstacles, map }), before);
    assert.deepEqual(framePlayerCamera({ width: 1280, height: 800, map, target, actor, obstacles }), f);
});

test("bounded camera: an impossible near-full-screen card preserves as much visible actor as possible, not decorative padding", () => {
    const target = { x: 1000, y: 700 }, actor = actorAt(target.x, target.y);
    const obstacle = { x: 0, y: 16, width: 480, height: 288 }, world = { ...map, width: 2000, height: 1400 };
    const f = framePlayerCamera({ width: 480, height: 320, map: world, target, actor, obstacles: [obstacle] });
    assert.equal(f.clear, false); assert.equal(f.zoom, 2); bounded(f, 480, 320, world);
    const rect = project(actor, f, 480, 320);
    assert.ok(rect.y >= 0 && rect.y + rect.height <= 320);
    assert.ok(overlap(rect, obstacle) < rect.width * rect.height, "available screen pixels are still used in an impossible layout");
});

test("bounded camera: all map sizes, orientations, legal corners and inset map origins retain a fully authored world view", () => {
    let cases = 0, clear = 0;
    for (const [mw, mh] of [[960, 640], [960, 544], [640, 320]]) for (const [width, height] of [[1280, 800], [1920, 1080], [390, 844], [844, 390], [320, 480], [568, 320], [3440, 1440]]) {
        const world = { x: -32, y: 16, width: mw, height: mh };
        for (const [x, y] of [[24, 28], [mw - 24, 28], [24, mh - 24], [mw - 24, mh - 24], [mw / 2, mh / 2]]) {
            const target = { x: x + world.x, y: y + world.y }, actor = actorAt(target.x, target.y);
            const obstacles = [{ x: Math.max(12, (width - 540) / 2), y: height - 194, width: Math.min(540, width - 24), height: 182 }, { x: 12, y: 12, width: 175, height: 96 }];
            const f = framePlayerCamera({ width, height, map: world, target, actor, obstacles }); bounded(f, width, height, world); cases++;
            if (f.clear) { clear++; const rect = project(actor, f, width, height); for (const r of obstacles) assert.equal(overlap(rect, r), 0); }
        }
    }
    assert.equal(cases, 105); assert.ok(clear > 50);
});

function harness() {
    const scale = Object.assign(new EventEmitter(), { width: 1280, height: 800 });
    const events = new EventEmitter(), calls: string[] = [];
    const main = {
        width: 1280, height: 800, zoom: 1, useBounds: false, roundPixels: false, centre: { x: 0, y: 0 }, bounds: { ...map },
        resetFX() {}, stopFollow() {}, setFollowOffset() {},
        setBounds(x: number, y: number, width: number, height: number) { this.bounds = { x, y, width, height }; this.useBounds = true; },
        setViewport(_x: number, _y: number, w: number, h: number) { this.width = w; this.height = h; },
        setZoom(zoom: number) { this.zoom = zoom; },
        centerOn(x: number, y: number) { this.centre = { x, y }; calls.push("frame"); },
    };
    const target = { x: 456, y: 536, scaleX: 1, scaleY: 1, originX: 0.5, originY: 0.5, flipX: false, flipY: false,
        anims: { currentAnim: null }, frame: { realWidth: 20, realHeight: 30, x: 0, y: 0 } };
    const view = new PlayerCamera({ scale, events, cameras: { main } } as never, target as never, map);
    return { scale, events, main, target, calls, view };
}

test("bounded camera lifecycle: normalized UI, post-physics follow, resize, zero sizes, stable frames and complete listener cleanup", () => {
    const h = harness(); assert.equal(h.main.useBounds, true); assert.equal(h.main.roundPixels, true); assert.deepEqual(h.main.bounds, map);
    const count = h.calls.length; h.events.emit("postupdate"); assert.equal(h.calls.length, count, "stationary frames do no camera work");
    h.view.setOcclusions([{ x: 370 / 1280, y: 459 / 800, width: 540 / 1280, height: 329 / 800 }]);
    assert.ok(h.main.centre.x > h.target.x); assert.equal(h.main.height, 800);
    const stable = h.calls.length; h.events.emit("postupdate"); assert.equal(h.calls.length, stable);
    h.view.setOcclusions([]); assert.equal(h.main.centre.x, 456);
    h.target.x = 510; h.events.emit("postupdate"); assert.equal(h.main.centre.x, 510);
    Object.assign(h.scale, { width: 390, height: 844 }); h.scale.emit("resize"); bounded({ ...h.main.centre, zoom: h.main.zoom, clear: true }, 390, 844);
    Object.assign(h.scale, { width: 0, height: 0 }); const before = h.calls.length; h.scale.emit("resize"); assert.equal(h.calls.length, before);
    assert.equal(h.scale.listenerCount("resize"), 1); assert.equal(h.events.listenerCount("postupdate"), 1);
    h.view.destroy(); h.view.destroy(); assert.equal(h.scale.listenerCount("resize"), 0); assert.equal(h.events.listenerCount("postupdate"), 0);
    Object.assign(h.scale, { width: 800, height: 600 }); h.scale.emit("resize"); h.events.emit("postupdate"); h.view.setOcclusions([]); assert.equal(h.calls.length, before);
});

test("camera actor bounds: native alpha union includes the rod, remains stable across frames, respects flipping and caches source reads", () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "document"); let reads = 0, selected = 0;
    const bitmaps = [[0, 0, 0, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0], [0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0]];
    Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: () => ({ width: 4, height: 4, getContext: () => ({
        drawImage(_image: unknown, x: number) { selected = x; }, getImageData() { reads++; const data = new Uint8ClampedArray(64); bitmaps[selected].forEach((v, i) => { data[i * 4 + 3] = v; }); return { data }; },
    }) }) } });
    try {
        const makeFrame = (cutX: number) => ({ realWidth: 4, realHeight: 4, cutWidth: 4, cutHeight: 4, cutX, cutY: 0, x: 0, y: 0, source: { image: {} } });
        const a = makeFrame(0), b = makeFrame(1), animation = { frames: [{ frame: a }, { frame: b }] };
        const sprite = { x: 100, y: 200, originX: 0.5, originY: 0.5, scaleX: 2, scaleY: 2, flipX: false, flipY: false, frame: a, anims: { currentAnim: animation } };
        const bounds = new CameraActorBounds(); const first = bounds.get(sprite as never);
        assert.deepEqual(first, { x: 96, y: 198, width: 8, height: 4 }); assert.equal(reads, 2);
        sprite.frame = b; assert.deepEqual(bounds.get(sprite as never), first); assert.equal(reads, 2);
        sprite.flipY = true; assert.deepEqual(bounds.get(sprite as never), { x: 96, y: 198, width: 8, height: 4 }); assert.equal(reads, 2);
    } finally { if (previous) Object.defineProperty(globalThis, "document", previous); else Reflect.deleteProperty(globalThis, "document"); }
});

test("camera actor bounds: hooked/roll share a cached union so holding or releasing cannot flip the framing", () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "document"); let reads = 0, selected = 0;
    Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: () => ({ width: 4, height: 4, getContext: () => ({
        drawImage(_image: unknown, x: number) { selected = x; }, getImageData() {
            reads++; const data = new Uint8ClampedArray(64);
            for (const i of selected ? [0, 15] : [5, 10]) data[i * 4 + 3] = 255;
            return { data };
        },
    }) }) } });
    try {
        const makeFrame = (cutX: number) => ({ realWidth: 4, realHeight: 4, cutWidth: 4, cutHeight: 4, cutX, cutY: 0, x: 0, y: 0, source: { image: {} } });
        const a = makeFrame(0), b = makeFrame(1);
        const hooked = { key: "fishing_hooked_down", frames: [{ frame: a }] }, roll = { key: "fishing_roll_down", frames: [{ frame: b }] };
        const animations = { fishing_hooked_down: hooked, fishing_roll_down: roll };
        const sprite = { x: 520, y: 560, originX: 0.5, originY: 0.5, scaleX: 1, scaleY: 1, flipX: false, flipY: false, frame: a,
            anims: { currentAnim: hooked, animationManager: { get: (key: keyof typeof animations) => animations[key] } } };
        const bounds = new CameraActorBounds(), first = bounds.get(sprite as never);
        assert.deepEqual(first, { x: 518, y: 558, width: 4, height: 4 }); assert.equal(reads, 2);
        sprite.anims.currentAnim = roll; sprite.frame = b;
        assert.deepEqual(bounds.get(sprite as never), first); assert.equal(reads, 2, "the companion is cached with the family");
        sprite.anims.currentAnim = hooked; sprite.frame = a;
        assert.deepEqual(bounds.get(sprite as never), first); assert.equal(reads, 2);
    } finally { if (previous) Object.defineProperty(globalThis, "document", previous); else Reflect.deleteProperty(globalThis, "document"); }
});

test("non-fishing camera integration: authored maps/physics and existing UI-aware framing remain unchanged", () => {
    const scene = readFileSync("src/game/scenes/game-scene.ts", "utf8"), camera = readFileSync("src/game/camera/player-camera.ts", "utf8");
    assert.ok(scene.includes("new PlayerCamera(this, this.#player, bounds)")); assert.ok(scene.includes("width: this.#worldMap.widthInPixels"));
    assert.ok(scene.includes("setCameraOcclusions:")); assert.ok(!scene.includes("setBottomInset")); assert.ok(scene.includes("this.#playerCamera?.destroy()"));
    assert.ok(camera.includes("camera.setBounds(map.x, map.y, map.width, map.height)")); assert.ok(camera.includes("camera.setViewport(0, 0, width, height)"));
    assert.ok(!camera.includes("removeBounds")); assert.ok(!camera.includes("setBackgroundColor"));
    const hook = readFileSync("src/components/student/use-game-camera-frame.ts", "utf8");
    for (const text of ['dialog[open]', '[role="dialog"]', '[data-camera-obstacle]', 'ResizeObserver', 'MutationObserver', 'cancelAnimationFrame', 'changes.disconnect()', 'controller.setCameraOcclusions?.([])']) assert.ok(hook.includes(text), text);
    assert.ok(!hook.includes(".style")); assert.ok(!hook.includes("setAttribute"));
    assert.ok(readFileSync("src/components/student/hub/quest-board.tsx", "utf8").includes("data-camera-obstacle"));
    assert.ok(readFileSync("src/game/world/world-map.ts", "utf8").includes("this.scene.physics.world.setBounds"));
    assert.ok(readFileSync("src/game/systems/collision-system.ts", "utf8").includes("this.player.setCollideWorldBounds(true)"));
});
