import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { PlayerCamera, playerCameraZoom } from "../src/game/camera/player-camera";

function harness(width = 1280, height = 800) {
    const target = { x: 456, y: 536 };
    const scale = Object.assign(new EventEmitter(), { width, height });
    const calls: string[] = [];
    const main = {
        width, height, zoom: 1, useBounds: true, background: "", offset: { x: 0, y: 0 }, centre: { x: 0, y: 0 },
        follow: null as null | { target: typeof target; roundPixels: boolean; lerpX: number; lerpY: number },
        resetFX() { calls.push("resetFX"); },
        removeBounds() { this.useBounds = false; calls.push("removeBounds"); },
        setBackgroundColor(value: string) { this.background = value; },
        startFollow(value: typeof target, roundPixels: boolean, lerpX: number, lerpY: number) {
            this.follow = { target: value, roundPixels, lerpX, lerpY }; calls.push("follow");
        },
        setViewport(_x: number, _y: number, w: number, h: number) { this.width = w; this.height = h; calls.push("frame"); },
        setZoom(zoom: number) { this.zoom = zoom; },
        setFollowOffset(x: number, y: number) { this.offset = { x, y }; },
        centerOn(x: number, y: number) { this.centre = { x, y }; },
        step() { this.centre = { x: target.x - this.offset.x, y: target.y - this.offset.y }; },
        screen() { return { x: this.width / 2 + (target.x - this.centre.x) * this.zoom,
            y: this.height / 2 + (target.y - this.centre.y) * this.zoom }; },
    };
    const scene = { scale, cameras: { main } };
    const view = new PlayerCamera(scene as never, target);
    return { main, scale, target, calls, view };
}

test("player camera: native integer zoom is based on the display, never the size of a map", () => {
    for (const [width, height, zoom] of [[1280, 800, 2], [1440, 900, 3], [1920, 1080, 4], [390, 844, 2], [844, 390, 2], [320, 416, 2]]) {
        assert.equal(playerCameraZoom(width, height), zoom);
    }
});

test("player camera: exact follow has no trailing/dead-zone drift, even at the old map edges and pier spawn", () => {
    const h = harness();
    assert.deepEqual(h.main.follow, { target: h.target, roundPixels: true, lerpX: 1, lerpY: 1 });
    assert.equal(h.main.useBounds, false); assert.equal(h.main.background, "#101b24");
    assert.deepEqual(h.main.screen(), { x: 640, y: 400 });
    const original = { ...h.target };
    for (const [x, y] of [[8, 8], [952, 592], [456, 536], [376, 360], [500.5, 400.75]]) {
        Object.assign(h.target, { x, y }); h.main.step();
        assert.deepEqual(h.main.screen(), { x: 640, y: 400 });
    }
    Object.assign(h.target, original); assert.deepEqual(original, { x: 456, y: 536 });
    h.view.destroy();
});

test("player camera: a fixed footer frames the player at the centre of the remaining map area, then restores full-screen centre", () => {
    const h = harness(); h.view.setBottomInset(340);
    assert.deepEqual(h.main.screen(), { x: 640, y: 230 }); assert.equal(h.main.offset.y, -85);
    const calls = h.calls.length; h.view.setBottomInset(340); assert.equal(h.calls.length, calls, "held frames do not reframe/restart the camera");
    for (const [x, y] of [[12, 12], [456, 536], [944, 580]]) {
        Object.assign(h.target, { x, y }); h.main.step(); assert.deepEqual(h.main.screen(), { x: 640, y: 230 });
    }
    h.view.setBottomInset(0); assert.deepEqual(h.main.screen(), { x: 640, y: 400 }); h.view.destroy();
});

test("player camera: orientation/size changes retain follow and footer framing without changing map/player state", () => {
    const h = harness(); h.view.setBottomInset(142); const original = { ...h.target };
    for (const [width, height] of [[390, 844], [844, 390], [320, 416], [1920, 1080]]) {
        Object.assign(h.scale, { width, height }); h.scale.emit("resize");
        assert.deepEqual(h.main.screen(), { x: width / 2, y: (height - 142) / 2 });
        assert.equal(h.main.zoom, playerCameraZoom(width, height)); assert.equal(h.main.useBounds, false);
        assert.deepEqual(h.target, original);
    }
    assert.equal(h.calls.filter(call => call === "follow").length, 1); h.view.destroy();
});

test("player camera: invalid/oversized footer and zero-size resize are safe; shutdown removes all old listeners", () => {
    const h = harness(568, 320);
    for (const value of [NaN, Infinity, -200]) { h.view.setBottomInset(value); assert.deepEqual(h.main.screen(), { x: 284, y: 160 }); }
    h.view.setBottomInset(5000); assert.deepEqual(h.main.screen(), { x: 284, y: 48 });
    Object.assign(h.scale, { width: 0, height: 0 }); const before = h.calls.length; h.scale.emit("resize"); assert.equal(h.calls.length, before);
    assert.equal(h.scale.listenerCount("resize"), 1); h.view.destroy(); h.view.destroy(); assert.equal(h.scale.listenerCount("resize"), 0);
    Object.assign(h.scale, { width: 800, height: 600 }); h.scale.emit("resize"); h.view.setBottomInset(0); assert.equal(h.calls.length, before);
});

test("player camera integration: every map uses the same centred view; physical bounds/collision and phase cleanup remain independent", () => {
    const scene = readFileSync("src/game/scenes/game-scene.ts", "utf8");
    assert.ok(scene.includes("this.#playerCamera = new PlayerCamera(this, this.#player)"));
    assert.ok(scene.indexOf("this.#initPlayer();") < scene.indexOf("this.#initCamera();"));
    assert.ok(scene.includes('if (event.phase !== "reel-challenge") this.#playerCamera?.setBottomInset(0)'));
    assert.ok(scene.includes("this.#playerCamera?.destroy()")); assert.ok(!scene.includes("getReelingView"));
    assert.ok(readFileSync("src/game/world/world-map.ts", "utf8").includes("this.scene.physics.world.setBounds"));
    assert.ok(readFileSync("src/game/systems/collision-system.ts", "utf8").includes("this.player.setCollideWorldBounds(true)"));
});
