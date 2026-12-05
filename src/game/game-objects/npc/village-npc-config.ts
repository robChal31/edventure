import Phaser from "phaser";
import { ASSET_KEYS, VILLAGE_NPC_ANIMATION_KEYS as ANIM } from "@/game/common/assets";
import type { Position } from "@/game/common/types";
import type { WanderingNpcConfig } from "./wandering-npc";

function buildingFront(map: Phaser.Tilemaps.Tilemap, layerName: string): Position | null {
    const object = map.getObjectLayer(layerName)?.objects.find((candidate) => candidate.visible !== false);
    if (!object || typeof object.x !== "number" || typeof object.y !== "number") return null;
    return { x: object.x + (object.width ?? 0) / 2, y: object.y };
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
        initialPauseMs: 1_100,
    };
}

/** Positions residents from the authored Tiled building objects, not screen pixels. */
export function createVillageNpcConfigs(map: Phaser.Tilemaps.Tilemap): WanderingNpcConfig[] {
    const school = buildingFront(map, "school");
    const blacksmithHouse = buildingFront(map, "blacksmith2");
    const residents: WanderingNpcConfig[] = [];

    // The temporary hub map has no blacksmith object. Keep Alaric in the
    // Village trial by giving him a small school-plaza patrol until the shop
    // returns; when the authored shop exists, retain his usual shop-front route.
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
            initialPauseMs: 5_500,
            waypointPauseMs: [7_500, 9_000, 8_000, 10_000, 8_500],
        });
    }

    if (school) {
        residents.push(
            {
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
                initialPauseMs: 5_000,
                waypointPauseMs: [7_000, 9_000, 6_000, 10_000],
            },
            {
                name: "Manu",
                assetKey: ASSET_KEYS.MANU_IDLE,
                position: offset(school, 48, 46),
                // Manu follows a distinct stepped route on the right, turning
                // toward the entrance before heading back along the path.
                route: [
                    offset(school, 18, 46),
                    offset(school, 18, 30),
                    offset(school, 34, 30),
                    offset(school, 34, 38),
                    offset(school, 48, 38),
                    offset(school, 48, 46),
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
                initialPauseMs: 8_000,
                waypointPauseMs: [10_000, 6_500, 8_500, 7_000, 10_500, 12_000],
            },
        );
    }

    return residents;
}
