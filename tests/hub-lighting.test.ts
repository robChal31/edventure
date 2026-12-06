import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type Phaser from "phaser";
import { HubLighting } from "../src/game/world/hub-lighting";
import type { WorldMap } from "../src/game/world/world-map";
import type { WorldObject } from "../src/game/world/world-object";
import type { OvercastAtmosphere } from "../src/game/world/overcast-atmosphere";

test("Hub lighting: street lamps stay subtle, no fountain light is added, and scene state is restored", () => {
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
    const pointLights: { args: number[]; intensity: number; visible: boolean; depth?: number; destroyed?: boolean; setDepth: (depth: number) => unknown; setVisible: (visible: boolean) => unknown; destroy: () => void }[] = [];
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
        addPointLight(...args: number[]) {
            const light: (typeof pointLights)[number] = {
                args,
                intensity: args[4],
                visible: true,
                depth: undefined,
                destroyed: false,
                setDepth(depth: number) { this.depth = depth; return this; },
                setVisible(visible: boolean) { this.visible = visible; return this; },
                destroy() { this.destroyed = true; },
            };
            pointLights.push(light);
            return light as unknown as Phaser.GameObjects.PointLight;
        },
        removeLight(light: Phaser.GameObjects.Light) { removedLights.push(light); return this; },
    };
    const gameObjectsLit: string[] = [];
    const lightable = (name: string) => ({
        name,
        setLighting(enabled: boolean) { if (enabled) gameObjectsLit.push(name); },
    }) as unknown as Phaser.GameObjects.GameObject;
    const nestedArt = lightable("tree-child");
    const tree = { list: [nestedArt] } as unknown as Phaser.GameObjects.Container;
    const worldMap = {
        map: {
            layers: tileLayers.map(({ name }) => ({ name })),
            getObjectLayer: (name: string) => objectLayerByName.get(name),
        },
        getLayer: (name: string) => tileRenderers.get(name),
    } as unknown as WorldMap;
    const tintUpdates: [number, number][] = [];
    const atmosphere = { setTint: (color: number, alpha: number) => tintUpdates.push([color, alpha]) } as unknown as OvercastAtmosphere;
    const scene = { lights } as unknown as Phaser.Scene;

    const lighting = new HubLighting(
        scene,
        worldMap,
        [{ gameObject: tree } as WorldObject],
        [lightable("animated-map-sprite") as Phaser.GameObjects.Sprite],
        [lightable("player")],
        atmosphere,
        17 * 60
    );

    assert.equal(lightingEnabled, true);
    assert.equal(litTileLayers.length, tileLayers.length, "all Hub tile layers use the lighting filter");
    assert.ok(gameObjectsLit.includes("tree-child"), "container-held world art is lit recursively");
    assert.ok(gameObjectsLit.includes("animated-map-sprite"));
    assert.ok(gameObjectsLit.includes("player"));
    assert.equal(activeLights.length, 4, "only the four already-authored street lamps get diffuse light sources");
    assert.equal(pointLights.length, 4, "only the four existing lamp bulbs receive soft halos");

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
    assert.ok(activeLights.every(({ args }) => args[3] === 0xffca7c || args[3] === 0xffd797));
    assert.ok(activeLights.every(({ args }) => args[2] <= 240), "lamp reach stays restrained");
    assert.ok(tintUpdates.length > 0, "the existing cool wash is smoothly color-graded");

    lighting.update(12 * 60);
    assert.ok(activeLights.slice(0, 4).every(({ intensity }) => intensity === 0), "street lights are off in bright midday");
    assert.ok(pointLights.slice(0, 4).every(({ intensity, visible }) => intensity === 0 && !visible));
    lighting.update(20 * 60);
    assert.ok(activeLights.every(({ intensity }) => intensity > 0.1 && intensity < 0.18), "street lights remain faint after dark");
    assert.ok(pointLights.every(({ intensity, visible }) => intensity > 0.05 && intensity < 0.07 && visible));

    lighting.destroy();
    assert.equal(lightingEnabled, false, "Hub-only lighting is disabled after leaving the scene");
    assert.equal(ambientColors.at(-1), 0x1a1a1a, "the original ambient light is restored");
    assert.equal(removedLights.length, 4);
    assert.ok(pointLights.every(({ destroyed }) => destroyed), "all visible glows are cleaned up on scene exit");
});
