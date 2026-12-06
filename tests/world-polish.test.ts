import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { EventEmitter } from "node:events";
import type Phaser from "phaser";
import { TreeLifecycle, STUMP_CHOPS, LOG_SCALE } from "../src/game/game-objects/tree-lifecycle";
import { resolveTreeObjectType, TREE_SPECIES } from "../src/game/world/tree-object-definition";
import { isCloudLayer, isCloudObject, isCloudTile, normalizeTiledClasses } from "../src/game/world/render-layers";
import { DEPTH_CONFIG } from "../src/game/config/depth-config";
import { WorldObjectRegistry } from "../src/game/world/world-object-registry";
import { WorldObjectLoader } from "../src/game/world/world-object-loader";
import type { WorldObjectFactory } from "../src/game/world/world-object-factory";
import { completionProgress } from "../src/quiz/completion-progress";
import { FARM_MAP } from "../src/game/world/maps/farm-map";
import { VILLAGE_MAP } from "../src/game/world/maps/village-map";
import type { TreeDefinitions } from "../src/game/common/types/object";

test("trees: preserve five initial chops, then three more chops clear the wood exactly once", () => {
    const tree = new TreeLifecycle(5);
    for (let hit = 1; hit < 5; hit += 1) assert.equal(tree.hit()?.changed, false);
    assert.deepEqual(tree.hit(), { changed: true, previous: "standing", stage: "stump" });
    assert.equal(tree.hits, 0);
    assert.equal(tree.hit()?.changed, false); assert.equal(tree.hit()?.changed, false);
    assert.deepEqual(tree.hit(), { changed: true, previous: "stump", stage: "cleared" });
    assert.equal(tree.hit(), null); assert.equal(STUMP_CHOPS, 3); assert.equal(LOG_SCALE, 0.5);
    for (const invalid of [0, -1, NaN, Infinity, 1.5]) assert.throws(() => new TreeLifecycle(invalid));
});

test("trees: already-authored stumps need exactly three hits, not another standing-tree stage", () => {
    const stump = new TreeLifecycle(5, true);
    assert.equal(stump.stage, "stump"); stump.hit(); stump.hit(); assert.equal(stump.stage, "stump");
    stump.hit(); assert.equal(stump.stage, "cleared");
});

test("trees: all species use real original shadow sheets, valid frames and explicit stump metadata", () => {
    const pack = JSON.parse(readFileSync("public/assets/data/assets.json", "utf8")) as { path: string; files: { key: string; url?: string; frameConfig?: { frameWidth: number; frameHeight: number } }[] }[];
    for (const species of TREE_SPECIES) {
        const key = `${species.toUpperCase()}_TREE`;
        const group = pack.find((entry) => entry.files.some((file) => file.key === key))!;
        const asset = group.files.find((file) => file.key === key)!;
        assert.ok(asset.url?.includes("/Shadow/"));
        const path = `public/${group.path}/${asset.url}`; assert.ok(existsSync(path));
        const png = readFileSync(path); const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
        assert.deepEqual(asset.frameConfig, { frameWidth: 16, frameHeight: 16 });
        const definitions = JSON.parse(readFileSync(`public/assets/data/object/tree/${species}_tree.json`, "utf8")) as TreeDefinitions;
        assert.equal(definitions[`chopped_${species}_tree`].stage, "stump");
        assert.equal(definitions[`chopped_${species}_tree`].chopCount, 3);
        for (const definition of Object.values(definitions)) {
            assert.ok(["standing", "stump"].includes(definition.stage!));
            assert.ok(definition.dropCount >= 1); assert.ok(definition.footprint.width > 0);
            for (const frame of definition.tiles.flat()) assert.ok(Number.isSafeInteger(frame) && frame >= 0 && frame < width * height / 256);
        }
    }
});

test("trees: Tiled classes, property arrays/maps and legacy layer names resolve to the same objects", () => {
    assert.equal(resolveTreeObjectType("decoration", { class: "tree", properties: [{ name: "species", value: "maple" }, { name: "variant", value: "medium" }] }), "maple_tree_medium");
    assert.equal(resolveTreeObjectType("objects", { type: "tree", properties: { species: "birch", stage: "stump" } }), "chopped_birch_tree");
    assert.equal(resolveTreeObjectType("objects", { class: "wood", properties: { species: "pine" } }), "chopped_pine_tree");
    assert.equal(resolveTreeObjectType("mahogany_tree_large", {}), "mahogany_tree_large");
    assert.equal(resolveTreeObjectType("medium_green_pine_tree", {}), "pine_tree_medium");
    assert.equal(resolveTreeObjectType("objects", { type: "birch_tree_large" }), "birch_tree_large");
    assert.equal(resolveTreeObjectType("objects", { type: "tree", properties: { species: "__proto__" } }), null);
    assert.equal(resolveTreeObjectType("catching_bugs", { type: "roam_area" }), null);
});

test("clouds: layer/tileset names AND typed tiles in mixed layers always get the top world depth", () => {
    assert.ok(isCloudLayer("CLOUDS")); assert.ok(isCloudLayer("foreground-clouds")); assert.equal(isCloudLayer("ground_grass"), false);
    const ranges = [
        { firstgid: 1, total: 10, name: "ground", tileData: { 3: { type: "CLOUDS" } }, tileProperties: { 5: { renderLayer: "clouds" } } },
        { firstgid: 11, total: 3, name: "Clouds" },
    ];
    for (const index of [4, 6, 11, 13]) assert.equal(isCloudTile(index, ranges), true, String(index));
    for (const index of [-1, 0, 1, 14]) assert.equal(isCloudTile(index, ranges), false, String(index));
    for (const [name, depth] of Object.entries(DEPTH_CONFIG)) if (name !== "CLOUDS" && name !== "DEBUG") assert.ok(DEPTH_CONFIG.CLOUDS > depth);
});

test("Tiled: modern class names remain usable with Phaser's type-based parser", () => {
    const raw = { type: "map", class: "world", tilesets: [{ tiles: [{ id: 0, class: "CLOUDS" }] }], layers: [{ type: "objectgroup", objects: [{ class: "tree", type: "" }] }] };
    normalizeTiledClasses(raw);
    assert.equal(raw.type, "map");
    assert.equal((raw.tilesets[0].tiles[0] as { type?: string }).type, "CLOUDS");
    assert.equal(raw.layers[0].objects[0].type, "tree");
});

test("world cleanup: destroying a tree removes it from every live registry array", () => {
    const registry = new WorldObjectRegistry(); const gameObject = new EventEmitter() as unknown as Phaser.GameObjects.GameObject;
    const object = { gameObject, interactable: { canInteract: () => true, interact: () => {}, getInteractionBounds: () => ({}) as Phaser.Geom.Rectangle },
        collidable: { collisionBody: null }, visible: { getBounds: () => ({}) as Phaser.Geom.Rectangle, setAlpha: () => gameObject } };
    registry.register(object);
    const objects = registry.objects, interactables = registry.interactables, visible = registry.visibleObjects;
    assert.equal(objects.length, 1); gameObject.emit("destroy");
    assert.equal(objects.length, 0); assert.equal(interactables.length, 0); assert.equal(visible.length, 0); assert.equal(registry.collidables.length, 0);
});

test("goal gradient: progress follows completed work, not correct answers, and encourages only near the finish", () => {
    assert.deepEqual(completionProgress(0, 0), { completed: 0, percent: 0, remaining: 0, nearFinish: false });
    assert.equal(completionProgress(0, 1).nearFinish, false);
    assert.equal(completionProgress(2, 8).nearFinish, false);
    assert.equal(completionProgress(6, 8).nearFinish, true);
    assert.equal(completionProgress(8, 8).nearFinish, false);
    assert.equal(completionProgress(99, 8).percent, 100);
});


test("clouds: explicitly typed objects and property tags work outside a cloud-named layer", () => {
    assert.ok(isCloudObject({ class: "CLOUDS" }));
    assert.ok(isCloudObject({ type: "cloud" }));
    assert.ok(isCloudObject({ properties: [{ name: "renderLayer", value: "clouds" }] }));
    assert.ok(isCloudObject({ properties: { renderLayer: "CLOUDS" } }));
    assert.equal(isCloudObject({ type: "tree" }), false);
});

test("maps: all authored choppable tree/wood objects declare resolvable Tiled class/type properties", () => {
    for (const path of ["world/system_map", "farm/barn"]) {
        const raw = JSON.parse(readFileSync(`public/assets/images/levels/${path}.json`, "utf8"));
        let count = 0;
        for (const layer of raw.layers) {
            if (!/mahogany/.test(layer.name)) continue;
            for (const object of layer.objects) {
                const declared = object.class || object.type;
                assert.ok(["tree", "wood"].includes(declared));
                assert.equal(resolveTreeObjectType("any-renamed-layer", object), layer.name);
                const properties = Object.fromEntries(object.properties.map((p: { name: string; value: unknown }) => [p.name, p.value]));
                assert.equal(properties.species, "mahogany");
                assert.equal(properties.stage, declared === "wood" ? "stump" : "standing");
                count += 1;
            }
        }
        assert.ok(count > 0);
    }
});

test("Hub: load the authored map and every pine, birch, and mahogany object as a defined tree", () => {
    const mapPath = "public/assets/images/levels/world/hub.json";
    const raw = JSON.parse(readFileSync(mapPath, "utf8"));
    const pack = JSON.parse(readFileSync("public/assets/data/assets.json", "utf8")) as {
        path: string; files: { key: string; type: string; url?: string }[];
    }[];
    const mapAsset = pack.flatMap((group) => group.files.map((file) => ({ ...file, path: group.path })))
        .find((asset) => asset.key === "WORLD_MAP");
    assert.equal(mapAsset?.url, "world/hub.json");
    assert.ok(existsSync("public/assets/images/levels/world/system_map.json"), "the original Village map remains available for rollback");

    const objectLayers = raw.layers.filter((layer: { type: string }) => layer.type === "objectgroup");
    const fakeMap = {
        objects: objectLayers,
        tilesets: [],
        getObjectLayer: (name: string) => objectLayers.find((layer: { name: string }) => layer.name === name),
    } as unknown as Phaser.Tilemaps.Tilemap;
    const createdTreeTypes: string[] = [];
    const definitionsBySpecies = Object.fromEntries(TREE_SPECIES.map((species) => [
        species,
        JSON.parse(readFileSync(`public/assets/data/object/tree/${species}_tree.json`, "utf8")) as TreeDefinitions,
    ])) as Record<(typeof TREE_SPECIES)[number], TreeDefinitions>;
    const factory = {
        create(type: string) {
            const species = TREE_SPECIES.find((candidate) => type.includes(candidate));
            if (!species) return null;
            assert.ok(definitionsBySpecies[species][type], `hub tree type ${type} has an interaction/footprint definition`);
            createdTreeTypes.push(type);
            return { gameObject: { name: type } };
        },
    } as unknown as WorldObjectFactory;
    const loaded = new WorldObjectLoader(VILLAGE_MAP, factory).loadObjects(fakeMap);

    const expectedTreeTypes = objectLayers.flatMap((layer: {
        name: string;
        objects: { type?: string; class?: string; properties?: unknown }[];
    }) => layer.objects.map((object) => resolveTreeObjectType(layer.name, object))
        .filter((type): type is string => type !== null));
    assert.ok(expectedTreeTypes.length > 0, "the authored Hub contains interactive trees");
    assert.equal(createdTreeTypes.length, expectedTreeTypes.length);
    assert.equal(loaded.length, expectedTreeTypes.length);
    assert.deepEqual([...createdTreeTypes].sort(), [...expectedTreeTypes].sort(), "every authored Hub tree resolves to a configured runtime definition");

    const layerNames = new Set(objectLayers.map((layer: { name: string }) => layer.name));
    for (const name of VILLAGE_MAP.objectLayers ?? []) assert.ok(layerNames.has(name), `hub object layer ${name} is configured`);
    const tileLayers = raw.layers.filter((layer: { type: string }) => layer.type === "tilelayer");
    const tileLayerNames = new Set(tileLayers.map((layer: { name: string }) => layer.name));
    assert.ok(tileLayerNames.has(VILLAGE_MAP.layers.ground));
    assert.ok(tileLayerNames.has(VILLAGE_MAP.layers.water!));
    assert.ok(tileLayerNames.has("fence"), "the authored Hub fence is available for collision setup");
    assert.ok(VILLAGE_MAP.layers.collision?.includes("summer_cliff"));
    for (const name of [VILLAGE_MAP.layers.water!, "summer_cliff", "fence"]) {
        const layer = tileLayers.find((entry: { name: string }) => entry.name === name);
        assert.ok(layer?.data.length === raw.width * raw.height && layer.data.some((gid: number) => gid > 0), `${name} has collision tiles for the trial`);
    }
    const spawnColumn = Math.floor(VILLAGE_MAP.spawn!.x / raw.tilewidth);
    const spawnRow = Math.floor(VILLAGE_MAP.spawn!.y / raw.tileheight);
    for (const name of [VILLAGE_MAP.layers.water!, "summer_cliff", "fence"]) {
        const layer = tileLayers.find((entry: { name: string }) => entry.name === name);
        assert.equal(layer.data[spawnRow * raw.width + spawnColumn], 0, `Village spawn is clear of ${name}`);
    }
    for (const tileset of VILLAGE_MAP.tilesets) {
        assert.ok(raw.tilesets.some((entry: { name: string }) => entry.name === tileset.name));
        assert.ok(pack.some((group) => group.files.some((file) => file.key === tileset.assetKey)), `${tileset.assetKey} is preloaded`);
    }
});

test("Hub: export the authored map and wire every tile/object layer and tileset to runtime", () => {
    type TileObject = { id?: number; gid?: number };
    type Tileset = { name: string; firstgid: number; tilecount: number; tileheight: number };
    type MapLayer = { id: number; name: string; type: string; objects?: TileObject[]; data?: number[] };
    type AssetFile = {
        key: string; type: string; url?: string;
        frameConfig?: { frameWidth: number; frameHeight: number };
    };
    const hubBytes = readFileSync("public/assets/images/levels/world/hub.json");
    const sourceBytes = readFileSync("public/assets/images/levels/world/hub.tmj");
    const exportText = hubBytes.toString("utf8").replace(/[ \t]+$/gm, "");
    const authoredText = sourceBytes.toString("utf8").replace(/[ \t]+$/gm, "");
    assert.ok(exportText === authoredText, "runtime hub.json exports authored hub.tmj data (ignoring trailing whitespace)");
    const hub = JSON.parse(hubBytes.toString("utf8")) as {
        width: number; height: number; tilewidth: number; tileheight: number;
        nextlayerid: number; nextobjectid: number; tilesets: Tileset[]; layers: MapLayer[];
    };
    const pack = JSON.parse(readFileSync("public/assets/data/assets.json", "utf8")) as {
        path: string; files: AssetFile[];
    }[];
    const assets = pack.flatMap((group) => group.files.map((file) => ({ ...file, path: group.path })));
    assert.equal(hub.width, 70, "keep the authored Hub map width");
    assert.equal(hub.height, 47, "keep the authored Hub map height");
    const layerIds = hub.layers.map((layer) => layer.id);
    const objectIds = hub.layers.flatMap((layer) => layer.objects?.map((object) => object.id).filter((id): id is number => id != null) ?? []);
    assert.equal(new Set(layerIds).size, layerIds.length, "Tiled layer IDs stay unique");
    assert.equal(new Set(objectIds).size, objectIds.length, "Tiled object IDs stay unique");
    assert.equal(hub.nextlayerid, Math.max(...layerIds) + 1);
    assert.equal(hub.nextobjectid, Math.max(...objectIds) + 1);

    const tilesetNames = hub.tilesets.map((tileset) => tileset.name).sort();
    assert.deepEqual(tilesetNames, VILLAGE_MAP.tilesets.map((tileset) => tileset.name).sort(), "all authored tilesets are attached to a preloaded runtime texture");
    for (const tileset of VILLAGE_MAP.tilesets) {
        const asset = assets.find((entry) => entry.key === tileset.assetKey);
        assert.ok(asset, `${tileset.name} has a preloaded texture key ${tileset.assetKey}`);
        assert.ok(asset.url && existsSync(`public/${asset.path}/${asset.url}`), `${tileset.name} source image exists`);
    }
    for (const [key, frameWidth, frameHeight] of [
        ["STONES", 32, 16], ["DOOR_MINE", 32, 32], ["WOOD_MOSS", 32, 32], ["BARREL", 32, 32],
    ] as const) {
        const asset = assets.find((entry) => entry.key === key);
        assert.equal(asset?.type, "spritesheet", `${key} exposes tile-object frames`);
        assert.deepEqual(asset?.frameConfig, { frameWidth, frameHeight }, `${key} frame size matches its authored Tiled tileset`);
    }

    const tileLayers = hub.layers.filter((layer) => layer.type === "tilelayer");
    assert.equal(tileLayers.length, 15, "retain every authored Hub tile layer");
    for (const layer of tileLayers) {
        assert.equal(layer.data?.length, hub.width * hub.height, `${layer.name} keeps a complete tile grid`);
        for (const rawGid of layer.data ?? []) {
            if (rawGid === 0) continue;
            const gid = rawGid & 0x1fffffff;
            assert.ok(hub.tilesets.some((tileset) => gid >= tileset.firstgid && gid < tileset.firstgid + tileset.tilecount), `${layer.name} GID ${gid} resolves to a tileset`);
        }
    }
    const tileLayerByName = new Map(tileLayers.map((layer) => [layer.name, layer]));
    for (const name of ["grass_decoration1", "props", "fence", "stair_overlay"]) {
        assert.ok(tileLayerByName.get(name)?.data?.some((gid) => gid > 0), `authored ${name} tiles render in Hub`);
    }
    assert.ok(tileLayerByName.get("road")?.data?.some((gid) => gid > 0), "keep the authored road markings");
    assert.ok(tileLayerByName.get("path")?.data?.some((gid) => gid > 0), "keep the authored path markings");
    assert.ok(tileLayerByName.get("bridge")?.data?.some((gid) => gid > 0), "keep the authored bridge crossing");
    const bridgeTileset = hub.tilesets.find((tileset) => tileset.name === "bridge");
    assert.ok(bridgeTileset, "Hub has its authored bridge tileset");
    assert.equal(
        VILLAGE_MAP.tilesets.find((tileset) => tileset.name === "bridge")?.tileOffset?.y,
        bridgeTileset.tileheight - hub.tileheight,
        "Phaser offsets the oversized bridge up by the difference between tile and map cell heights"
    );

    const objectLayers = hub.layers.filter((layer) => layer.type === "objectgroup");
    const groups = new Map(objectLayers.map((layer) => [layer.name, layer]));
    const configuredGroups = new Set(VILLAGE_MAP.objectLayers ?? []);
    assert.equal(configuredGroups.size, VILLAGE_MAP.objectLayers?.length, "Hub object layers are configured only once");
    assert.deepEqual([...configuredGroups].sort(), [...groups.keys()].sort(), "all authored object groups are wired into the runtime loader");
    for (const animation of VILLAGE_MAP.animations ?? []) {
        assert.ok(groups.has(animation.layer), `animated object group ${animation.layer} exists in Hub`);
        assert.ok(configuredGroups.has(animation.layer), `animated object group ${animation.layer} is loaded`);
    }
    const requiredGroups = [
        "blacksmith_house", "house", "house2", "wooden_bench", "street_lamp", "street_lamp_2",
        "village_sign", "playground_slide", "swing", "seesaw", "notice_boards", "water_fountain",
        "cotton_candy_cart", "well", "ice_cream_cart", "tent", "stones", "door_mine", "wood_moss",
        "barrel", "dark_bushes_tree", "dark_bushes_tree_flower1", "dark_bushes_tree_fruit_red",
        "bushes_tree_flower1", "bushes_tree_fruit_red", "deer_zone", "sheep_zone",
    ];
    for (const name of requiredGroups) {
        assert.ok(groups.get(name)?.objects?.length, `Hub contains authored decor layer ${name}`);
        assert.ok(configuredGroups.has(name), `${name} is loaded by VILLAGE_MAP`);
    }
    for (const layer of objectLayers) {
        for (const object of layer.objects ?? []) {
            if (object.gid == null) continue;
            const gid = object.gid & 0x1fffffff;
            assert.ok(hub.tilesets.some((tileset) => gid >= tileset.firstgid && gid < tileset.firstgid + tileset.tilecount), `${layer.name} object GID ${gid} resolves to a tileset`);
        }
    }
});

test("map integration: authored shadows and cloud tiles keep valid preloaded atlas data", () => {
    const pack = JSON.parse(readFileSync("public/assets/data/assets.json", "utf8")) as {
        path: string; files: { key: string; type: string; url?: string; frameConfig?: { frameWidth: number; frameHeight: number } }[];
    }[];
    const assets = pack.flatMap((group) => group.files.map((file) => ({ ...file, path: group.path })));
    const clouds = assets.filter((file) => file.key === "CLOUDS");
    // The incoming image and the PR's spritesheet must never race for the same cache key.
    assert.equal(clouds.length, 1);
    assert.equal(clouds[0].type, "spritesheet");
    assert.deepEqual(clouds[0].frameConfig, { frameWidth: 48, frameHeight: 32 });
    const png = readFileSync(`public/${clouds[0].path}/${clouds[0].url}`);
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
    const mapFiles = [
        { path: "world/hub.json", definition: VILLAGE_MAP },
        { path: "world/hub.tmj", definition: VILLAGE_MAP },
        { path: "world/system_map.json", definition: VILLAGE_MAP },
        { path: "farm/barn.json", definition: FARM_MAP },
    ] as const;
    for (const { path, definition } of mapFiles) {
        const raw = JSON.parse(readFileSync(`public/assets/images/levels/${path}`, "utf8"));
        const shadow = raw.layers.find((layer: { name: string }) => layer.name === "shadow");
        assert.ok(shadow?.data.some((index: number) => index > 0));
        assert.equal(shadow.data.length, raw.width * raw.height);
        assert.ok(definition.tilesets.some((tileset) => tileset.name === "shadow" && assets.some((asset) => asset.key === tileset.assetKey)));
        for (const layer of raw.layers.filter((layer: { name: string }) => isCloudLayer(layer.name))) {
            const tileset = raw.tilesets.find((tileset: { name: string }) => isCloudLayer(tileset.name));
            assert.ok(definition.tilesets.some((entry) => entry.name === tileset.name && entry.assetKey === "CLOUDS"));
            assert.equal(tileset.imagewidth, width); assert.equal(tileset.imageheight, height);
            assert.equal(tileset.tilecount, Math.floor(width / tileset.tilewidth) * Math.floor(height / tileset.tileheight));
            const indices = layer.data.filter((index: number) => index > 0);
            assert.ok(indices.length > 0);
            for (const index of indices) assert.ok(isCloudTile(index, [{ ...tileset, total: tileset.tilecount }]));
        }
    }
});
