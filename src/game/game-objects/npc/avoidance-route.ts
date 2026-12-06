import type { Position } from "../../common/types";

/** Pick a different authored waypoint that leads away from the other wanderer. */
export function chooseAvoidanceWaypoint(
    route: readonly Position[],
    position: Position,
    other: Position,
    currentTargetIndex: number
): number {
    let destinationIndex = -1;
    let bestScore = Number.NEGATIVE_INFINITY;

    route.forEach((point, index) => {
        if (index === currentTargetIndex) return;
        const distanceFromOther = Math.hypot(point.x - other.x, point.y - other.y);
        const distanceFromSelf = Math.hypot(point.x - position.x, point.y - position.y);
        const score = distanceFromOther + distanceFromSelf * 0.15;
        if (score > bestScore) {
            bestScore = score;
            destinationIndex = index;
        }
    });

    return destinationIndex;
}
