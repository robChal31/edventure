import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type Phaser from "phaser";
import { WorldLighting } from "../src/game/world/world-lighting";
import type { WorldMap } from "../src/game/world/world-map";
import type { WorldObject } from "../src/game/world/world-object";
import type { OvercastAtmosphere } from "../src/game/world/overcast-atmosphere";

test("World lighting uses authored street-lamp frames, with no fountain light or glow circles", () => {
    const rawMap = JSON.parse(readFileSync("public/assets/images/levels/world/hub.json", "utf8")) as {
        layers: { name: string; type: string; visible?: boolean; objects?: { x?: number; y?: number; width?: number; height?: number; visible?: boolean }[] }[];
    };
    const objectLayers = rawMap.layers.filter((layer) => layer.type === "objectgroup");
    const objectLayerByName = new Map(objectLayers.map((layer) => [layer.name, layer]));
    const tileLayers = rawMap.layers.filter((layer) => layer.type === "tilelayer");
    const litTileLayers: string[] = [];
    const tileRenderers = new Map(tileLayers.map(({ name }) => [name, {
        setLighting(enabled: boolean) { if (enabled) litTileLayers.push(name); return this; },
    }]));

    const ambientColors: number[] = [];
    const activeLights: { args: number[]; intensity: number; setIntensity: (intensity: number) => unknown }[] = [];
    let pointLightAdds = 0;
    const removedLights: unknown[] = [];
    let lightingEnabled = false;
    let ambientColor = { r: 0.1, g: 0.1, b: 0.1 };
    const lights = {
        get active() { return lightingEnabled; },
        get ambientColor() { return ambientColor; },
        enable() { lightingEnabled = true; return this; },
        disable() { lightingEnabled = false; return this; },
        setAmbientColor(color: number) {
            ambientColors.push(color);
            ambientColor = { r: ((color >> 16) & 0xff) / 255, g: ((color >> 8) & 0xff) / 255, b: (color & 0xff) / 255 };
            return this;
        },
        addLight(...args: number[]) {
            const light = {
                args,
                intensity: args[4],
                setIntensity(intensity: number) { this.intensity = intensity; return this; },
            };
            activeLights.push(light);
            return light as unknown as Phaser.GameObjects.Light;
        },
        addPointLight() {
            pointLightAdds += 1;
            throw new Error("Hub lamps must not draw PointLight glow circles");
        },
        removeLight(light: Phaser.GameObjects.Light) { removedLights.push(light); return this; },
    };
    const gameObjectsLit: string[] = [];
    const lightable = (name: string) => ({
        name,
        setLighting(enabled: boolean) { if (enabled) gameObjectsLit.push(name); },
    }) as unknown as Phaser.GameObjects.GameObject;
    const makeLamp = (name: string) => ({
        name,
        frame: { name: 0 as string | number },
        lighting: true,
        setLighting(enabled: boolean) { this.lighting = enabled; if (enabled) gameObjectsLit.push(name); return this; },
        setFrame(frame: string | number) { this.frame.name = frame; return this; },
    });
    const lampArtwork = [
        makeLamp("street_lamp"),
        makeLamp("street_lamp"),
        makeLamp("street_lamp_2"),
        makeLamp("street_lamp_2"),
    ];
    const nestedArt = lightable("tree-child");
    const tree = { list: [nestedArt] } as unknown as Phaser.GameObjects.Container;
    const worldMap = {
        map: {
            layers: tileLayers.map(({ name }) => ({ name })),
            getObjectLayer: (name: string) => objectLayerByName.get(name),
        },
        getLayer: (name: string) => tileRenderers.get(name),
    } as unknown as WorldMap;
    const tintUpdates: [number, number, number][] = [];
    const lampCutoutUpdates: { x: number; y: number; radius: number; feather: number }[][] = [];
    const atmosphere = {
        setLampCutouts(cutouts: readonly { x: number; y: number; radius: number; feather: number }[]) {
            lampCutoutUpdates.push(cutouts.map((cutout) => ({ ...cutout })));
        },
        setTint: (color: number, alpha: number, lampPower: number) => tintUpdates.push([color, alpha, lampPower]),
    } as unknown as OvercastAtmosphere;
    const scene = { lights } as unknown as Phaser.Scene;

    const lighting = new WorldLighting(
        scene,
        worldMap,
        [
            { gameObject: tree } as WorldObject,
            ...lampArtwork.map((gameObject) => ({ gameObject: gameObject as unknown as Phaser.GameObjects.GameObject })),
        ],
        [lightable("animated-map-sprite") as Phaser.GameObjects.Sprite],
        [lightable("player")],
        atmosphere,
        17 * 60
    );

    assert.equal(lightingEnabled, true);
    assert.equal(litTileLayers.length, tileLayers.length, "all authored tile layers use the shared lighting filter");
    assert.ok(gameObjectsLit.includes("tree-child"), "container-held world art is lit recursively");
    assert.ok(gameObjectsLit.includes("animated-map-sprite"));
    assert.ok(gameObjectsLit.includes("player"));
    assert.ok(lampArtwork.every(({ lighting: enabled, frame }) => !enabled && String(frame.name) === "1"), "lamp art stays unfiltered and selects its existing lit frame at dusk");
    assert.equal(activeLights.length, 4, "only the four already-authored street lamps get diffuse light sources");
    assert.equal(pointLightAdds, 0, "no visible glow circles are added over the tiles");
    assert.equal(lampCutoutUpdates[0].length, 4, "each existing lamp gets a transparent darkness cutout");
    assert.ok(lampCutoutUpdates[0].every(({ radius, feather }) => radius > 50 && radius < 61 && feather > 20 && feather < 24), "lamp darkness cutouts expand with the 150% light radius");

    const actualLampPositions = activeLights.slice(0, 4).map(({ args: [x, y] }) => [x, y]);
    const expectedLampPositions = [
        [724.4, 630.2],
        [469.272727272727, 695.818181818182],
        [399.454545454545, 488.545454545455],
        [984.545454545455, 318.127272727273],
    ];
    actualLampPositions.forEach(([x, y], index) => {
        assert.ok(Math.abs(x - expectedLampPositions[index][0]) < 1e-9);
        assert.ok(Math.abs(y - expectedLampPositions[index][1]) < 1e-9);
    });
    lampCutoutUpdates[0].forEach(({ x, y }, index) => {
        assert.ok(Math.abs(x - expectedLampPositions[index][0]) < 1e-9);
        assert.ok(Math.abs(y - expectedLampPositions[index][1]) < 1e-9);
    });
    assert.ok(activeLights.every(({ args }) => args[3] === 0xfff0d7), "the local fill stays a soft neutral-warm light");
    assert.deepEqual(activeLights.map(({ args }) => args[2]), [84, 84, 72, 72], "both lamp light radii are 150% of their original size");
    assert.ok(tintUpdates.length > 0, "the existing cool wash is smoothly color-graded");

    lighting.update(12 * 60);
    assert.ok(activeLights.every(({ intensity }) => intensity === 0), "street lights are off in bright midday");
    assert.equal(tintUpdates.at(-1)?.[2], 0, "the darkness cutouts close in daylight");
    assert.ok(lampArtwork.every(({ frame }) => String(frame.name) === "0"), "lamp artwork returns to its unlit frame during the day");
    lighting.update(20 * 60);
    assert.ok(activeLights.every(({ intensity }) => intensity > 0.38 && intensity < 0.46), "local light keeps the lamp area readable after dark");
    assert.ok((tintUpdates.at(-1)?.[2] ?? 0) > 0.9, "the darkness cutouts open with the lamps after dark");
    assert.ok(lampArtwork.every(({ frame }) => String(frame.name) === "1"), "the tileset's lit lamp frame is used after dark");

    lighting.destroy();
    assert.equal(lightingEnabled, false, "world lighting is disabled after scene cleanup");
    assert.equal(ambientColors.at(-1), 0x1a1a1a, "the original ambient light is restored");
    assert.equal(removedLights.length, 4);
    assert.ok(lampArtwork.every(({ frame, lighting: enabled }) => String(frame.name) === "0" && enabled), "lamp frame and prior lighting state are restored on cleanup");
});

test("maps without authored lamps still receive day lighting but no lamp-specific effects", () => {
    let lightingEnabled = false;
    const ambientColors: number[] = [];
    const addedLights: unknown[] = [];
    const lights = {
        get active() { return lightingEnabled; },
        ambientColor: { r: 0x1a / 255, g: 0x1a / 255, b: 0x1a / 255 },
        enable() { lightingEnabled = true; return this; },
        disable() { lightingEnabled = false; return this; },
        setAmbientColor(color: number) { ambientColors.push(color); return this; },
        addLight(...args: number[]) { addedLights.push(args); throw new Error("No authored lamp should create a light"); },
        removeLight() { return this; },
    };
    const cutouts: unknown[][] = [];
    const lampPowers: number[] = [];
    const atmosphere = {
        setLampCutouts(value: readonly unknown[]) { cutouts.push([...value]); },
        setTint(_color: number, _alpha: number, lampPower: number) { lampPowers.push(lampPower); },
    };
    const worldMap = {
        map: { layers: [], getObjectLayer: () => undefined },
        getLayer: () => undefined,
    } as unknown as WorldMap;
    const lighting = new WorldLighting(
        { lights } as unknown as Phaser.Scene,
        worldMap,
        [],
        [],
        [],
        atmosphere as unknown as OvercastAtmosphere,
        22 * 60
    );

    assert.equal(lightingEnabled, true);
    assert.equal(ambientColors.at(-1), 0x8999bb, "the non-Hub map receives the nighttime ambient profile");
    assert.equal(addedLights.length, 0, "no lamp lights are added when authored lamp layers are absent");
    assert.deepEqual(cutouts, [[]], "the atmospheric shader receives no lamp cutouts");
    assert.equal(lampPowers.at(-1), 0, "lamp-only cloud-shadow cutouts stay disabled at night without lamps");
    lighting.destroy();
    assert.equal(lightingEnabled, false);
});
