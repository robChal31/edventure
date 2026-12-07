import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import type Phaser from "phaser";
import { WORLD_CONFIG } from "../src/game/config/world-config";
import { ASSET_KEYS } from "../src/game/common/assets";
import {
    chooseCollisionYieldStep,
    chooseStuckRecoveryStep,
    getWaypointAxisDistance,
    hasWaypointProgress,
    shouldYieldOnCollision,
} from "../src/game/game-objects/npc/avoidance-route";
import { createAnimalWanderingConfigs } from "../src/game/world/animal-wandering-config";
import { uniquePairs } from "../src/game/systems/unique-pairs";

type TestPoint = { x: number; y: number };
type HubZoneObject = {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    visible?: boolean;
    rotation?: number;
    polygon?: TestPoint[];
};
type HubData = {
    layers: Array<{
        name: string;
        type: string;
        objects?: HubZoneObject[];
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

function zoneVertices(zone: HubZoneObject): TestPoint[] {
    if (zone.polygon && zone.x != null && zone.y != null) {
        return zone.polygon.map((point) => ({ x: zone.x! + point.x, y: zone.y! + point.y }));
    }
    if (zone.x == null || zone.y == null || zone.width == null || zone.height == null) return [];
    return [
        { x: zone.x, y: zone.y },
        { x: zone.x + zone.width, y: zone.y },
        { x: zone.x + zone.width, y: zone.y + zone.height },
        { x: zone.x, y: zone.y + zone.height },
    ];
}

function pointInPolygon(point: TestPoint, polygon: readonly TestPoint[]): boolean {
    let inside = false;
    for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
        const start = polygon[previous];
        const end = polygon[index];
        const cross = (point.x - start.x) * (end.y - start.y) - (point.y - start.y) * (end.x - start.x);
        const dot = (point.x - start.x) * (point.x - end.x) + (point.y - start.y) * (point.y - end.y);
        if (Math.abs(cross) < 1e-6 && dot <= 0) return true;
        if ((start.y > point.y) !== (end.y > point.y) &&
            point.x < (end.x - start.x) * (point.y - start.y) / (end.y - start.y) + start.x) inside = !inside;
    }
    return inside;
}

test("animal crop brushing: active animal bodies share the wheat interaction path with the player", () => {
    const scene = readFileSync("src/game/scenes/game-scene.ts", "utf8");
    const breeze = readFileSync("src/game/world/tree-breeze.ts", "utf8");
    assert.ok(scene.includes("...this.#animalNpcs.map((npc) => npc.body as Phaser.Physics.Arcade.Body)"));
    assert.ok(scene.includes("this.#breeze?.update(time, this.#breezeBodies)"));
    assert.ok(breeze.includes("Map<Phaser.Physics.Arcade.Body, Set<number>>"), "each mover tracks its own crop entries");
});

test("Hub wildlife: polygon markers with zero width/height create animals and contain their patrols", () => {
    const animals = createAnimalWanderingConfigs(tiledMap, () => 0.5);
    const deer = animals.filter(({ name }) => name.startsWith("Deer "));
    const sheep = animals.filter(({ name }) => name.startsWith("Sheep "));
    const deerZones = getZoneObjects("deer_zone");
    const sheepZones = getZoneObjects("sheep_zone");

    assert.equal(deer.length, 2, "the deterministic random source selects two deer for the single enclosure");
    assert.equal(sheep.length, 5, "one polygon marker creates every sheep variant");
    for (const zone of [...deerZones, ...sheepZones]) {
        assert.ok((zone.polygon?.length ?? 0) >= 3, "the Hub uses authored Tiled polygon markers");
        assert.equal(zone.width, 0, "polygon width is not required to derive the zone");
        assert.equal(zone.height, 0, "polygon height is not required to derive the zone");
    }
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
        const zones = getZoneObjects(animal.name.startsWith("Deer ") ? "deer_zone" : "sheep_zone")
            .map(zoneVertices).filter((polygon) => polygon.length >= 3);
        assert.ok(animal.route.length >= 2, `${animal.name} has a roaming route`);
        assert.deepEqual(animal.position, animal.route[0], `${animal.name} starts on its route`);
        const waypointPauses = animal.waypointPauseMs ?? [];
        assert.equal(waypointPauses.length, animal.route.length, `${animal.name} idles at every route waypoint`);

        for (let index = 0; index < animal.route.length; index += 1) {
            const from = animal.route[index];
            const to = animal.route[(index + 1) % animal.route.length];
            assert.ok(from.x === to.x || from.y === to.y, `${animal.name} uses axis-aligned waypoints`);
            const distance = Math.hypot(to.x - from.x, to.y - from.y);
            const movementMs = distance / (animal.speed ?? 28) * 1_000;
            assert.ok(waypointPauses[index] >= 8_000, `${animal.name} has a long idle at waypoint ${index}`);
            assert.ok(waypointPauses[index] >= movementMs * 2, `${animal.name} rests longer than twice the next walk`);
            const steps = Math.max(1, Math.ceil(distance / 4));
            for (let step = 0; step <= steps; step += 1) {
                const amount = step / steps;
                const center = {
                    x: (from.x + (to.x - from.x) * amount) / WORLD_CONFIG.scale,
                    y: (from.y + (to.y - from.y) * amount) / WORLD_CONFIG.scale,
                };
                const frameCorners = [
                    { x: center.x - 16, y: center.y - 16 },
                    { x: center.x + 16, y: center.y - 16 },
                    { x: center.x + 16, y: center.y + 16 },
                    { x: center.x - 16, y: center.y + 16 },
                ];
                assert.ok(zones.some((polygon) => frameCorners.every((corner) => pointInPolygon(corner, polygon))),
                    `${animal.name}'s 32px frame remains inside its polygon near (${center.x}, ${center.y})`);
            }
        }
        assert.equal(animal.mirrorRight, true, "rightward travel flips the left-facing source art");
        assert.notEqual(animal.mirrorLeft, true, "leftward travel keeps the source's natural left-facing pose");
        assert.ok(animal.waypointPauseMs?.every((pause) => pause >= 8_000), "animals take long rests between every step");
    }
});

test("Hub wildlife: deer count is randomized from one to three and all use one selected zone", () => {
    const population = (value: number) =>
        createAnimalWanderingConfigs(tiledMap, () => value).filter(({ name }) => name.startsWith("Deer ")).length;
    assert.deepEqual([population(0), population(0.5), population(0.999999)], [1, 2, 3]);

    const deerZones = [
        { x: 0, y: 0, width: 160, height: 160, visible: true },
        { x: 300, y: 0, width: 160, height: 160, visible: true },
    ];
    const twoZoneMap = {
        getObjectLayer: (name: string) => ({ objects: name === "deer_zone" ? deerZones : [] }),
    } as unknown as Phaser.Tilemaps.Tilemap;
    const deer = createAnimalWanderingConfigs(twoZoneMap, () => 0.999999)
        .filter(({ name }) => name.startsWith("Deer "));
    assert.equal(deer.length, 3);
    assert.ok(deer.every(({ position, route }) =>
        position.x >= 300 && route.every(({ x }) => x >= 300 && x < 460)
    ), "a map with multiple deer zones chooses only one for the whole herd");
});

test("Hub wildlife: randomized patrols visit a wide spread of safe points", () => {
    const firstRoute = createAnimalWanderingConfigs(tiledMap, () => 0)[0].route;
    const alternateRoute = createAnimalWanderingConfigs(tiledMap, () => 0.999999)[0].route;
    assert.notDeepEqual(firstRoute, alternateRoute, "different random choices produce different patrol paths");

    const xValues = firstRoute.map(({ x }) => x);
    const yValues = firstRoute.map(({ y }) => y);
    assert.ok(Math.max(...xValues) - Math.min(...xValues) >= 48, "the route spans much of the deer zone horizontally");
    assert.ok(Math.max(...yValues) - Math.min(...yValues) >= 32, "the route spans much of the deer zone vertically");
});

test("Hub wildlife: legacy rectangle markers remain supported", () => {
    const rectangle = { x: 10, y: 20, width: 112, height: 112, visible: true };
    const mapWithRectangles = {
        getObjectLayer: () => ({ objects: [rectangle] }),
    } as unknown as Phaser.Tilemaps.Tilemap;
    const animals = createAnimalWanderingConfigs(mapWithRectangles, () => 0.999999);
    assert.equal(animals.filter(({ name }) => name.startsWith("Deer ")).length, 3);
    assert.equal(animals.filter(({ name }) => name.startsWith("Sheep ")).length, 5);
    assert.ok(animals.every(({ route }) => route.length >= 2), "rectangle zones still produce roaming loops");
});

test("collision avoidance: one wanderer yields along its safe route instead of both following the same escape", () => {
    const route = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

    assert.equal(shouldYieldOnCollision("Sheep 5", "Sheep 1", false, false), true);
    assert.equal(shouldYieldOnCollision("Sheep 1", "Sheep 5", false, false), false, "head-on/crossing ties use a stable priority");
    assert.equal(shouldYieldOnCollision("Deer 1", "Sheep 5", true, false), true, "a stalled animal yields first");
    assert.equal(shouldYieldOnCollision("Sheep 5", "Deer 1", false, true), false);
    const trailing = {
        selfPosition: { x: 10, y: 20 },
        selfTarget: { x: 30, y: 20 },
        otherPosition: { x: 18, y: 20 },
        otherTarget: { x: 38, y: 20 },
    };
    const leading = {
        selfPosition: trailing.otherPosition,
        selfTarget: trailing.otherTarget,
        otherPosition: trailing.selfPosition,
        otherTarget: trailing.selfTarget,
    };
    assert.equal(shouldYieldOnCollision("Deer 1", "Deer 4", false, false, trailing), true, "a following animal yields before it pushes into the leader");
    assert.equal(shouldYieldOnCollision("Deer 4", "Deer 1", false, false, leading), false, "only the follower in a same-direction pair yields");

    const yieldStep = chooseCollisionYieldStep(route, { x: 9, y: 0 }, 1, 1);
    assert.deepEqual(yieldStep, { targetIndex: 0, direction: -1 }, "a collision immediately reverses along the authored route");
    assert.deepEqual(
        chooseCollisionYieldStep(route, { x: 8, y: 0 }, 1, 1),
        { targetIndex: 0, direction: -1 },
        "an animal in the middle of a leg returns to its last route waypoint"
    );
    assert.deepEqual(
        chooseCollisionYieldStep(route, { x: 10, y: 0 }, 1, 1),
        { targetIndex: 0, direction: -1 },
        "at a waypoint, collision still selects the previous route leg"
    );
    assert.deepEqual(
        chooseCollisionYieldStep(route, { x: 0, y: 0 }, 1, 1),
        { targetIndex: 3, direction: -1 },
        "at the last reached waypoint, collision backs up to the prior leg"
    );

    const horizontalLeg = getWaypointAxisDistance(20, 20);
    const sidewaysSlide = getWaypointAxisDistance(20, 5);
    assert.deepEqual(horizontalLeg, { axis: "x", distance: 20 });
    assert.deepEqual(sidewaysSlide, horizontalLeg, "sliding along a wall does not count as progress on the blocked axis");
    assert.equal(hasWaypointProgress(horizontalLeg.distance, sidewaysSlide.distance), false);
    assert.equal(hasWaypointProgress(50, 49.5), true, "distance closing toward the waypoint counts as progress");
    assert.equal(hasWaypointProgress(50, 50.2), false, "sliding sideways or backward cannot reset the stuck timer");
    assert.deepEqual(chooseStuckRecoveryStep(4, 0, 1), { targetIndex: 3, direction: -1 }, "a stuck NPC reverses along the last safe route leg");
    assert.deepEqual(chooseStuckRecoveryStep(4, 2, -1), { targetIndex: 3, direction: 1 }, "recovery also wraps correctly when following a reversed route");

    const collisionSystem = readFileSync("src/game/systems/collision-system.ts", "utf8");
    const wanderingNpc = readFileSync("src/game/game-objects/npc/wandering-npc.ts", "utf8");
    assert.ok(collisionSystem.includes("uniquePairs(wanderers)"), "villagers and wildlife collide as one actor set");
    assert.ok(collisionSystem.includes("first.reactToNpcCollision(second)"));
    assert.ok(collisionSystem.includes("second.reactToNpcCollision(first)"));
    assert.ok(wanderingNpc.includes("body.setVelocity(0, 0)"));
    assert.ok(wanderingNpc.includes("COLLISION_PAUSE_MS"));
    assert.ok(wanderingNpc.includes("getWaypointAxisDistance"), "stall detection ignores sideways movement along a wall");
    assert.ok(wanderingNpc.includes("hasWaypointProgress"), "stall detection measures target progress, not sideways movement");
    assert.ok(wanderingNpc.includes("chooseStuckRecoveryStep"), "stuck NPCs reverse along a safe route leg");
    assert.ok(wanderingNpc.includes("chooseCollisionYieldStep"), "collision yielding stays on neighboring safe route steps");
    assert.ok(wanderingNpc.includes("shouldYieldOnCollision"), "both actors cannot select the same escape direction");
    const collisionReaction = wanderingNpc.split("public reactToNpcCollision")[1]?.split("public update")[0] ?? "";
    assert.ok(collisionReaction.includes("#trackCurrentTargetProgress()"), "collision retargeting rebases its target without clearing elapsed stall time");
    assert.ok(collisionReaction.includes("#collisionYielding = true"));
    assert.ok(!collisionReaction.includes("#resetStallTracking()"), "repeat collisions cannot keep resetting the stuck timer");
    assert.ok(wanderingNpc.includes("&& !this.#collisionYielding"), "a yielding NPC is allowed to move out of an existing stall");
    assert.ok(wanderingNpc.includes("arrivedAfterYield ? COLLISION_PAUSE_MS"), "a yielded NPC does not take a full grazing pause at the escape waypoint");
});

test("World weather: drifting cloud shadows and occasional rain render no clouds", () => {
    const atmosphere = readFileSync("src/game/world/overcast-atmosphere.ts", "utf8");
    const rain = readFileSync("src/game/world/world-weather.ts", "utf8");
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
