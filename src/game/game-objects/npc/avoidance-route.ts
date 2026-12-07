import type { Position } from "../../common/types";

const WAYPOINT_PROGRESS_EPSILON = 0.25;
const WAYPOINT_ARRIVAL_TOLERANCE = 1.5;

export type RouteDirection = 1 | -1;
export type WaypointAxis = "x" | "y";

export type CollisionYieldContext = {
    selfPosition: Position;
    selfTarget: Position;
    otherPosition: Position;
    otherTarget: Position;
};

function normalizedDirection(from: Position, to: Position): Position | null {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.hypot(dx, dy);
    return distance <= WAYPOINT_ARRIVAL_TOLERANCE
        ? null
        : { x: dx / distance, y: dy / distance };
}

/** Prefer the stalled or trailing actor; use a stable name order for head-on/crossing ties. */
export function shouldYieldOnCollision(
    selfName: string,
    otherName: string,
    selfStalled: boolean,
    otherStalled: boolean,
    context?: CollisionYieldContext
): boolean {
    if (selfStalled !== otherStalled) return selfStalled;

    if (context) {
        const selfDirection = normalizedDirection(context.selfPosition, context.selfTarget);
        const otherDirection = normalizedDirection(context.otherPosition, context.otherTarget);
        if (selfDirection && otherDirection) {
            const averageX = selfDirection.x + otherDirection.x;
            const averageY = selfDirection.y + otherDirection.y;
            const averageLength = Math.hypot(averageX, averageY);
            const alignment = selfDirection.x * otherDirection.x + selfDirection.y * otherDirection.y;
            if (averageLength > 0.001 && alignment >= 0.65) {
                const travelX = averageX / averageLength;
                const travelY = averageY / averageLength;
                const otherAhead =
                    (context.otherPosition.x - context.selfPosition.x) * travelX +
                    (context.otherPosition.y - context.selfPosition.y) * travelY;
                if (Math.abs(otherAhead) > WAYPOINT_ARRIVAL_TOLERANCE) return otherAhead > 0;
            }
        }
    }

    return selfName > otherName;
}

/** Measure only the axis the NPC is actively walking along; side-sliding is not progress. */
export function getWaypointAxisDistance(
    dx: number,
    dy: number,
    tolerance = WAYPOINT_ARRIVAL_TOLERANCE
): { axis: WaypointAxis; distance: number } {
    const axis: WaypointAxis = Math.abs(dx) > tolerance ? "x" : "y";
    return { axis, distance: Math.abs(axis === "x" ? dx : dy) };
}

/** Detect progress toward a target, not sideways sliding along a blocking collider. */
export function hasWaypointProgress(bestDistance: number, currentDistance: number): boolean {
    return currentDistance < bestDistance - WAYPOINT_PROGRESS_EPSILON;
}

/** Reverse along the route to the last waypoint reached when the next leg is blocked. */
export function chooseStuckRecoveryStep(
    routeLength: number,
    blockedTargetIndex: number,
    direction: RouteDirection
): { targetIndex: number; direction: RouteDirection } {
    if (routeLength < 2) return { targetIndex: blockedTargetIndex, direction };
    const reversedDirection: RouteDirection = direction === 1 ? -1 : 1;
    return {
        targetIndex: (blockedTargetIndex - direction + routeLength) % routeLength,
        direction: reversedDirection,
    };
}

/** Always turn back along an authored route segment after a collision; never choose a shortcut. */
export function chooseCollisionYieldStep(
    route: readonly Position[],
    position: Position,
    currentTargetIndex: number,
    direction: RouteDirection
): { targetIndex: number; direction: RouteDirection } {
    if (route.length < 2) return { targetIndex: currentTargetIndex, direction };

    const previousIndex = (currentTargetIndex - direction + route.length) % route.length;
    const atCurrentWaypoint = Math.hypot(
        route[currentTargetIndex].x - position.x,
        route[currentTargetIndex].y - position.y
    ) <= WAYPOINT_ARRIVAL_TOLERANCE;
    const atPreviousWaypoint = Math.hypot(
        route[previousIndex].x - position.x,
        route[previousIndex].y - position.y
    ) <= WAYPOINT_ARRIVAL_TOLERANCE;
    const targetIndex = atCurrentWaypoint
        ? previousIndex
        : atPreviousWaypoint
            ? (previousIndex - direction + route.length) % route.length
            : previousIndex;

    return { targetIndex, direction: direction === 1 ? -1 : 1 };
}
