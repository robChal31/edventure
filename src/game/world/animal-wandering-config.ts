import type Phaser from "phaser";
import { WORLD_CONFIG } from "../config/world-config";
import type { Facing, Position } from "../common/types";
import type { NpcDirectionalAnimations, WanderingNpcConfig } from "../game-objects/npc/wandering-npc";
import { DEER_ANIMATIONS, SHEEP_ANIMATIONS, type AnimalAnimationSet } from "./animal-animations";

type ZoneBounds = { x: number; y: number; width: number; height: number };

const DEER_ZONE = "deer_zone";
const SHEEP_ZONE = "sheep_zone";
const SPRITE_HALF_SIZE = 16;

function zoneBounds(map: Phaser.Tilemaps.Tilemap, layerName: string): ZoneBounds[] {
    const objects = map.getObjectLayer(layerName)?.objects ?? [];
    return objects.flatMap((object) => {
        const { x, y, width, height } = object;
        if (
            object.visible === false ||
            typeof x !== "number" || typeof y !== "number" ||
            typeof width !== "number" || typeof height !== "number" ||
            !Number.isFinite(x + y + width + height) || width <= 0 || height <= 0
        ) return [];
        return [{ x, y, width, height }];
    });
}

/**
 * Make an axis-aligned loop inside a Tiled zone. The 16px minimum inset keeps
 * the full 32px animal frame within the authored rectangle; additional inset
 * gives animals in the same enclosure slightly different loops.
 */
function routeInZone(zone: ZoneBounds, lane: number): Position[] {
    const inset = SPRITE_HALF_SIZE + lane * 2;
    const left = zone.x + Math.min(inset, zone.width / 2);
    const right = zone.x + zone.width - Math.min(inset, zone.width / 2);
    const top = zone.y + Math.min(inset, zone.height / 2);
    const bottom = zone.y + zone.height - Math.min(inset, zone.height / 2);

    const toWorld = (x: number, y: number): Position => ({
        x: x * WORLD_CONFIG.scale,
        y: y * WORLD_CONFIG.scale,
    });

    if (right - left < 1 && bottom - top < 1) return [toWorld((left + right) / 2, (top + bottom) / 2)];
    if (bottom - top < 1) return [toWorld(left, (top + bottom) / 2), toWorld(right, (top + bottom) / 2)];
    if (right - left < 1) return [toWorld((left + right) / 2, top), toWorld((left + right) / 2, bottom)];
    return [
        toWorld(left, top),
        toWorld(right, top),
        toWorld(right, bottom),
        toWorld(left, bottom),
    ];
}

function forNpc(
    animationSet: AnimalAnimationSet,
    state: "idle" | "walk"
): NpcDirectionalAnimations["idle"] {
    const directional = animationSet[state];
    const mapFacing: Record<Facing, keyof typeof directional> = {
        up: "back",
        down: "front",
        left: "side",
        right: "side",
    };
    return {
        up: directional[mapFacing.up],
        down: directional[mapFacing.down],
        left: directional[mapFacing.left],
        right: directional[mapFacing.right],
    };
}

function animalAnimations(animationSet: AnimalAnimationSet): NpcDirectionalAnimations {
    return {
        idle: forNpc(animationSet, "idle"),
        walk: forNpc(animationSet, "walk"),
    };
}

function createAnimalsInZones(
    zones: readonly ZoneBounds[],
    variants: readonly AnimalAnimationSet[],
    label: string,
    speed: number
): WanderingNpcConfig[] {
    const configs: WanderingNpcConfig[] = [];
    let animalNumber = 0;

    zones.forEach((zone) => {
        variants.forEach((variant, variantIndex) => {
            // Each deer clearing gets both sex variants; the sheep enclosure gets
            // one of every sheet variant. Lane offsets keep their loops distinct.
            let route = routeInZone(zone, variantIndex);
            if (variantIndex % 2 === 1 && route.length > 2) {
                route = [route[0], ...route.slice(1).reverse()];
            }
            const startAt = variantIndex % route.length;
            route = [...route.slice(startAt), ...route.slice(0, startAt)];

            const number = ++animalNumber;
            configs.push({
                name: `${label} ${number}`,
                assetKey: variant.texture,
                position: route[0],
                route,
                animations: animalAnimations(variant),
                speed,
                mirrorRight: true,
                initialPauseMs: 500 + number * 375,
                // Wildlife spends longer grazing/looking around than walking between stops.
                waypointPauseMs: [4_000, 6_000, 4_500, 6_500],
                showNameTag: false,
            });
        });
    });

    return configs;
}

/** Uses the authored Tiled object rectangles, so all wildlife routes stay inside each zone. */
export function createAnimalWanderingConfigs(map: Phaser.Tilemaps.Tilemap): WanderingNpcConfig[] {
    const deerZones = zoneBounds(map, DEER_ZONE);
    const sheepZones = zoneBounds(map, SHEEP_ZONE);
    const deerVariants = [DEER_ANIMATIONS[0], DEER_ANIMATIONS[1]] as const;

    return [
        ...createAnimalsInZones(deerZones, deerVariants, "Deer", 18),
        ...createAnimalsInZones(sheepZones, SHEEP_ANIMATIONS, "Sheep", 14),
    ];
}
