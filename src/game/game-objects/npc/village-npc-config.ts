import Phaser from "phaser";
import { ASSET_KEYS, VILLAGE_NPC_ANIMATION_KEYS as ANIM } from "@/game/common/assets";
import type { Position } from "@/game/common/types";
import type { WanderingNpcConfig } from "./wandering-npc";

function buildingFronts(map: Phaser.Tilemaps.Tilemap, layerName: string): Position[] {
    return (map.getObjectLayer(layerName)?.objects ?? []).flatMap((object) => {
        if (object.visible === false || typeof object.x !== "number" || typeof object.y !== "number") return [];
        return [{ x: object.x + (object.width ?? 0) / 2, y: object.y }];
    });
}

function buildingFront(map: Phaser.Tilemaps.Tilemap, layerName: string): Position | null {
    return buildingFronts(map, layerName)[0] ?? null;
}

function houseFrontNearBlacksmith(map: Phaser.Tilemaps.Tilemap, blacksmith: Position | null): Position | null {
    const houses = ["house", "house1", "house2"].flatMap((layerName) => buildingFronts(map, layerName));
    if (!houses.length) return null;
    if (!blacksmith) return houses[0];
    return houses.reduce((nearest, candidate) =>
        Math.hypot(candidate.x - blacksmith.x, candidate.y - blacksmith.y) <
        Math.hypot(nearest.x - blacksmith.x, nearest.y - blacksmith.y)
            ? candidate
            : nearest
    );
}

function offset(anchor: Position, x: number, y: number): Position {
    return { x: anchor.x + x, y: anchor.y + y };
}

/** Retained for future use; this NPC is intentionally not spawned in the Village. */
export function createJoshVillageNpcConfig(school: Position): WanderingNpcConfig {
    return {
        name: "Josh",
        assetKey: ASSET_KEYS.JOSH_IDLE,
        position: offset(school, -28, 30),
        route: [
            offset(school, -12, 30),
            offset(school, -12, 46),
            offset(school, -28, 46),
            offset(school, -28, 30),
        ],
        animations: {
            idle: {
                down: ANIM.JOSH.IDLE_DOWN,
                up: ANIM.JOSH.IDLE_UP,
                right: ANIM.JOSH.IDLE_SIDE,
                left: ANIM.JOSH.IDLE_SIDE,
            },
            walk: {
                down: ANIM.JOSH.WALK_DOWN,
                up: ANIM.JOSH.WALK_UP,
                right: ANIM.JOSH.WALK_SIDE,
                left: ANIM.JOSH.WALK_SIDE,
            },
        },
        speed: 23,
        mirrorLeft: true,
        initialPauseMs: 6_000,
        waypointPauseMs: [10_000, 12_000, 10_000, 14_000],
    };
}

/** Positions residents from the authored Tiled building objects, not screen pixels. */
export function createVillageNpcConfigs(map: Phaser.Tilemaps.Tilemap): WanderingNpcConfig[] {
    const school = buildingFront(map, "school");
    const blacksmithHouse = buildingFront(map, "blacksmith_house") ?? buildingFront(map, "blacksmith2");
    const manuHouseFront = houseFrontNearBlacksmith(map, blacksmithHouse);
    const manuPost = manuHouseFront ?? (school ? offset(school, 48, 46) : null);
    const residents: WanderingNpcConfig[] = [];

    // Prefer Alaric's authored shop-front post; fall back to the school plaza
    // if a future Village-trial layout omits the blacksmith building.
    const alaricPost = blacksmithHouse ?? (school ? offset(school, 0, 48) : null);
    if (alaricPost) {
        const { x, y } = alaricPost;
        const route = blacksmithHouse
            ? [
                offset(blacksmithHouse, 10, 0),
                offset(blacksmithHouse, 10, 12),
                offset(blacksmithHouse, -22, 12),
                offset(blacksmithHouse, -22, 0),
                { x, y },
            ]
            : [
                offset(alaricPost, 8, 0),
                offset(alaricPost, 8, 4),
                offset(alaricPost, -8, 4),
                offset(alaricPost, -8, 0),
                { x, y },
            ];
        residents.push({
            name: "Alaric",
            assetKey: ASSET_KEYS.BLACKSMITH_IDLE,
            position: { x, y },
            route,
            animations: {
                idle: {
                    down: ANIM.BLACKSMITH.IDLE_DOWN,
                    up: ANIM.BLACKSMITH.IDLE_UP,
                    right: ANIM.BLACKSMITH.IDLE_RIGHT,
                    left: ANIM.BLACKSMITH.IDLE_LEFT,
                },
                walk: {
                    down: ANIM.BLACKSMITH.WALK_DOWN,
                    up: ANIM.BLACKSMITH.WALK_UP,
                    right: ANIM.BLACKSMITH.WALK_RIGHT,
                    left: ANIM.BLACKSMITH.WALK_LEFT,
                },
            },
            speed: 24,
            initialPauseMs: 8_000,
            waypointPauseMs: [10_000, 14_000, 12_000, 16_000, 11_000],
        });
    }

    if (school) {
        residents.push({
            name: "Alex",
            assetKey: ASSET_KEYS.ALEX_IDLE,
            position: offset(school, -48, 32),
            // Alex takes a relaxed four-point stroll along the left path:
            // two longer sides with a short turn at each end.
            route: [
                offset(school, -18, 32),
                offset(school, -18, 46),
                offset(school, -48, 46),
                offset(school, -48, 32),
            ],
            animations: {
                idle: {
                    down: ANIM.ALEX.IDLE_DOWN,
                    up: ANIM.ALEX.IDLE_UP,
                    right: ANIM.ALEX.IDLE_SIDE,
                    left: ANIM.ALEX.IDLE_SIDE,
                },
                walk: {
                    down: ANIM.ALEX.WALK_DOWN,
                    up: ANIM.ALEX.WALK_UP,
                    right: ANIM.ALEX.WALK_SIDE,
                    left: ANIM.ALEX.WALK_SIDE,
                },
            },
            speed: 22,
            mirrorLeft: true,
            initialPauseMs: 7_000,
            waypointPauseMs: [10_000, 14_000, 11_000, 15_000],
        });
    }

    if (manuPost) {
        residents.push({
            name: "Manu",
            assetKey: ASSET_KEYS.MANU_IDLE,
            position: manuPost,
            // Manu idles and strolls on the frontage of the house nearest the blacksmith.
            route: [
                offset(manuPost, 10, 0),
                offset(manuPost, 10, 12),
                offset(manuPost, -22, 12),
                offset(manuPost, -22, 0),
                manuPost,
            ],
            animations: {
                idle: {
                    down: ANIM.MANU.IDLE_DOWN,
                    up: ANIM.MANU.IDLE_UP,
                    right: ANIM.MANU.IDLE_SIDE,
                    left: ANIM.MANU.IDLE_SIDE,
                },
                walk: {
                    down: ANIM.MANU.WALK_DOWN,
                    up: ANIM.MANU.WALK_UP,
                    right: ANIM.MANU.WALK_SIDE,
                    left: ANIM.MANU.WALK_SIDE,
                },
            },
            speed: 19,
            mirrorLeft: true,
            initialPauseMs: 9_000,
            waypointPauseMs: [14_000, 10_000, 12_000, 16_000, 14_000],
        });
    }

    return residents;
}
