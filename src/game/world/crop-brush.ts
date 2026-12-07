export type CropBrushRect = Readonly<{ x: number; y: number; width: number; height: number }>;
export type CropBrushVector = Readonly<{ x: number; y: number }>;

export type WheatBrushContact = Readonly<{
    index: number;
    /** Unit vector that pushes the wheat canopy away from the player's path. */
    pushX: number;
    pushY: number;
}>;

export type WheatBrushUpdate = Readonly<{
    touching: Set<number>;
    entering: WheatBrushContact[];
}>;

/** Detect new crop contacts from the player's feet-sized body, without adding any physics colliders. */
export function collectWheatBrushContacts(
    body: CropBrushRect,
    velocity: CropBrushVector,
    crops: readonly CropBrushRect[],
    previouslyTouching: ReadonlySet<number>,
    minimumSpeed = 4,
): WheatBrushUpdate {
    const touching = new Set<number>();
    const entering: WheatBrushContact[] = [];
    const speed = Math.hypot(velocity.x, velocity.y);
    if (!Number.isFinite(speed) || speed < minimumSpeed) return { touching, entering };

    // A crop moves to the side of the player's path, rather than being trampled or blocked.
    const normalX = -velocity.y / speed;
    const normalY = velocity.x / speed;
    const bodyCenterX = body.x + body.width / 2;
    const bodyCenterY = body.y + body.height / 2;

    crops.forEach((crop, index) => {
        const overlaps = body.x < crop.x + crop.width && body.x + body.width > crop.x
            && body.y < crop.y + crop.height && body.y + body.height > crop.y;
        if (!overlaps) return;
        touching.add(index);
        if (previouslyTouching.has(index)) return;

        const lateral = (crop.x + crop.width / 2 - bodyCenterX) * normalX
            + (crop.y + crop.height / 2 - bodyCenterY) * normalY;
        const side = lateral < 0 ? -1 : 1;
        entering.push({ index, pushX: normalX * side || 0, pushY: normalY * side || 0 });
    });

    return { touching, entering };
}
