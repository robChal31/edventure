/** World-space or viewport-space rectangle, according to the calling API. */
export type CameraRect = { x: number; y: number; width: number; height: number };
/** UI bounds expressed as fractions of the game stage, not device/back-buffer pixels. */
export type CameraOcclusion = CameraRect;
export type CameraFrame = { x: number; y: number; zoom: number; clear: boolean };

type FrameOptions = {
    width: number;
    height: number;
    map: CameraRect;
    target: { x: number; y: number };
    actor: CameraRect;
    obstacles: readonly CameraRect[];
};

const GAP = 8;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const area = (r: CameraRect) => Math.max(0, r.width) * Math.max(0, r.height);
function intersection(a: CameraRect, b: CameraRect): number {
    return Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
        * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
}

/** Close, integer-pixel exploration view; only zoom further in when a map cannot fill the display. */
export function playerCameraZoom(width: number, height: number, mapWidth: number, mapHeight: number): number {
    return Math.max(2, Math.floor(Math.min(width / 480, height / 270)), Math.ceil(width / mapWidth), Math.ceil(height / mapHeight));
}

/**
 * Find the nearest legal framing, rather than moving HTML, inventing tiles or shrinking the viewport.
 * AABB separation boundaries contain the closest zero-overlap solution, if one exists. Both axes
 * are searched: at a bottom map edge the character may fit BESIDE a footer instead of above it.
 */
export function framePlayerCamera(options: FrameOptions): CameraFrame {
    const { width, height, map, target, actor } = options;
    const obstacles = options.obstacles.filter(r => [r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0);
    const zoom = playerCameraZoom(width, height, map.width, map.height);
    const original = frameAtZoom(zoom, GAP);
    if (original.clear || !obstacles.length) return original;
    // Prefer 8px breathing room, then 4px, but don't hide a rod just for decorative padding:
    // a final 1px clearance still separates rounded pixel art from the actual panel bounds.
    // Try every clearance at the base zoom before either limited integer zoom step.
    for (const candidateZoom of [zoom, zoom + 1, zoom + 2]) {
        for (const gap of candidateZoom === zoom ? [GAP / 2, 1] : [GAP, GAP / 2, 1]) {
            const candidate = frameAtZoom(candidateZoom, gap);
            if (candidate.clear) return candidate;
        }
    }
    // Geometry can make full visibility impossible. Minimize remaining overlap at the base
    // zoom with only the render-safety gap, not decorative padding that hides usable space.
    // No out-of-map pan, changed panel, separate UI strip, or extreme zoom as a hidden fallback.
    return frameAtZoom(zoom, 1);

    function frameAtZoom(z: number, gap: number): CameraFrame {
        const halfW = width / (2 * z), halfH = height / (2 * z);
        const mapMinX = map.x + halfW, mapMaxX = map.x + map.width - halfW;
        const mapMinY = map.y + halfH, mapMaxY = map.y + map.height - halfH;
        // Also keep the complete visible sprite/rod on screen whenever the map itself permits it.
        const minX = Math.max(mapMinX, actor.x + actor.width - halfW + gap / z);
        const maxX = Math.min(mapMaxX, actor.x + halfW - gap / z);
        const minY = Math.max(mapMinY, actor.y + actor.height - halfH + gap / z);
        const maxY = Math.min(mapMaxY, actor.y + halfH - gap / z);
        const loX = minX <= maxX ? minX : mapMinX, hiX = minX <= maxX ? maxX : mapMaxX;
        const loY = minY <= maxY ? minY : mapMinY, hiY = minY <= maxY ? maxY : mapMaxY;
        const normalX = clamp(target.x, loX, hiX), normalY = clamp(target.y, loY, hiY);
        const xs = new Set([normalX, loX, hiX]), ys = new Set([normalY, loY, hiY]);
        for (const r of obstacles) {
            xs.add(clamp(actor.x + actor.width + (width / 2 - r.x + gap) / z, loX, hiX));
            xs.add(clamp(actor.x + (width / 2 - r.x - r.width - gap) / z, loX, hiX));
            ys.add(clamp(actor.y + actor.height + (height / 2 - r.y + gap) / z, loY, hiY));
            ys.add(clamp(actor.y + (height / 2 - r.y - r.height - gap) / z, loY, hiY));
        }
        let best = { x: normalX, y: normalY, zoom: z, clear: false };
        let bestOverlap = Infinity, bestDistance = Infinity;
        const screen = { x: 0, y: 0, width, height };
        for (const x of xs) for (const y of ys) {
            const rect = { x: width / 2 + (actor.x - x) * z, y: height / 2 + (actor.y - y) * z,
                width: actor.width * z, height: actor.height * z };
            let overlap = area(rect) - intersection(rect, screen);
            for (const r of obstacles) overlap += intersection(rect, { x: r.x - gap, y: r.y - gap, width: r.width + 2 * gap, height: r.height + 2 * gap });
            const distance = (x - normalX) ** 2 + (y - normalY) ** 2;
            if (overlap < bestOverlap - 0.001 || (Math.abs(overlap - bestOverlap) <= 0.001 && distance < bestDistance)) {
                bestOverlap = overlap; bestDistance = distance;
                best = { x, y, zoom: z, clear: overlap < 0.001 };
            }
        }
        return best;
    }
}
