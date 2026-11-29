/** A deterministic hold/release fight. No browser, Phaser, quiz grading or wall-clock timers. */
export const REELING_RULES = {
    zoneWidth: 0.34,
    zoneSpeed: 0.6,
    initialProgress: 0.4,
    gainPerSecond: 0.18,
    lossPerSecond: 0.2,
    graceMs: 800,
    slipGraceMs: 180,
    limitMs: 9000,
    warningMs: 500,
    finishingProgress: 0.75,
    finishingZoneWidth: 0.3,
    finishingShrinkPerSecond: 0.05,
} as const;

export type FishingReelInput =
    | { type: "hold"; held: boolean }
    | { type: "pause"; paused: boolean }
    | { type: "let-go" };

export type FishingReelState = {
    id: string;
    stage: "ready" | "reeling" | "caught" | "escaped";
    fish: number;
    /** Actual swim direction for the original sprite; independent of the next surge cue. */
    fishDirection: -1 | 1;
    zone: number;
    zoneWidth: number;
    progress: number;
    elapsedMs: number;
    limitMs: number;
    holding: boolean;
    paused: boolean;
    tracking: boolean;
    fight: "steady" | "warning" | "surge";
    fightDirection: -1 | 0 | 1;
    finishing: boolean;
};

// Each route lasts 9 active seconds: a readable drift, a warned surge, then recovery.
// Three routes and their mirrors vary the fight without random teleports or per-frame RNG.
type FishLeg = readonly [durationMs: number, target: number, surge?: true];
const routes: readonly (readonly FishLeg[])[] = [
    [[950, 0.58], [650, 0.82, true], [650, 0.66], [800, 0.22, true], [600, 0.4],
        [700, 0.76, true], [650, 0.64], [800, 0.24, true], [700, 0.42], [800, 0.78, true], [1700, 0.5]],
    [[850, 0.43], [750, 0.2, true], [600, 0.38], [750, 0.78, true], [700, 0.6],
        [700, 0.24, true], [650, 0.42], [850, 0.8, true], [650, 0.58], [800, 0.2, true], [1700, 0.5]],
    [[1000, 0.57], [700, 0.78, true], [650, 0.6], [750, 0.18, true], [550, 0.38],
        [750, 0.8, true], [600, 0.64], [800, 0.26, true], [700, 0.44], [800, 0.82, true], [1700, 0.5]],
];
function seedFor(id: string): number {
    let seed = 0;
    for (let i = 0; i < id.length; i++) seed = (Math.imul(seed, 31) + id.charCodeAt(i)) >>> 0;
    return seed;
}
function fishAt(time: number, route: readonly FishLeg[], mirrored: boolean) {
    let startMs = 0, start = 0.5;
    for (const [index, [durationMs, finish, surge]] of route.entries()) {
        const endMs = startMs + durationMs;
        if (time < endMs) {
            const t = Math.min(1, Math.max(0, (time - startMs) / durationMs));
            const position = start + (finish - start) * t * t * (3 - 2 * t);
            const next = route[index + 1];
            const warning = !surge && next?.[2] && endMs - time <= REELING_RULES.warningMs;
            const direction = surge ? Math.sign(finish - start) : warning ? Math.sign(next[1] - finish) : 0;
            return {
                fish: mirrored ? 1 - position : position,
                fishDirection: ((finish > start ? 1 : -1) * (mirrored ? -1 : 1)) as -1 | 1,
                fight: surge ? "surge" as const : warning ? "warning" as const : "steady" as const,
                fightDirection: (direction === 0 ? 0 : mirrored ? -direction : direction) as -1 | 0 | 1,
            };
        }
        startMs = endMs; start = finish;
    }
    return { fish: mirrored ? 1 - start : start, fishDirection: 1 as const, fight: "steady" as const, fightDirection: 0 as const };
}

export class ReelingChallenge {
    #state: FishingReelState;
    #route: readonly FishLeg[];
    #mirrored: boolean;
    #slippingMs = 0;

    constructor(id: string) {
        const seed = seedFor(id);
        this.#route = routes[(seed >>> 1) % routes.length];
        this.#mirrored = Boolean(seed & 1);
        this.#state = { id, stage: "ready", fish: 0.5, fishDirection: 1, zone: 0.5, zoneWidth: REELING_RULES.zoneWidth,
            progress: REELING_RULES.initialProgress, elapsedMs: 0, limitMs: REELING_RULES.limitMs,
            holding: false, paused: false, tracking: true, fight: "steady", fightDirection: 0, finishing: false };
    }

    snapshot(): FishingReelState { return { ...this.#state }; }

    input(command: FishingReelInput): void {
        const s = this.#state;
        if (s.stage === "caught" || s.stage === "escaped") return;
        if (command.type === "pause") { s.paused = command.paused; s.holding = false; return; }
        if (s.paused) return;
        if (command.type === "let-go") { s.stage = "escaped"; s.holding = false; s.progress = 0; return; }
        s.holding = command.held;
        // Unlimited reading/preparation time; a fresh intentional hold begins the challenge.
        if (command.held && s.stage === "ready") s.stage = "reeling";
    }

    update(deltaMs: number): FishingReelState {
        const s = this.#state;
        if (s.paused || s.stage !== "reeling" || !Number.isFinite(deltaMs) || deltaMs <= 0) return this.snapshot();
        // Slow frames/background catch-up never instantly exhaust the meter. Small substeps
        // make zone contact forgiving and effectively frame-rate independent on real devices.
        let remaining = Math.min(deltaMs, 100);
        while (remaining > 0 && s.stage === "reeling") {
            const step = Math.min(remaining, 1000 / 120), seconds = step / 1000;
            remaining -= step;
            s.elapsedMs = Math.min(s.limitMs, s.elapsedMs + step);
            // Latch the final fight once. Narrow gently, never snap or oscillate with the meter.
            if (s.progress >= REELING_RULES.finishingProgress) s.finishing = true;
            if (s.finishing) s.zoneWidth = Math.max(REELING_RULES.finishingZoneWidth,
                s.zoneWidth - REELING_RULES.finishingShrinkPerSecond * seconds);
            const half = s.zoneWidth / 2;
            s.zone = Math.min(1 - half, Math.max(half, s.zone + (s.holding ? 1 : -1) * REELING_RULES.zoneSpeed * seconds));
            Object.assign(s, fishAt(s.elapsedMs, this.#route, this.#mirrored));
            s.tracking = Math.abs(s.fish - s.zone) <= half;
            this.#slippingMs = s.tracking ? 0 : this.#slippingMs + step;
            if (s.tracking) s.progress = Math.min(1, s.progress + REELING_RULES.gainPerSecond * seconds);
            // Brief edge crossings get a recovery window; sustained mistakes still lose the fish.
            else if (s.elapsedMs > REELING_RULES.graceMs && this.#slippingMs > REELING_RULES.slipGraceMs) {
                s.progress = Math.max(0, s.progress - REELING_RULES.lossPerSecond * seconds);
            }
            if (s.progress >= 1) s.stage = "caught";
            else if (s.progress <= 0 || s.elapsedMs >= s.limitMs) { s.stage = "escaped"; s.progress = 0; }
        }
        if (s.stage !== "reeling") s.holding = false;
        return this.snapshot();
    }
}
