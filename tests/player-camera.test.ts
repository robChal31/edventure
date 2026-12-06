import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const scene = readFileSync("src/game/scenes/game-scene.ts", "utf8");
const cameraBody = scene.match(/    #initCamera\(\): void \{([\s\S]*?)\n    \}/)![1];
// Exercise the real camera setup without loading Phaser/WebGL in Node.
// Only expose its private fields on the test fixture; the camera logic is unmodified.
const initialize = runInNewContext(`(function () {
    ${cameraBody.replaceAll("this.#worldMap", "this.worldMap").replaceAll("this.#player", "this.player")}
})`) as (this: object) => void;
const maps = {
    village: { width: 960, height: 544 },
    beach: { width: 960, height: 640 },
    farm: { width: 640, height: 320 },
    deep_forest: { width: 640, height: 320 },
};

function harness(width = 1280, height = 800, map = maps.beach,
    scale = Object.assign(new EventEmitter(), { width, height })) {
    const events = new EventEmitter(), calls: string[] = [];
    const target = { x: 456, y: 536,
        get frame(): never { throw new Error("camera must not measure sprite pixels"); },
        get anims(): never { throw new Error("camera must not inspect animation state"); },
    };
    const camera = {
        zoom: 1, roundPixels: false, bounds: null as { x: number; y: number; width: number; height: number } | null,
        follow: null as [unknown, boolean, number, number] | null,
        resetFX() { calls.push("resetFX"); },
        setBounds(x: number, y: number, width: number, height: number) { this.bounds = { x, y, width, height }; calls.push("bounds"); },
        setZoom(zoom: number) { this.zoom = zoom; calls.push("zoom"); },
        startFollow(player: unknown, roundPixels: boolean, lerpX: number, lerpY: number) {
            this.follow = [player, roundPixels, lerpX, lerpY]; calls.push("follow");
        },
        stopFollow() { this.follow = null; calls.push("stopFollow"); },
    };
    const cameras = { main: camera };
    initialize.call({ worldMap: { widthInPixels: map.width, heightInPixels: map.height }, player: target,
        cameras, scale, events });
    return { camera, cameras, scale, events, target, calls };
}

test("smooth clamped camera: every map uses COVER zoom at desktop, portrait, landscape and ultrawide sizes", () => {
    for (const [id, map] of Object.entries(maps)) {
        for (const [width, height] of [[1280, 800], [1440, 900], [1920, 1080], [390, 844], [320, 480], [568, 320], [3440, 1440]]) {
            const h = harness(width, height, map), zoom = h.camera.zoom;
            assert.equal(zoom, Math.max(width / map.width, height / map.height), `${id}: ${width}x${height}`);
            assert.ok(width / zoom <= map.width + 1e-8 && height / zoom <= map.height + 1e-8, "no exterior blank space");
            assert.ok(Math.abs(width / zoom - map.width) < 1e-8 || Math.abs(height / zoom - map.height) < 1e-8,
                "the original view spans the full map on at least one axis, without an extra zoom step");
            assert.deepEqual(h.camera.bounds, { x: 0, y: 0, ...map });
            h.events.emit("shutdown");
        }
    }
});

test("smooth clamped camera: fractional zoom is restored, without an integer floor or a forced minimum of two", () => {
    for (const [width, height, map, expected] of [
        [1280, 800, maps.beach, 4 / 3], [390, 844, maps.beach, 844 / 640],
        [568, 320, maps.beach, 568 / 960], [1280, 800, maps.farm, 2.5],
    ] as const) {
        const h = harness(width, height, map);
        assert.equal(h.camera.zoom, expected); assert.equal(Number.isInteger(h.camera.zoom), false);
        h.events.emit("shutdown");
    }
});

test("smooth clamped camera: native follow uses 0.08 smoothing, pixel rounding and no panel offset", () => {
    const h = harness();
    assert.deepEqual(h.camera.follow, [h.target, true, 0.08, 0.08]);
    assert.equal(h.camera.roundPixels, true);
    assert.deepEqual(h.calls, ["resetFX", "bounds", "zoom", "follow"], "configure bounds and zoom before starting the follow");
    assert.deepEqual({ x: h.target.x, y: h.target.y }, { x: 456, y: 536 }, "camera never moves the spawn");
    h.target.x = 500; h.target.y = 320;
    assert.equal(h.camera.follow![0], h.target, "follow the live player, not copied actor/animation bounds");
    const count = h.calls.length;
    h.events.emit("postupdate"); h.events.emit("question"); h.events.emit("fishing:reel");
    assert.equal(h.calls.length, count, "activity/animation/UI events must not reconfigure the camera");
    h.events.emit("shutdown");
});

test("smooth clamped camera: resize recalculates only COVER zoom while preserving native follow, bounds and player position", () => {
    const h = harness(), follow = h.camera.follow, bounds = h.camera.bounds;
    for (const [width, height] of [[390, 844], [844, 390], [1920, 1080], [1280, 800]]) {
        const count = h.calls.length;
        Object.assign(h.scale, { width, height }); h.scale.emit("resize");
        assert.equal(h.camera.zoom, Math.max(width / 960, height / 640));
        assert.deepEqual(h.calls.slice(count), ["zoom"]);
        assert.equal(h.camera.follow, follow); assert.equal(h.camera.bounds, bounds);
        assert.deepEqual({ x: h.target.x, y: h.target.y }, { x: 456, y: 536 });
    }
    h.events.emit("shutdown");
});

test("smooth clamped camera: zero-sized or invalid resize events preserve the last valid zoom and follow", () => {
    const h = harness(), zoom = h.camera.zoom, follow = h.camera.follow, count = h.calls.length;
    for (const [width, height] of [[0, 800], [1280, 0], [-1, 800], [NaN, 800], [1280, Infinity]]) {
        Object.assign(h.scale, { width, height }); h.scale.emit("resize");
        assert.equal(h.camera.zoom, zoom); assert.equal(h.camera.follow, follow);
        assert.equal(h.calls.length, count);
    }
    Object.assign(h.scale, { width: 390, height: 844 }); h.scale.emit("resize");
    assert.equal(h.camera.zoom, 844 / 640); assert.equal(h.camera.follow, follow);
    h.events.emit("shutdown");
});

test("smooth clamped camera: cleanup stops the captured camera, not a replacement main camera", () => {
    const old = harness(), next = harness(1280, 800, maps.farm, old.scale), following = next.camera.follow;
    old.cameras.main = next.camera;
    old.events.emit("shutdown"); old.events.emit("shutdown");
    assert.equal(old.camera.follow, null); assert.equal(next.camera.follow, following);
    assert.equal(old.scale.listenerCount("resize"), 1, "only the new map's resize callback survives");
    const oldZoom = old.camera.zoom;
    Object.assign(old.scale, { width: 390, height: 844 }); old.scale.emit("resize");
    assert.equal(old.camera.zoom, oldZoom); assert.equal(next.camera.zoom, 844 / 320);
    next.events.emit("shutdown"); assert.equal(old.scale.listenerCount("resize"), 0);
});

test("smooth clamped camera: shutdown/travel removes each map's resize listener without affecting later maps", () => {
    const scale = Object.assign(new EventEmitter(), { width: 1280, height: 800 });
    for (let trip = 0; trip < 3; trip++) for (const map of Object.values(maps)) {
        const h = harness(scale.width, scale.height, map, scale);
        assert.equal(scale.listenerCount("resize"), 1); assert.equal(h.events.listenerCount("shutdown"), 1);
        h.events.emit("shutdown"); h.events.emit("shutdown");
        assert.equal(scale.listenerCount("resize"), 0); assert.equal(h.events.listenerCount("shutdown"), 0);
        assert.equal(h.camera.follow, null); assert.equal(h.calls.filter(call => call === "stopFollow").length, 1);
        const count = h.calls.length;
        Object.assign(scale, { width: scale.height, height: scale.width }); scale.emit("resize");
        assert.equal(h.calls.length, count, "a departed map must not update its old camera");
    }
});

test("smooth clamped camera integration: all maps initialize after the player with no duplicated follow or UI-dependent path", () => {
    assert.match(scene, /this\.#initPlayer\(\);\s*this\.#initVillageNpcs\(\);\s*this\.#initCamera\(\);/);
    assert.ok(!cameraBody.includes("#mapId")); assert.ok(!cameraBody.includes("setViewport"));
    assert.ok(cameraBody.includes("camera.setBounds(0, 0, worldWidth, worldHeight)"));
    assert.ok(cameraBody.includes("camera.startFollow(this.#player, true, 0.08, 0.08)"));
    assert.equal(scene.match(/\bstartFollow\(/g)?.length, 1, "follow is configured only in #initCamera");
    for (const word of ["PlayerCamera", "FishingCamera", "setCameraOcclusions", "setBottomInset"]) assert.ok(!scene.includes(word), word);
    const options = readFileSync("src/game/game-options.ts", "utf8");
    assert.ok(!options.includes("CameraOcclusion")); assert.ok(!options.includes("setCameraOcclusions"));
    for (const path of ["src/components/student/use-game-camera-frame.ts", "src/game/camera/player-camera.ts",
        "src/game/camera/fishing-camera.ts", "src/game/camera/camera-framing.ts", "src/game/camera/actor-bounds.ts"]) assert.equal(existsSync(path), false, path);
    for (const path of ["game-screen.tsx", "game-menu.tsx", "activity-hud.tsx", "equipment-picker.tsx", "inventory-panel.tsx",
        "touch-controls.tsx", "results-screen.tsx", "hub/quest-board.tsx"]) {
        const ui = readFileSync(`src/components/student/${path}`, "utf8");
        assert.ok(!ui.includes("data-camera-obstacle"), path); assert.ok(!ui.includes("useGameCameraFrame"), path);
    }
    assert.ok(readFileSync("src/game/world/world-map.ts", "utf8").includes("this.scene.physics.world.setBounds"));
    const collision = readFileSync("src/game/systems/collision-system.ts", "utf8");
    assert.ok(collision.includes("return [this.player, ...this.additionalActors, ...this.wildlifeActors]"));
    assert.ok(collision.includes("this.#actors().forEach((actor) => actor.setCollideWorldBounds(true))"));
});
