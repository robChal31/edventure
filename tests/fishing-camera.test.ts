import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import React from "react";
import { FishingCamera } from "../src/game/camera/fishing-camera";
import { useGameCameraFrame } from "../src/components/student/use-game-camera-frame";

const beach = { x: 0, y: 0, width: 960, height: 640 };
function harness(width = 1280, height = 800) {
    const calls: string[] = [];
    const scale = Object.assign(new EventEmitter(), { width, height });
    const target = { x: 456, y: 536,
        get frame(): never { throw new Error("fishing camera must not read sprite bounds"); },
        get anims(): never { throw new Error("fishing camera must not read animation state"); },
    };
    const camera = {
        width: 1, height: 1, zoom: 9, bounds: { ...beach }, origin: [0, 0], deadzone: {} as unknown,
        follow: null as unknown, followArgs: [] as unknown[], center: { x: 0, y: 0 },
        resetFX() { calls.push("resetFX"); },
        stopFollow() { this.follow = null; calls.push("stopFollow"); },
        setOrigin(x: number, y: number) { this.origin = [x, y]; },
        setDeadzone() { this.deadzone = null; },
        setBounds(x: number, y: number, w: number, h: number) { this.bounds = { x, y, width: w, height: h }; },
        setViewport(x: number, y: number, w: number, h: number) {
            assert.equal(x, 0); assert.equal(y, 0); this.width = w; this.height = h; calls.push("viewport");
        },
        setZoom(z: number) { this.zoom = z; calls.push("zoom"); },
        centerOn(x: number, y: number) { this.center = { x, y }; calls.push("center"); },
        startFollow(...args: unknown[]) { this.follow = args[0]; this.followArgs = args; calls.push("startFollow"); },
    };
    const scene = { scale, cameras: { main: camera } };
    const view = new FishingCamera(scene as never, target, beach);
    return { camera, scene, scale, target, view, calls };
}

test("fishing camera: native centered follow clamps to the authored map, with no lerp, dead zone or panel offset", () => {
    const h = harness();
    assert.deepEqual(h.camera.bounds, beach);
    assert.deepEqual(h.camera.origin, [0.5, 0.5]); assert.equal(h.camera.deadzone, null);
    assert.deepEqual(h.camera.followArgs, [h.target, true, 1, 1, 0, 0]);
    assert.equal(h.camera.width, 1280); assert.equal(h.camera.height, 800); assert.equal(h.camera.zoom, 2);
    assert.ok(h.calls.indexOf("viewport") < h.calls.indexOf("startFollow"));
    assert.ok(h.calls.indexOf("zoom") < h.calls.indexOf("startFollow"));
    assert.equal("setOcclusions" in h.view, false, "fishing has no UI-dependent framing API");
    assert.deepEqual({ x: h.target.x, y: h.target.y }, { x: 456, y: 536 }, "spawn never moves");
    h.view.destroy();
});

test("fishing camera: a fixed integer zoom fills the map on desktop, portrait, landscape and ultrawide screens", () => {
    for (const [width, height, zoom] of [[1280, 800, 2], [1440, 900, 3], [1920, 1080, 4], [390, 844, 2], [568, 320, 2], [320, 480, 2], [3440, 1440, 5]]) {
        const h = harness(width, height);
        assert.equal(h.camera.zoom, zoom);
        assert.ok(width / zoom <= beach.width && height / zoom <= beach.height, "viewport cannot reveal unauthored space");
        assert.deepEqual(h.camera.followArgs, [h.target, true, 1, 1, 0, 0]);
        h.view.destroy();
    }
});

test("fishing camera: movement and animation do not reconfigure the view; resize is the only zoom update", () => {
    const h = harness(); const count = h.calls.length;
    h.target.x = 500; h.target.y = 320;
    assert.equal(h.camera.follow, h.target, "Phaser follows the live position, not a copied sprite rectangle");
    assert.equal(h.calls.length, count);
    Object.assign(h.scale, { width: 390, height: 844 }); h.scale.emit("resize");
    assert.equal(h.camera.width, 390); assert.equal(h.camera.height, 844); assert.equal(h.camera.zoom, 2);
    assert.deepEqual(h.camera.center, { x: 500, y: 320 });
    Object.assign(h.scale, { width: 1920, height: 1080 }); h.scale.emit("resize");
    assert.equal(h.camera.zoom, 4); assert.equal(h.calls.filter(c => c === "startFollow").length, 1);
    h.view.destroy();
});

test("fishing camera: hidden/invalid viewport sizes do not change a valid frame", () => {
    const h = harness(), count = h.calls.length;
    for (const [width, height] of [[0, 800], [1280, 0], [-1, 800], [NaN, 800], [1280, Infinity]]) {
        Object.assign(h.scale, { width, height }); h.scale.emit("resize");
    }
    assert.equal(h.calls.length, count); assert.equal(h.camera.zoom, 2);
    h.view.destroy();
});

test("fishing camera: shutdown removes resize/follow once, without touching the next map's camera", () => {
    const h = harness(); assert.equal(h.scale.listenerCount("resize"), 1);
    const next = { ...h.camera, follow: "next-map-player" };
    h.scene.cameras.main = next;
    h.view.destroy(); h.view.destroy();
    assert.equal(h.scale.listenerCount("resize"), 0); assert.equal(h.camera.follow, null); assert.equal(next.follow, "next-map-player");
    const count = h.calls.length;
    Object.assign(h.scale, { width: 800, height: 600 }); h.scale.emit("resize");
    assert.equal(h.calls.length, count);
    assert.equal(h.calls.filter(c => c === "stopFollow").length, 2, "one initial reset and one shutdown");
});

test("fishing camera: the UI measurement hook returns before reading the stage or creating observers on the beach", () => {
    const effect = mock.method(React, "useLayoutEffect", (setup: React.EffectCallback) => { assert.equal(setup(), undefined); });
    try {
        const ref = { get current(): never { throw new Error("fishing must not measure HTML boxes"); } };
        const controller = { setCameraOcclusions() { throw new Error("fishing must not publish occlusions"); } };
        useGameCameraFrame(ref, controller as never, "beach");
        assert.equal(effect.mock.callCount(), 1);
    } finally { effect.mock.restore(); }
});

test("fishing camera integration: only the beach changes, and stale panel measurements cannot reach its camera", () => {
    const scene = readFileSync("src/game/scenes/game-scene.ts", "utf8");
    assert.match(scene, /this\.#mapId === "beach"\s*\? new FishingCamera\(this, this\.#player, bounds\)\s*: new PlayerCamera\(this, this\.#player, bounds\)/);
    assert.ok(scene.includes("if (this.#playerCamera instanceof PlayerCamera) this.#playerCamera.setOcclusions(rects)"));
    assert.ok(scene.includes("this.#playerCamera?.destroy()"));
    const camera = readFileSync("src/game/camera/fishing-camera.ts", "utf8");
    for (const forbidden of ["framePlayerCamera", "CameraActorBounds", "setOcclusions", "removeBounds", "setBackgroundColor", "postupdate", "document."]) {
        assert.ok(!camera.includes(forbidden), forbidden);
    }
    assert.ok(!readFileSync("src/components/student/fishing-reel-panel.tsx", "utf8").includes("data-camera-obstacle"));
});
