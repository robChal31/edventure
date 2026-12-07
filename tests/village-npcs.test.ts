import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type Phaser from "phaser";
import { ASSET_KEYS, VILLAGE_NPC_ANIMATION_KEYS as ANIM } from "../src/game/common/assets";
import { createJoshVillageNpcConfig, createVillageNpcConfigs } from "../src/game/game-objects/npc/village-npc-config";
import type { WanderingNpcConfig } from "../src/game/game-objects/npc/wandering-npc";
import { VILLAGE_MAP } from "../src/game/world/maps/village-map";

type ManifestFile = {
    type: string;
    key: string;
    textureURL?: string;
    atlasURL?: string;
};

type AsepriteTag = { name: string; from: number; to: number };

function assertIdleDominatesMovement(npc: WanderingNpcConfig, minimumPauseMs: number): void {
    const pauses = npc.waypointPauseMs ?? [];
    assert.equal(pauses.length, npc.route.length, `${npc.name} idles at every route waypoint`);
    const speed = npc.speed ?? 28;
    for (let index = 0; index < npc.route.length; index += 1) {
        const from = npc.route[index];
        const to = npc.route[(index + 1) % npc.route.length];
        const travelMs = Math.hypot(to.x - from.x, to.y - from.y) / speed * 1_000;
        assert.ok(pauses[index] >= minimumPauseMs, `${npc.name} has a long idle at waypoint ${index}`);
        assert.ok(pauses[index] >= travelMs * 2, `${npc.name} rests longer than twice the next walk`);
    }
}

function manifestFiles(): Array<ManifestFile & { path: string }> {
    const groups = JSON.parse(readFileSync("public/assets/data/assets.json", "utf8")) as Array<{ path: string; files: ManifestFile[] }>;
    return groups.flatMap((group) => group.files.map((file) => ({ ...file, path: group.path })));
}

function readAsepriteTags(path: string): { frameCount: number; tags: AsepriteTag[]; celCount: number } {
    const bytes = readFileSync(path);
    assert.equal(bytes.readUInt16LE(4), 0xa5e0, `${path} Aseprite magic`);
    const frameCount = bytes.readUInt16LE(6);
    assert.equal(bytes.readUInt16LE(8), 32, `${path} width`);
    assert.equal(bytes.readUInt16LE(10), 32, `${path} height`);
    assert.equal(bytes.readUInt16LE(12), 32, `${path} RGBA depth`);

    const tags: AsepriteTag[] = [];
    let celCount = 0;
    let cursor = 128;
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
        const frameSize = bytes.readUInt32LE(cursor);
        assert.equal(bytes.readUInt16LE(cursor + 4), 0xf1fa, `${path} frame ${frameIndex} magic`);
        const chunks = bytes.readUInt32LE(cursor + 12);
        let chunkCursor = cursor + 16;
        for (let chunkIndex = 0; chunkIndex < chunks; chunkIndex += 1) {
            const chunkSize = bytes.readUInt32LE(chunkCursor);
            const chunkType = bytes.readUInt16LE(chunkCursor + 4);
            const payload = chunkCursor + 6;
            if (chunkType === 0x2018) {
                const tagCount = bytes.readUInt16LE(payload);
                let tagCursor = payload + 10;
                for (let tagIndex = 0; tagIndex < tagCount; tagIndex += 1) {
                    const from = bytes.readUInt16LE(tagCursor);
                    const to = bytes.readUInt16LE(tagCursor + 2);
                    const length = bytes.readUInt16LE(tagCursor + 17);
                    const name = bytes.toString("utf8", tagCursor + 19, tagCursor + 19 + length);
                    tags.push({ name, from, to });
                    tagCursor += 19 + length;
                }
            }
            if (chunkType === 0x2005) {
                celCount += 1;
                assert.equal(bytes.readUInt16LE(payload + 7), 2, `${path} uses compressed RGBA cels`);
                assert.equal(bytes.readUInt16LE(payload + 16), 32, `${path} cel width`);
                assert.equal(bytes.readUInt16LE(payload + 18), 32, `${path} cel height`);
            }
            chunkCursor += chunkSize;
        }
        assert.equal(chunkCursor, cursor + frameSize, `${path} frame chunk bounds`);
        cursor += frameSize;
    }
    assert.equal(cursor, bytes.length, `${path} file bounds`);
    return { frameCount, tags, celCount };
}

test("village: player spawns centered immediately outside the school in the authored Hub map", () => {
    const map = JSON.parse(readFileSync("public/assets/images/levels/world/hub.json", "utf8"));
    const school = map.layers.find((layer: { name: string }) => layer.name === "school").objects[0];
    assert.ok(Math.abs(VILLAGE_MAP.spawn!.x - (school.x + school.width / 2)) < 0.1);
    assert.ok(Math.abs(VILLAGE_MAP.spawn!.y - school.y) < 0.1);
    assert.equal(VILLAGE_MAP.spawn!.facing, "down");
});

test("village NPCs: Alaric patrols the blacksmith while Manu spawns at the nearby house", () => {
    const map = JSON.parse(readFileSync("public/assets/images/levels/world/system_map.json", "utf8"));
    const layers = new Map(map.layers.filter((layer: { type: string }) => layer.type === "objectgroup").map((layer: { name: string; objects: unknown[] }) => [layer.name, layer]));
    const fakeTilemap = { getObjectLayer: (name: string) => layers.get(name) } as unknown as Phaser.Tilemaps.Tilemap;
    const configs = createVillageNpcConfigs(fakeTilemap);
    assert.deepEqual(configs.map((npc) => npc.name), ["Alaric", "Alex", "Manu"]);

    const house = map.layers.find((layer: { name: string }) => layer.name === "blacksmith2").objects[0];
    assert.ok(Math.abs(configs[0].position.x - (house.x + house.width / 2)) < 0.1);
    assert.ok(Math.abs(configs[0].position.y - house.y) < 0.1);
    assert.equal(configs[0].assetKey, ASSET_KEYS.BLACKSMITH_IDLE);
    assert.equal(configs[0].animations.walk.down, ANIM.BLACKSMITH.WALK_DOWN);
    assert.ok((configs[0].initialPauseMs ?? 0) >= 8_000);
    assertIdleDominatesMovement(configs[0], 10_000);

    const school = map.layers.find((layer: { name: string }) => layer.name === "school").objects[0];
    const centerX = school.x + school.width / 2;
    const dormantJosh = createJoshVillageNpcConfig({ x: centerX, y: school.y });
    assert.equal(dormantJosh.name, "Josh");
    assert.equal(dormantJosh.assetKey, ASSET_KEYS.JOSH_IDLE);
    assertIdleDominatesMovement(dormantJosh, 10_000);
    assert.ok((dormantJosh.initialPauseMs ?? 0) >= 6_000);
    assert.equal(configs.some((npc) => npc.name === dormantJosh.name), false);
    const nearbyHouse = map.layers.find((layer: { name: string }) => layer.name === "house1").objects[0];
    assert.ok(Math.abs(configs[1].position.x - (centerX - 48)) < 0.1, "Alex stays by the school");
    assert.ok(Math.abs(configs[2].position.x - (nearbyHouse.x + nearbyHouse.width / 2)) < 0.1);
    assert.ok(Math.abs(configs[2].position.y - nearbyHouse.y) < 0.1, "Manu stands in front of the house nearest the blacksmith");
    assert.ok(configs[1].position.y > school.y);
    for (const npc of configs) {
        assert.ok(npc.route.length >= 4);
        assertIdleDominatesMovement(npc, 10_000);
        for (let index = 1; index < npc.route.length; index += 1) {
            const before = npc.route[index - 1];
            const after = npc.route[index];
            assert.ok(before.x === after.x || before.y === after.y, `${npc.name} route is axis aligned`);
        }
    }

    const [alex, manu] = configs.slice(1);
    assert.equal(alex.assetKey, ASSET_KEYS.ALEX_IDLE);
    assert.equal(alex.animations.idle.down, ANIM.ALEX.IDLE_DOWN);
    assert.equal(alex.animations.walk.right, ANIM.ALEX.WALK_SIDE);
    assert.equal(manu.assetKey, ASSET_KEYS.MANU_IDLE);
    assert.equal(manu.animations.idle.down, ANIM.MANU.IDLE_DOWN);
    assert.equal(manu.animations.walk.right, ANIM.MANU.WALK_SIDE);
    assert.notDeepEqual(alex.route, manu.route);
    assert.equal(alex.waypointPauseMs?.length, alex.route.length);
    assert.equal(manu.waypointPauseMs?.length, manu.route.length);
    assert.notDeepEqual(alex.waypointPauseMs, manu.waypointPauseMs);
    assert.ok((alex.initialPauseMs ?? 0) >= 7_000);
    assert.ok((manu.initialPauseMs ?? 0) >= 9_000);
    assertIdleDominatesMovement(alex, 10_000);
    assertIdleDominatesMovement(manu, 10_000);
});

test("village NPCs: Alaric and Manu patrol the blacksmith and neighboring house frontages safely", () => {
    const map = JSON.parse(readFileSync("public/assets/images/levels/world/hub.json", "utf8"));
    const layers = new Map<string, { name: string; objects: unknown[] }>(map.layers
        .filter((layer: { type: string }) => layer.type === "objectgroup")
        .map((layer: { name: string; objects: unknown[] }) => [layer.name, layer] as [string, { name: string; objects: unknown[] }]));
    assert.equal(layers.has("blacksmith_house"), true, "the authored TMJ blacksmith remains in the Hub");
    assert.ok(layers.has("blacksmith2"), "the authored empty blacksmith2 layer is retained");
    assert.ok(layers.has("house1"), "the authored empty house1 layer is retained");
    for (const layerName of ["house2", "wooden_bench"]) {
        assert.ok(layers.get(layerName)?.objects.length, `the Hub trial includes ${layerName}`);
    }
    const fakeTilemap = { getObjectLayer: (name: string) => layers.get(name) } as unknown as Phaser.Tilemaps.Tilemap;
    const configs = createVillageNpcConfigs(fakeTilemap);
    assert.deepEqual(configs.map((npc) => npc.name), ["Alaric", "Alex", "Manu"]);

    const school = map.layers.find((layer: { name: string }) => layer.name === "school").objects[0];
    const nearbyHouse = layers.get("house")!.objects[0] as { x: number; y: number; width: number };
    const blacksmith = layers.get("blacksmith_house")!.objects[0] as { x: number; y: number; width: number };
    const centerX = school.x + school.width / 2;
    const alaric = configs[0];
    assert.equal(alaric.assetKey, ASSET_KEYS.BLACKSMITH_IDLE);
    assert.ok(Math.abs(alaric.position.x - (blacksmith.x + blacksmith.width / 2)) < 0.1);
    assert.ok(Math.abs(alaric.position.y - blacksmith.y) < 0.1);
    assert.equal(alaric.route.length, 5);
    assert.ok((alaric.initialPauseMs ?? 0) >= 8_000);
    assertIdleDominatesMovement(alaric, 10_000);

    const [alex, manu] = configs.slice(1);
    assert.ok(Math.abs(alex.position.x - (centerX - 48)) < 0.1);
    assert.ok(Math.abs(manu.position.x - (nearbyHouse.x + nearbyHouse.width / 2)) < 0.1);
    assert.ok(Math.abs(manu.position.y - nearbyHouse.y) < 0.1);
    assert.ok(alex.position.y > school.y);
    const solidLayers = ["water", "summer_cliff"].map((name) => map.layers.find((layer: { name: string }) => layer.name === name));
    for (const npc of configs) {
        assertIdleDominatesMovement(npc, 10_000);
        for (const waypoint of [npc.position, ...npc.route]) {
            const column = Math.floor(waypoint.x / map.tilewidth);
            const row = Math.floor(waypoint.y / map.tileheight);
            for (const layer of solidLayers) {
                assert.equal(layer.data[row * map.width + column], 0, `${npc.name} waypoint is clear of ${layer.name}`);
            }
        }
    }
    assert.notDeepEqual(alaric.route, alex.route);
    assert.notDeepEqual(alex.route, manu.route);
    for (const npc of configs) {
        for (let index = 1; index < npc.route.length; index += 1) {
            const before = npc.route[index - 1];
            const after = npc.route[index];
            assert.ok(before.x === after.x || before.y === after.y, `${npc.name} route is axis aligned`);
        }
    }
    const dormantJosh = createJoshVillageNpcConfig({ x: centerX, y: school.y });
    assert.equal(dormantJosh.name, "Josh");
    assert.equal(dormantJosh.assetKey, ASSET_KEYS.JOSH_IDLE);
    assertIdleDominatesMovement(dormantJosh, 10_000);
    assert.ok((dormantJosh.initialPauseMs ?? 0) >= 6_000);
    assert.equal(configs.some((npc) => npc.name === dormantJosh.name), false);
});

test("NPC labels: names stay as internal object IDs but are not drawn above characters", () => {
    const npcSource = readFileSync("src/game/game-objects/npc/wandering-npc.ts", "utf8");
    assert.ok(npcSource.includes("this.setName(config.name)"), "internal NPC identity remains available to game systems");
    assert.ok(!npcSource.includes("scene.add.text"), "wandering NPCs do not render name text");
    assert.ok(!npcSource.includes("nameTag"), "wandering NPCs do not own a visible nameplate");
});

test("Aseprite exports: Alex, dormant Josh and Manu have editable idle/walk projects", () => {
    const assets = manifestFiles();
    const definitions = [
        { folder: "Alex", keys: [ASSET_KEYS.ALEX_IDLE, ASSET_KEYS.ALEX_WALK], counts: [12, 18], directionNames: ["down", "up", "side"] },
        { folder: "Josh", keys: [ASSET_KEYS.JOSH_IDLE, ASSET_KEYS.JOSH_WALK], counts: [12, 18], directionNames: ["down", "up", "side"] },
        { folder: "Manu", keys: [ASSET_KEYS.MANU_IDLE, ASSET_KEYS.MANU_WALK], counts: [12, 18], directionNames: ["down", "up", "side"] },
    ];
    for (const character of definitions) {
        for (const [animationIndex, key] of character.keys.entries()) {
            const asset = assets.find((entry) => entry.key === key);
            assert.ok(asset, `${key} is registered in the asset pack`);
            assert.equal(asset.type, "aseprite");
            const pngPath = `public/${asset.path}/${asset.textureURL}`;
            const jsonPath = `public/${asset.path}/${asset.atlasURL}`;
            const animationName = animationIndex === 0 ? "Idle" : "Walk";
            const sourcePngPath = `public/assets/images/farm asset pack/Character/Character/Pre-made/${character.folder}/${animationName}.png`;
            const projectPath = `public/assets/animations/player/${character.folder}/${animationName}.aseprite`;
            assert.ok(existsSync(pngPath));
            assert.ok(existsSync(jsonPath));
            assert.ok(existsSync(projectPath));
            assert.deepEqual(readFileSync(pngPath), readFileSync(sourcePngPath), `${character.folder} uses its own source art`);

            const png = readFileSync(pngPath);
            const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
            const atlas = JSON.parse(readFileSync(jsonPath, "utf8"));
            assert.deepEqual(atlas.meta.size, { w: width, h: height });
            assert.equal(Object.keys(atlas.frames).length, character.counts[animationIndex]);
            for (const index of [0, character.counts[animationIndex] - 1]) {
                const frame = atlas.frames[String(index)].frame;
                assert.equal(frame.w, 32); assert.equal(frame.h, 32);
                assert.ok(frame.x + frame.w <= width && frame.y + frame.h <= height);
            }
            for (const direction of character.directionNames) {
                assert.ok(atlas.meta.frameTags.some((tag: AsepriteTag) => tag.name === `${character.folder.toLowerCase()}_${animationIndex === 0 ? "idle" : "walk"}_${direction}`));
            }
            const project = readAsepriteTags(projectPath);
            assert.equal(project.frameCount, character.counts[animationIndex]);
            assert.equal(project.celCount, project.frameCount);
        }
    }
});

test("blacksmith Aseprite exports: Alaric's four facing directions are preloaded for roaming", () => {
    const assets = manifestFiles();
    for (const [key, name, frameCount] of [
        [ASSET_KEYS.BLACKSMITH_IDLE, "Idle", 16],
        [ASSET_KEYS.BLACKSMITH_WALK, "Walk", 24],
    ] as const) {
        const asset = assets.find((entry) => entry.key === key);
        assert.ok(asset);
        const json = JSON.parse(readFileSync(`public/${asset.path}/${asset.atlasURL}`, "utf8"));
        assert.equal(Object.keys(json.frames).length, frameCount);
        for (const direction of ["down", "up", "right", "left"]) {
            assert.ok(json.meta.frameTags.some((tag: AsepriteTag) => tag.name === `blacksmith_${name.toLowerCase()}_${direction}`));
        }
        const project = readAsepriteTags(`public/${asset.path}/${name}.aseprite`);
        assert.equal(project.frameCount, frameCount);
        assert.equal(project.celCount, frameCount);
        assert.equal(project.tags.length, 5);
    }
});
