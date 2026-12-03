export const FOOTSTEPS_PREFERENCE = "learning-world.footsteps-enabled.v1";
export const FOOTSTEP_RULES = {
    firstDistance: 14, stride: 34, firstDelayMs: 150, minimumIntervalMs: 300,
    maximumDeltaMs: 200, maximumSpeed: 320, stationaryGraceMs: 80,
} as const;
type Position = { x: number; y: number };

export function preferredFootsteps(): boolean {
    try { return localStorage.getItem(FOOTSTEPS_PREFERENCE) !== "off"; } catch { return true; }
}
export function rememberFootsteps(enabled: boolean): void {
    try { localStorage.setItem(FOOTSTEPS_PREFERENCE, enabled ? "on" : "off"); } catch { /* Optional, session setting still works. */ }
}

/** Actual world distance, not held keys or a looping recording. One quiet voice at
 * most; a wall, menu, teleport or long/background frame cannot queue extra steps. */
export class Footsteps {
    #previous: Position | null = null;
    #distance = 0;
    #elapsed = 0;
    #stillMs = 0;
    #first = true;
    #foot = 0;
    #stop?: () => void;
    #destroyed = false;
    constructor(private play: (foot: number) => (() => void) | void, private enabled = true) {}

    setEnabled(enabled: boolean): void { this.enabled = enabled; this.reset(); }
    reset(): void {
        this.#stop?.(); this.#stop = undefined; this.#previous = null;
        this.#distance = this.#elapsed = this.#stillMs = 0; this.#first = true;
    }
    update(delta: number, position: Position, allowed = true): void {
        const previous = this.#previous, r = FOOTSTEP_RULES;
        if (this.#destroyed || !this.enabled || !allowed || !Number.isFinite(position.x + position.y) ||
            !Number.isFinite(delta) || delta <= 0 || delta > r.maximumDeltaMs) { this.reset(); return; }
        this.#previous = { ...position };
        if (!previous) return;
        const distance = Math.hypot(position.x - previous.x, position.y - previous.y);
        if (distance > Math.max(8, r.maximumSpeed * delta / 1000)) {
            this.reset(); this.#previous = { ...position }; return;
        }
        this.#elapsed += delta;
        if (distance < 0.03) {
            // Rendering can outpace fixed-step physics (e.g. 120Hz vs 60Hz).
            // Never play on a stationary frame; tolerate only that tiny gap.
            this.#stillMs += delta;
            if (this.#stillMs >= r.stationaryGraceMs) { this.reset(); this.#previous = { ...position }; }
            return;
        }
        this.#stillMs = 0; this.#distance += distance;
        if (this.#distance < (this.#first ? r.firstDistance : r.stride) || this.#elapsed < (this.#first ? r.firstDelayMs : r.minimumIntervalMs)) return;
        this.#stop?.();
        try { this.#stop = this.play(this.#foot++ % 2) || undefined; } catch { this.#stop = undefined; }
        this.#distance = this.#elapsed = 0; this.#first = false;
    }
    destroy(): void { this.#destroyed = true; this.reset(); }
}
