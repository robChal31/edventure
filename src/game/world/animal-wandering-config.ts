import type Phaser from "phaser";
import { WORLD_CONFIG } from "../config/world-config";
import type { Facing, Position } from "../common/types";
import type { NpcDirectionalAnimations, WanderingNpcConfig } from "../game-objects/npc/wandering-npc";
import { DEER_ANIMATIONS, SHEEP_ANIMATIONS, type AnimalAnimationSet } from "./animal-animations";

type ZoneBounds = {
    vertices: Position[];
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    isPolygon: boolean;
};

type TiledZoneObject = {
    visible?: unknown;
    x?: unknown;
    y?: unknown;
    width?: unknown;
    height?: unknown;
    rotation?: unknown;
    polygon?: unknown;
};

const DEER_ZONE = "deer_zone";
const SHEEP_ZONE = "sheep_zone";
const SPRITE_HALF_SIZE = 16;
const POLYGON_GRID_STEP = 16;
const ROUTE_SAMPLE_STEP = 4;
const ANIMAL_MIN_WAYPOINT_IDLE_MS = 8_000;
const ANIMAL_IDLE_VARIATION_MS = [0, 1_500, 3_000, 500, 2_500] as const;

function randomIndex(length: number, random: () => number): number {
    const value = random();
    const normalized = Number.isFinite(value) ? Math.max(0, Math.min(0.999999999, value)) : 0.5;
    return Math.floor(normalized * length);
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

function polygonArea(vertices: readonly Position[]): number {
    return vertices.reduce((area, point, index) => {
        const next = vertices[(index + 1) % vertices.length];
        return area + point.x * next.y - next.x * point.y;
    }, 0) / 2;
}

function makeZone(vertices: Position[], isPolygon: boolean): ZoneBounds | null {
    if (vertices.length < 3 || vertices.some(({ x, y }) => !Number.isFinite(x + y))) return null;
    if (Math.abs(polygonArea(vertices)) < 0.001) return null;
    return {
        vertices,
        minX: Math.min(...vertices.map(({ x }) => x)),
        minY: Math.min(...vertices.map(({ y }) => y)),
        maxX: Math.max(...vertices.map(({ x }) => x)),
        maxY: Math.max(...vertices.map(({ y }) => y)),
        isPolygon,
    };
}

function rotatePoint(point: Position, origin: Position, radians: number): Position {
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    return {
        x: origin.x + point.x * cosine - point.y * sine,
        y: origin.y + point.x * sine + point.y * cosine,
    };
}

/** Tiled polygon vertices are relative to the object origin; size comes from the vertices. */
function zoneFromObject(object: TiledZoneObject): ZoneBounds | null {
    if (object.visible === false || !isFiniteNumber(object.x) || !isFiniteNumber(object.y)) return null;

    const origin = { x: object.x, y: object.y };
    const rotation = isFiniteNumber(object.rotation) ? object.rotation * Math.PI / 180 : 0;
    if (Array.isArray(object.polygon) && object.polygon.length >= 3) {
        const vertices: Position[] = [];
        for (const rawPoint of object.polygon) {
            if (!rawPoint || typeof rawPoint !== "object") return null;
            const point = rawPoint as { x?: unknown; y?: unknown };
            if (!isFiniteNumber(point.x) || !isFiniteNumber(point.y)) return null;
            vertices.push(rotatePoint({ x: point.x, y: point.y }, origin, rotation));
        }
        const polygonZone = makeZone(vertices, true);
        if (polygonZone) return polygonZone;
    }

    // Keep rectangle zones supported for authored maps that have not been polygonized.
    if (!isFiniteNumber(object.width) || !isFiniteNumber(object.height) || object.width <= 0 || object.height <= 0) return null;
    const vertices = [
        { x: 0, y: 0 },
        { x: object.width, y: 0 },
        { x: object.width, y: object.height },
        { x: 0, y: object.height },
    ].map((point) => rotatePoint(point, origin, rotation));
    return makeZone(vertices, false);
}

function zoneBounds(map: Phaser.Tilemaps.Tilemap, layerName: string): ZoneBounds[] {
    const objects = map.getObjectLayer(layerName)?.objects ?? [];
    return objects.flatMap((object) => {
        const zone = zoneFromObject(object as unknown as TiledZoneObject);
        return zone ? [zone] : [];
    });
}

function pointToSegmentDistance(point: Position, start: Position, end: Position): number {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return Math.hypot(point.x - start.x, point.y - start.y);
    const projection = Math.max(0, Math.min(1,
        ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared
    ));
    return Math.hypot(point.x - (start.x + projection * dx), point.y - (start.y + projection * dy));
}

function isInsidePolygon(point: Position, vertices: readonly Position[]): boolean {
    let inside = false;
    for (let index = 0, previous = vertices.length - 1; index < vertices.length; previous = index, index += 1) {
        const start = vertices[previous];
        const end = vertices[index];
        if (pointToSegmentDistance(point, start, end) < 0.0001) return true;
        const crosses = (start.y > point.y) !== (end.y > point.y) &&
            point.x < (end.x - start.x) * (point.y - start.y) / (end.y - start.y) + start.x;
        if (crosses) inside = !inside;
    }
    return inside;
}

function distanceToPolygonEdge(point: Position, vertices: readonly Position[]): number {
    let nearest = Number.POSITIVE_INFINITY;
    for (let index = 0; index < vertices.length; index += 1) {
        nearest = Math.min(nearest, pointToSegmentDistance(point, vertices[index], vertices[(index + 1) % vertices.length]));
    }
    return nearest;
}

function hasClearance(point: Position, zone: ZoneBounds, clearance: number): boolean {
    return isInsidePolygon(point, zone.vertices) && distanceToPolygonEdge(point, zone.vertices) >= clearance - 0.001;
}

function segmentHasClearance(start: Position, end: Position, zone: ZoneBounds, clearance: number): boolean {
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    const steps = Math.max(1, Math.ceil(length / ROUTE_SAMPLE_STEP));
    for (let step = 0; step <= steps; step += 1) {
        const amount = step / steps;
        if (!hasClearance({
            x: start.x + (end.x - start.x) * amount,
            y: start.y + (end.y - start.y) * amount,
        }, zone, clearance)) return false;
    }
    return true;
}

function bestInteriorPoint(zone: ZoneBounds): Position | null {
    let bestPoint: Position | null = null;
    let bestClearance = -1;
    for (let y = zone.minY; y <= zone.maxY; y += ROUTE_SAMPLE_STEP) {
        for (let x = zone.minX; x <= zone.maxX; x += ROUTE_SAMPLE_STEP) {
            const point = { x, y };
            if (!isInsidePolygon(point, zone.vertices)) continue;
            const clearance = distanceToPolygonEdge(point, zone.vertices);
            if (clearance > bestClearance) {
                bestPoint = point;
                bestClearance = clearance;
            }
        }
    }
    return bestPoint;
}

function simplifyClosedAxisAlignedPath(closedPath: readonly Position[]): Position[] {
    const distinctNeighbors = closedPath.filter((point, index) => {
        if (index === 0) return true;
        const previous = closedPath[index - 1];
        return point.x !== previous.x || point.y !== previous.y;
    });
    const path = distinctNeighbors.length > 1 &&
        distinctNeighbors[0].x === distinctNeighbors[distinctNeighbors.length - 1].x &&
        distinctNeighbors[0].y === distinctNeighbors[distinctNeighbors.length - 1].y
        ? distinctNeighbors.slice(0, -1)
        : distinctNeighbors;
    if (path.length <= 2) return [...path];

    const simplified: Position[] = [];
    for (let index = 0; index < path.length; index += 1) {
        const previous = path[(index - 1 + path.length) % path.length];
        const current = path[index];
        const next = path[(index + 1) % path.length];
        const firstX = current.x - previous.x;
        const firstY = current.y - previous.y;
        const secondX = next.x - current.x;
        const secondY = next.y - current.y;
        const cross = firstX * secondY - firstY * secondX;
        const continuesForward = firstX * secondX + firstY * secondY > 0;
        if (Math.abs(cross) > 0.001 || !continuesForward) simplified.push(current);
    }
    return simplified.length >= 2 ? simplified : [...path];
}

function routeInPolygon(zone: ZoneBounds, lane: number, random: () => number): Position[] {
    // A circular clearance of sqrt(2)×half-size keeps every corner of the 32px
    // sprite inside slanted edges; the lane offset separates animals in one zone.
    const clearance = SPRITE_HALF_SIZE * (zone.isPolygon ? Math.SQRT2 : 1) + lane * 2;
    const columns = Math.floor((zone.maxX - zone.minX - clearance * 2) / POLYGON_GRID_STEP) + 1;
    const rows = Math.floor((zone.maxY - zone.minY - clearance * 2) / POLYGON_GRID_STEP) + 1;
    if (columns <= 0 || rows <= 0) {
        const point = bestInteriorPoint(zone);
        return point ? [{ x: point.x * WORLD_CONFIG.scale, y: point.y * WORLD_CONFIG.scale }] : [];
    }

    const candidates = new Map<string, Position>();
    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            const point = {
                x: zone.minX + clearance + column * POLYGON_GRID_STEP,
                y: zone.minY + clearance + row * POLYGON_GRID_STEP,
            };
            if (hasClearance(point, zone, clearance)) candidates.set(`${row},${column}`, point);
        }
    }

    const neighbors = new Map<string, string[]>([...candidates.keys()].map((key) => [key, []]));
    candidates.forEach((point, key) => {
        const [row, column] = key.split(",").map(Number);
        for (const [rowStep, columnStep] of [[0, 1], [1, 0]] as const) {
            const nextKey = `${row + rowStep},${column + columnStep}`;
            const next = candidates.get(nextKey);
            if (!next || !segmentHasClearance(point, next, zone, clearance)) continue;
            neighbors.get(key)?.push(nextKey);
            neighbors.get(nextKey)?.push(key);
        }
    });

    let largestComponent: string[] = [];
    const visited = new Set<string>();
    for (const key of candidates.keys()) {
        if (visited.has(key)) continue;
        const component: string[] = [];
        const queue = [key];
        visited.add(key);
        for (let cursor = 0; cursor < queue.length; cursor += 1) {
            const current = queue[cursor];
            component.push(current);
            for (const next of neighbors.get(current) ?? []) {
                if (visited.has(next)) continue;
                visited.add(next);
                queue.push(next);
            }
        }
        if (component.length > largestComponent.length) largestComponent = component;
    }

    if (!largestComponent.length) {
        const point = bestInteriorPoint(zone);
        return point ? [{ x: point.x * WORLD_CONFIG.scale, y: point.y * WORLD_CONFIG.scale }] : [];
    }

    const componentKeys = new Set(largestComponent);
    const breadthFirst = (start: string) => {
        const distances = new Map([[start, 0]]);
        const previous = new Map<string, string>();
        const queue = [start];
        for (let cursor = 0; cursor < queue.length; cursor += 1) {
            const current = queue[cursor];
            for (const next of neighbors.get(current) ?? []) {
                if (!componentKeys.has(next) || distances.has(next)) continue;
                distances.set(next, distances.get(current)! + 1);
                previous.set(next, current);
                queue.push(next);
            }
        }
        return { distances, previous };
    };

    // Pick widely separated safe points, then randomize their visiting order.
    // Paths between them are built from adjacent grid nodes, so they cannot
    // cross outside a concave polygon or cut through its corners.
    const targetCount = Math.min(8, largestComponent.length);
    const selected = [largestComponent[randomIndex(largestComponent.length, random)]];
    while (selected.length < targetCount) {
        const selectedPoints = selected.map((key) => candidates.get(key)!);
        const remaining = largestComponent.filter((key) => !selected.includes(key)).map((key) => ({
            key,
            separation: Math.min(...selectedPoints.map((point) => {
                const candidate = candidates.get(key)!;
                return Math.hypot(candidate.x - point.x, candidate.y - point.y);
            })),
        })).sort((left, right) => right.separation - left.separation);
        const variedPool = remaining.slice(0, Math.max(1, Math.ceil(remaining.length / 3)));
        selected.push(variedPool[randomIndex(variedPool.length, random)].key);
    }

    const visits = selected.slice(1);
    for (let index = visits.length - 1; index > 0; index -= 1) {
        const otherIndex = randomIndex(index + 1, random);
        [visits[index], visits[otherIndex]] = [visits[otherIndex], visits[index]];
    }
    const sequence = [selected[0], ...visits, selected[0]];
    const closedPathKeys = [sequence[0]];
    for (let index = 1; index < sequence.length; index += 1) {
        const start = sequence[index - 1];
        const destination = sequence[index];
        const { distances, previous } = breadthFirst(start);
        if (!distances.has(destination)) continue;
        const segment = [destination];
        while (segment[segment.length - 1] !== start) {
            const prior = previous.get(segment[segment.length - 1]);
            if (!prior) break;
            segment.push(prior);
        }
        closedPathKeys.push(...segment.reverse().slice(1));
    }

    const closedPath = closedPathKeys.map((key) => candidates.get(key)!);
    const route = simplifyClosedAxisAlignedPath(closedPath);
    return route.map(({ x, y }) => ({ x: x * WORLD_CONFIG.scale, y: y * WORLD_CONFIG.scale }));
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
    speed: number,
    random: () => number
): WanderingNpcConfig[] {
    const configs: WanderingNpcConfig[] = [];
    let animalNumber = 0;

    zones.forEach((zone) => {
        variants.forEach((variant, variantIndex) => {
            // Each polygon/rectangle zone gets the configured animal variants.
            // Lane offsets keep their sprite-sized patrols distinct.
            let route = routeInPolygon(zone, variantIndex, random);
            if (!route.length) return;
            if (variantIndex % 2 === 1 && route.length > 2) {
                route = [route[0], ...route.slice(1).reverse()];
            }
            const startAt = variantIndex % route.length;
            route = [...route.slice(startAt), ...route.slice(0, startAt)];

            const number = ++animalNumber;
            const waypointPauseMs = route.map((point, waypointIndex) => {
                const next = route[(waypointIndex + 1) % route.length];
                const nextLegMs = Math.hypot(next.x - point.x, next.y - point.y) / speed * 1_000;
                const variation = ANIMAL_IDLE_VARIATION_MS[(waypointIndex + number) % ANIMAL_IDLE_VARIATION_MS.length];
                // Every leg gets a full grazing/looking-around pause at least twice as long as its walk.
                return Math.max(ANIMAL_MIN_WAYPOINT_IDLE_MS + variation, Math.ceil(nextLegMs * 2));
            });
            configs.push({
                name: `${label} ${number}`,
                assetKey: variant.texture,
                position: route[0],
                route,
                animations: animalAnimations(variant),
                speed,
                mirrorRight: true,
                initialPauseMs: 500 + number * 375,
                waypointPauseMs,
            });
        });
    });

    return configs;
}

/** Uses polygon vertices when present and falls back to rectangle bounds for legacy zones. */
export function createAnimalWanderingConfigs(
    map: Phaser.Tilemaps.Tilemap,
    random: () => number = Math.random
): WanderingNpcConfig[] {
    const deerZones = zoneBounds(map, DEER_ZONE);
    const sheepZones = zoneBounds(map, SHEEP_ZONE);
    const deerCount = randomIndex(3, random) + 1;
    const deerZone = deerZones.length
        ? [deerZones[randomIndex(deerZones.length, random)]]
        : [];
    const deerVariants = [DEER_ANIMATIONS[0], DEER_ANIMATIONS[1], DEER_ANIMATIONS[0]] as const;

    return [
        ...createAnimalsInZones(deerZone, deerVariants.slice(0, deerCount), "Deer", 18, random),
        ...createAnimalsInZones(sheepZones, SHEEP_ANIMATIONS, "Sheep", 14, random),
    ];
}
