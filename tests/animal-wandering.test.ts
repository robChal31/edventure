import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import type Phaser from "phaser";
import { WORLD_CONFIG } from "../src/game/config/world-config";
import { ASSET_KEYS } from "../src/game/common/assets";
import { chooseAvoidanceWaypoint } from "../src/game/game-objects/npc/avoidance-route";
import { createAnimalWanderingConfigs } from "../src/game/world/animal-wandering-config";
import { uniquePairs } from "../src/game/systems/unique-pairs";

type HubData = {
    layers: Array<{
        name: string;
        type: string;
        objects?: Array<{ x?: number; y?: number; width?: number; height?: number; visible?: boolean }>;
    }>;
};

type AssetPack = Array<{
    path: string;
    files: Array<{ type: string; key: string; textureURL: string; atlasURL: string }>;
}>;

const root = process.cwd();
const readJson = <T>(file: string): T => JSON.parse(readFileSync(path.join(root, file), "utf8")) as T;
const hub = readJson<HubData>("public/assets/images/levels/world/hub.json");
const assetPack = readJson<AssetPack>("public/assets/data/assets.json");

const tiledMap = {
    getObjectLayer(name: string) {
        return hub.layers.find((layer) => layer.name === name) ?? null;
    },
} as unknown as Phaser.Tilemaps.Tilemap;

function getZoneObjects(name: string): NonNullable<HubData["layers"][number]["objects"]> {
    return hub.layers.find((layer) => layer.name === name)?.objects ?? [];
}

test("Hub wildlife: all deer and sheep variants roam within their authored Tiled zones", () => {
    const animals = createAnimalWanderingConfigs(tiledMap);
    const deer = animals.filter(({ name }) => name.startsWith("Deer "));
    const sheep = animals.filter(({ name }) => name.startsWith("Sheep "));

    assert.equal(deer.length, 4, "two deer in each of the two deer clearings");
    assert.equal(sheep.length, 5, "one sheep for every source sheet variant");
    assert.deepEqual(
        new Set(deer.map(({ assetKey }) => assetKey)),
        new Set([ASSET_KEYS.DEER_FEMALE_IDLE, ASSET_KEYS.DEER_MALE_IDLE])
    );
    assert.deepEqual(
        new Set(sheep.map(({ assetKey }) => assetKey)),
        new Set([
            ASSET_KEYS.SHEEP_BABY,
            ASSET_KEYS.SHEEP_FEMALE,
            ASSET_KEYS.SHEEP_FEMALE_2,
            ASSET_KEYS.SHEEP_MALE,
            ASSET_KEYS.SHEEP_MALE_2,
        ])
    );

    for (const animal of animals) {
        const zones = getZoneObjects(animal.name.startsWith("Deer ") ? "deer_zone" : "sheep_zone");
        assert.ok(animal.route.length >= 2, `${animal.name} has a roaming route`);
        assert.deepEqual(animal.position, animal.route[0], `${animal.name} starts on its route`);

        for (const point of animal.route) {
            const inside = zones.some((zone) => {
                const scale = WORLD_CONFIG.scale;
                const inset = 16;
                return zone.x != null && zone.y != null && zone.width != null && zone.height != null &&
                    point.x >= (zone.x + inset) * scale && point.x <= (zone.x + zone.width - inset) * scale &&
                    point.y >= (zone.y + inset) * scale && point.y <= (zone.y + zone.height - inset) * scale;
            });
            assert.ok(inside, `${animal.name} route point (${point.x}, ${point.y}) stays inside a zone`);
        }

        animal.route.forEach((point, index) => {
            const next = animal.route[(index + 1) % animal.route.length];
            assert.ok(point.x === next.x || point.y === next.y, `${animal.name} has axis-aligned waypoint segments`);
        });
        assert.equal(animal.mirrorRight, true, "rightward travel flips the left-facing source art");
        assert.notEqual(animal.mirrorLeft, true, "leftward travel keeps the source's natural left-facing pose");
        assert.ok(animal.waypointPauseMs?.every((pause) => pause >= 4_000), "animals idle for several seconds between steps");
    }
});

test("collision avoidance: wanderers pause and pick an alternate waypoint away from the collider", () => {
    const route = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    const other = { x: 10, y: 0 };
    const target = chooseAvoidanceWaypoint(route, { x: 9, y: 0 }, other, 1);
    assert.equal(target, 3);
    assert.notEqual(target, 1, "do not continue toward the blocked waypoint");
    assert.ok(Math.hypot(route[target].x - other.x, route[target].y - other.y) > 10);

    const collisionSystem = readFileSync("src/game/systems/collision-system.ts", "utf8");
    const wanderingNpc = readFileSync("src/game/game-objects/npc/wandering-npc.ts", "utf8");
    assert.ok(collisionSystem.includes("uniquePairs(wanderers)"), "villagers and wildlife collide as one actor set");
    assert.ok(collisionSystem.includes("first.reactToNpcCollision(second)"));
    assert.ok(collisionSystem.includes("second.reactToNpcCollision(first)"));
    assert.ok(wanderingNpc.includes("body.setVelocity(0, 0)"));
    assert.ok(wanderingNpc.includes("COLLISION_PAUSE_MS"));
});

test("Village weather: drifting cloud shadows and occasional rain render no clouds", () => {
    const atmosphere = readFileSync("src/game/world/overcast-atmosphere.ts", "utf8");
    const rain = readFileSync("src/game/world/village-weather.ts", "utf8");
    assert.ok(atmosphere.includes("overcast-color-wash"));
    assert.ok(atmosphere.includes("uCloudTime"));
    assert.ok(atmosphere.includes("movingCloudShadow"), "soft shader shade drifts across the map");
    assert.ok(!atmosphere.includes("ASSET_KEYS.CLOUDS"));
    assert.ok(!atmosphere.includes("scene.add.image"), "no cloud sprites or images are created");
    assert.ok(rain.includes("IntermittentRainCycle"));
    assert.ok(rain.includes("lineBetween"), "rain is drawn as small moving streaks");
    assert.ok(!rain.includes("ASSET_KEYS.CLOUDS"));
});

test("wildlife collision pairs: each pair is configured once without self-collisions", () => {
    const wanderers = ["Alaric", "Alex", "Manu", "deer-f", "deer-m", "baby", "female", "female-2", "male", "male-2"];
    const pairs = uniquePairs(wanderers);
    assert.equal(pairs.length, (wanderers.length * (wanderers.length - 1)) / 2);
    assert.equal(new Set(pairs.map(([left, right]) => `${left}:${right}`)).size, pairs.length);
    assert.ok(pairs.every(([left, right]) => left !== right));
});

test("animal Aseprite atlases: all nine source sheets load with valid frames and directional tags", () => {
    const groups = assetPack.filter((group) => group.path.includes("Animals/"));
    const entries = groups.flatMap((group) => group.files.map((file) => ({ group, file })));
    assert.equal(entries.length, 9, "two deer idle/walk pairs plus all five sheep variants");

    const keys = new Set(entries.map(({ file }) => file.key));
    assert.deepEqual(keys, new Set([
        ASSET_KEYS.DEER_FEMALE_IDLE,
        ASSET_KEYS.DEER_FEMALE_WALK,
        ASSET_KEYS.DEER_MALE_IDLE,
        ASSET_KEYS.DEER_MALE_WALK,
        ASSET_KEYS.SHEEP_BABY,
        ASSET_KEYS.SHEEP_FEMALE,
        ASSET_KEYS.SHEEP_FEMALE_2,
        ASSET_KEYS.SHEEP_MALE,
        ASSET_KEYS.SHEEP_MALE_2,
    ]));

    for (const { group, file } of entries) {
        const texturePath = path.join(root, "public", group.path, file.textureURL);
        const atlasPath = path.join(root, "public", group.path, file.atlasURL);
        const atlas = JSON.parse(readFileSync(atlasPath, "utf8")) as {
            frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }>;
            meta: { image: string; size: { w: number; h: number }; frameTags: Array<{ name: string; from: number; to: number }> };
        };
        assert.ok(readFileSync(texturePath).byteLength > 0, `${file.key} source PNG exists`);
        assert.equal(atlas.meta.image, file.textureURL);
        assert.ok(Object.keys(atlas.frames).length > 0);
        assert.ok(atlas.meta.frameTags.length >= 3);
        for (const frame of Object.values(atlas.frames)) {
            assert.ok(frame.frame.x >= 0 && frame.frame.y >= 0);
            assert.ok(frame.frame.x + frame.frame.w <= atlas.meta.size.w);
            assert.ok(frame.frame.y + frame.frame.h <= atlas.meta.size.h);
        }
        for (const tag of atlas.meta.frameTags) {
            assert.ok(tag.from >= 0 && tag.to >= tag.from && tag.to < Object.keys(atlas.frames).length);
        }
    }
});
