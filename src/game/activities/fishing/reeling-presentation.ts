import type { FishingReelState } from "./reeling-challenge";

/** Fish coordinates are the mouth, so body/tail articulation cannot detach the hook.
 * A shared pose keeps the float, wake and both line endpoints attached at render FPS. */
export type ReelPose = Pick<FishingReelState, "fish" | "fishDepth" | "fishAngle" | "fishDirection" | "bodyBend" | "tailAngle" | "tailFan" | "float" | "floatDepth" | "floatAngle" | "tension">;
export function reelPose(s: FishingReelState): ReelPose {
    return { fish: s.fish, fishDepth: s.fishDepth, fishAngle: s.fishAngle, fishDirection: s.fishDirection,
        bodyBend: s.bodyBend, tailAngle: s.tailAngle, tailFan: s.tailFan,
        float: s.float, floatDepth: s.floatDepth, floatAngle: s.floatAngle, tension: s.tension };
}
export function easeReelPose(current: ReelPose, target: ReelPose, deltaMs: number): ReelPose {
    const alpha = 1 - Math.exp(-Math.max(0, Math.min(100, deltaMs)) / 45);
    const mix = (a: number, b: number) => a + (b - a) * alpha;
    return { fish: mix(current.fish, target.fish), fishDepth: mix(current.fishDepth, target.fishDepth), fishAngle: mix(current.fishAngle, target.fishAngle),
        fishDirection: alpha > 0 ? target.fishDirection : current.fishDirection,
        bodyBend: mix(current.bodyBend, target.bodyBend), tailAngle: mix(current.tailAngle, target.tailAngle), tailFan: mix(current.tailFan, target.tailFan),
        float: mix(current.float, target.float), floatDepth: mix(current.floatDepth, target.floatDepth),
        floatAngle: mix(current.floatAngle, target.floatAngle), tension: mix(current.tension, target.tension) };
}
export function reelLinePath(p: ReelPose): string {
    const fx = p.float * 500, fy = p.floatDepth * 100, x = p.fish * 500, y = p.fishDepth * 100;
    const slack = 1 - p.tension;
    const n = (v: number) => Number(v.toFixed(3));
    return `M ${n(fx)} ${n(fy)} Q ${n((fx + x) / 2 + slack * 18)} ${n((fy + y) / 2 + slack * 30)} ${n(x)} ${n(y)}`;
}
