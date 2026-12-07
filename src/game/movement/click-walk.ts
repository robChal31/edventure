export type WalkPoint = { x: number; y: number };
export type WalkBounds = WalkPoint & { width: number; height: number };

const ARRIVAL_RADIUS = 4;
const COLLISION_PROGRESS_EPSILON = 0.5;
const BLOCKED_TIMEOUT_MS = 600;
const pointKey = ({ x, y }: WalkPoint) => `${Math.round(x * 1000)}:${Math.round(y * 1000)}`;
const distanceSquared = (a: WalkPoint, b: WalkPoint) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

type SearchNode = {
    key: string;
    point: WalkPoint;
    cost: number;
    estimate: number;
    heuristic: number;
    order: number;
};

/** Small binary min-heap for A* frontier entries, ordered by f = g + h. */
class SearchFrontier {
    #nodes: SearchNode[] = [];

    get size(): number { return this.#nodes.length; }

    push(node: SearchNode): void {
        let index = this.#nodes.length;
        this.#nodes.push(node);
        while (index > 0) {
            const parent = Math.floor((index - 1) / 2);
            if (!precedes(node, this.#nodes[parent])) break;
            this.#nodes[index] = this.#nodes[parent];
            index = parent;
        }
        this.#nodes[index] = node;
    }

    pop(): SearchNode | undefined {
        const first = this.#nodes[0];
        const last = this.#nodes.pop();
        if (!first || !last || this.#nodes.length === 0) return first;

        let index = 0;
        while (true) {
            const left = index * 2 + 1;
            const right = left + 1;
            let best = index;
            if (left < this.#nodes.length && precedes(this.#nodes[left], last)) best = left;
            if (right < this.#nodes.length && precedes(this.#nodes[right], best === index ? last : this.#nodes[best])) best = right;
            if (best === index) break;
            this.#nodes[index] = this.#nodes[best];
            index = best;
        }
        this.#nodes[index] = last;
        return first;
    }
}

function precedes(a: SearchNode, b: SearchNode): boolean {
    if (Math.abs(a.estimate - b.estimate) > 1e-9) return a.estimate < b.estimate;
    if (Math.abs(a.heuristic - b.heuristic) > 1e-9) return a.heuristic < b.heuristic;
    return a.order < b.order;
}

/** A* over walkable tile centers, with diagonal steps and strict corner blocking. */
export class ClickWalkGrid {
    readonly #points: readonly WalkPoint[];
    readonly #cells: ReadonlyMap<string, WalkPoint>;
    readonly #blockers: readonly WalkBounds[];

    constructor(points: readonly WalkPoint[], readonly stepX: number, readonly stepY = stepX, blockers: readonly WalkBounds[] = []) {
        this.#blockers = blockers.filter(bounds => [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) && bounds.width > 0 && bounds.height > 0);
        this.#points = points.filter(point => [point.x, point.y].every(Number.isFinite) && !this.#blockers.some(bounds => contains(bounds, point)))
            .map(point => ({ ...point }));
        this.#cells = new Map(this.#points.map(point => [pointKey(point), point]));
    }

    route(from: WalkPoint, to: WalkPoint): WalkPoint[] {
        if (!this.#points.length || ![from.x, from.y, to.x, to.y].every(Number.isFinite)) return [];
        const start = nearest(this.#points, from);
        const destination = nearest(this.#points, to);
        if (!start || !destination) return [];

        const startKey = pointKey(start);
        const destinationKey = pointKey(destination);
        const previous = new Map<string, string | null>([[startKey, null]]);
        const costs = new Map<string, number>([[startKey, 0]]);
        const frontier = new SearchFrontier();
        let order = 0;
        const startHeuristic = Math.sqrt(distanceSquared(start, destination));
        frontier.push({ key: startKey, point: start, cost: 0, heuristic: startHeuristic, estimate: startHeuristic, order: order++ });
        const directions = [
            [-this.stepX, 0], [this.stepX, 0], [0, -this.stepY], [0, this.stepY],
            [-this.stepX, -this.stepY], [this.stepX, -this.stepY],
            [-this.stepX, this.stepY], [this.stepX, this.stepY],
        ] as const;
        let bestKey = startKey;
        let bestDistanceToClick = distanceSquared(start, to);
        let foundDestination = false;

        while (frontier.size > 0) {
            const current = frontier.pop();
            if (!current) break;
            const knownCost = costs.get(current.key);
            if (knownCost === undefined || current.cost > knownCost + 1e-6) continue;

            const distanceToClick = distanceSquared(current.point, to);
            if (distanceToClick < bestDistanceToClick) {
                bestKey = current.key;
                bestDistanceToClick = distanceToClick;
            }
            if (current.key === destinationKey) {
                bestKey = destinationKey;
                foundDestination = true;
                break;
            }

            for (const [dx, dy] of directions) {
                const nextPoint = { x: current.point.x + dx, y: current.point.y + dy };
                const nextKey = pointKey(nextPoint);
                const next = this.#cells.get(nextKey);
                if (!next || this.#blockers.some(bounds => segmentTouchesBounds(current.point, next, bounds))) continue;

                const isDiagonal = dx !== 0 && dy !== 0;
                if (isDiagonal) {
                    const horizontal = this.#cells.get(pointKey({ x: current.point.x + dx, y: current.point.y }));
                    const vertical = this.#cells.get(pointKey({ x: current.point.x, y: current.point.y + dy }));
                    // Don't cut through a blocked corner, even if the diagonal endpoints are open.
                    if (!horizontal || !vertical) continue;
                }

                const nextCost = current.cost + Math.hypot(dx, dy);
                const oldCost = costs.get(nextKey);
                if (oldCost !== undefined && nextCost >= oldCost - 1e-6) continue;
                const heuristic = Math.sqrt(distanceSquared(next, destination));
                costs.set(nextKey, nextCost);
                previous.set(nextKey, current.key);
                frontier.push({ key: nextKey, point: next, cost: nextCost, heuristic, estimate: nextCost + heuristic, order: order++ });
            }
        }

        // A click into a solid or disconnected area ends at the closest reachable walkable cell.
        const path: WalkPoint[] = [];
        for (let key: string | null = bestKey; key !== null;) {
            const point = this.#cells.get(key);
            if (!point) return [];
            path.push(point);
            const previousKey = previous.get(key);
            if (previousKey === undefined) return [];
            key = previousKey;
        }
        if (foundDestination && path.length === 0) return [];
        path.reverse();
        return simplifyStraightRuns(path, this.stepX, this.stepY);
    }
}

/** Follow smoothed waypoints with a normalized direction vector. */
export class ClickMovement {
    #route: readonly WalkPoint[] = [];
    #next = 0;
    #targetKey: string | null = null;
    #closestTargetDistance = Number.POSITIVE_INFINITY;
    #stalledMs = 0;

    get active(): boolean { return this.#next < this.#route.length; }

    setRoute(route: readonly WalkPoint[]): void {
        this.#route = route.map(point => ({ ...point }));
        this.#next = 0;
        this.#targetKey = null;
        this.#closestTargetDistance = Number.POSITIVE_INFINITY;
        this.#stalledMs = 0;
    }

    cancel(): void {
        this.#route = [];
        this.#next = 0;
        this.#targetKey = null;
        this.#closestTargetDistance = Number.POSITIVE_INFINITY;
        this.#stalledMs = 0;
    }

    update(position: WalkPoint, delta: number): WalkPoint | null {
        if (!this.active || ![position.x, position.y].every(Number.isFinite)) return null;

        while (this.#next < this.#route.length) {
            const target = this.#route[this.#next];
            if (distanceSquared(target, position) > ARRIVAL_RADIUS ** 2) break;
            this.#next += 1;
        }
        if (!this.active) { this.cancel(); return null; }

        const target = this.#route[this.#next];
        const targetKey = pointKey(target);
        const dx = target.x - position.x;
        const dy = target.y - position.y;
        const remaining = Math.hypot(dx, dy);
        if (targetKey !== this.#targetKey) {
            this.#targetKey = targetKey;
            this.#closestTargetDistance = remaining;
            this.#stalledMs = 0;
        } else if (remaining < this.#closestTargetDistance - COLLISION_PROGRESS_EPSILON) {
            // Count real progress toward this waypoint, not collision-resolution jitter.
            this.#closestTargetDistance = remaining;
            this.#stalledMs = 0;
        } else {
            this.#stalledMs += Math.max(0, Math.min(delta, 100));
            if (this.#stalledMs >= BLOCKED_TIMEOUT_MS) { this.cancel(); return null; }
        }

        if (remaining <= 1e-6) return { x: 0, y: 0 };
        return { x: dx / remaining, y: dy / remaining };
    }
}

function simplifyStraightRuns(path: readonly WalkPoint[], stepX: number, stepY: number): WalkPoint[] {
    if (path.length <= 2) return path.slice();
    const result = [path[0]];
    for (let index = 1; index < path.length - 1; index += 1) {
        const before = path[index - 1];
        const point = path[index];
        const after = path[index + 1];
        const firstX = (point.x - before.x) / stepX;
        const firstY = (point.y - before.y) / stepY;
        const secondX = (after.x - point.x) / stepX;
        const secondY = (after.y - point.y) / stepY;
        if (Math.abs(firstX - secondX) > 1e-6 || Math.abs(firstY - secondY) > 1e-6) result.push(point);
    }
    result.push(path[path.length - 1]);
    return result;
}

function nearest(points: readonly WalkPoint[], point: WalkPoint): WalkPoint | undefined {
    return points.reduce<WalkPoint | undefined>((best, candidate) =>
        !best || distanceSquared(candidate, point) < distanceSquared(best, point) ? candidate : best, undefined);
}

function contains(bounds: WalkBounds, point: WalkPoint): boolean {
    return point.x >= bounds.x && point.x <= bounds.x + bounds.width && point.y >= bounds.y && point.y <= bounds.y + bounds.height;
}

function segmentTouchesBounds(from: WalkPoint, to: WalkPoint, bounds: WalkBounds): boolean {
    let enter = 0;
    let exit = 1;
    for (const axis of ["x", "y"] as const) {
        const delta = to[axis] - from[axis];
        const min = bounds[axis];
        const max = min + (axis === "x" ? bounds.width : bounds.height);
        if (delta === 0) {
            if (from[axis] < min || from[axis] > max) return false;
            continue;
        }
        const a = (min - from[axis]) / delta;
        const b = (max - from[axis]) / delta;
        enter = Math.max(enter, Math.min(a, b));
        exit = Math.min(exit, Math.max(a, b));
        if (enter > exit) return false;
    }
    return true;
}
