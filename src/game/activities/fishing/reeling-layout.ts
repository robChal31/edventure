/** Screen-only rectangles. None of this participates in the catch simulation or persistence. */
export type ReelRect = { x: number; y: number; width: number; height: number };
export type ReelSize = { width: number; height: number };
export type ReelingView = { player: ReelRect; viewport: ReelSize };
export type ReelPlacement = ReelRect & { overlap: number };

export function reelOverlap(a: ReelRect, b: ReelRect): number {
    return Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
        * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
}

export function padReelRect(rect: ReelRect, padding: number): ReelRect {
    return { x: rect.x - padding, y: rect.y - padding, width: rect.width + padding * 2, height: rect.height + padding * 2 };
}

/** Prefer a clear corner opposite the player; also consider the gaps above/below HUD and player. */
export function placeReelingPanel(area: ReelSize, panel: ReelSize, player: ReelRect | null, obstacles: readonly ReelRect[]): ReelPlacement {
    const width = Math.min(panel.width, area.width), height = Math.min(panel.height, area.height);
    const maxX = Math.max(0, area.width - width), maxY = Math.max(0, area.height - height);
    const subject = player ?? { x: area.width / 2, y: area.height * 0.75, width: 0, height: 0 };
    const x = [0, maxX, maxX / 2, subject.x - width, subject.x + subject.width];
    const y = [0, maxY, maxY / 2, subject.y - height, subject.y + subject.height,
        ...obstacles.flatMap(rect => [rect.y + rect.height, rect.y - height])];
    let best: ReelPlacement = { x: 0, y: 0, width, height, overlap: Infinity }, bestScore = Infinity;
    for (const left of new Set(x.map(value => Math.max(0, Math.min(maxX, value))))) {
        for (const top of new Set(y.map(value => Math.max(0, Math.min(maxY, value))))) {
            const rect = { x: left, y: top, width, height };
            const actorOverlap = player ? reelOverlap(rect, player) : 0;
            const hudOverlap = obstacles.reduce((sum, obstacle) => sum + reelOverlap(rect, obstacle), 0);
            const distance = Math.hypot(left + width / 2 - subject.x - subject.width / 2,
                top + height / 2 - subject.y - subject.height / 2);
            // Any clear placement wins. In an impossibly small viewport, prioritize the character,
            // then HUD/menu; the caller tries a compact/side-rail layout before accepting overlap.
            const score = actorOverlap * 1e6 + hudOverlap * 1e4 - distance;
            if (score < bestScore) { bestScore = score; best = { ...rect, overlap: actorOverlap + hudOverlap }; }
        }
    }
    return best;
}
