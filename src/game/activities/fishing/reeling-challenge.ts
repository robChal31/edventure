/** A small, deterministic hold/release game. No browser, Phaser, quiz grading or wall-clock timers. */
export const REELING_RULES = {
    zoneWidth: 0.34,
    zoneSpeed: 0.48,
    initialProgress: 0.4,
    gainPerSecond: 0.18,
    lossPerSecond: 0.23,
    graceMs: 650,
    limitMs: 9000,
} as const;

export type FishingReelInput =
    | { type: "hold"; held: boolean }
    | { type: "pause"; paused: boolean }
    | { type: "let-go" };

export type FishingReelState = {
    id: string;
    stage: "ready" | "reeling" | "caught" | "escaped";
    fish: number;
    zone: number;
    zoneWidth: number;
    progress: number;
    elapsedMs: number;
    limitMs: number;
    holding: boolean;
    paused: boolean;
    tracking: boolean;
};

const route = [[0, 0.5], [1100, 0.72], [2300, 0.34], [3600, 0.64], [5000, 0.4], [6500, 0.7], [7800, 0.32], [9000, 0.5]];
function fishAt(time: number): number {
    const end = route.findIndex(point => point[0] >= time);
    if (end <= 0) return route[end === 0 ? 0 : route.length - 1][1];
    const [startMs, start] = route[end - 1], [endMs, finish] = route[end];
    const t = Math.min(1, Math.max(0, (time - startMs) / (endMs - startMs)));
    return start + (finish - start) * t * t * (3 - 2 * t);
}

export class ReelingChallenge {
    #state: FishingReelState;

    constructor(id: string) {
        this.#state = { id, stage: "ready", fish: 0.5, zone: 0.5, zoneWidth: REELING_RULES.zoneWidth,
            progress: REELING_RULES.initialProgress, elapsedMs: 0, limitMs: REELING_RULES.limitMs,
            holding: false, paused: false, tracking: true };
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
            const half = s.zoneWidth / 2;
            s.zone = Math.min(1 - half, Math.max(half, s.zone + (s.holding ? 1 : -1) * REELING_RULES.zoneSpeed * seconds));
            s.fish = fishAt(s.elapsedMs);
            s.tracking = Math.abs(s.fish - s.zone) <= half;
            if (s.tracking) s.progress = Math.min(1, s.progress + REELING_RULES.gainPerSecond * seconds);
            else if (s.elapsedMs > REELING_RULES.graceMs) s.progress = Math.max(0, s.progress - REELING_RULES.lossPerSecond * seconds);
            if (s.progress >= 1) s.stage = "caught";
            else if (s.progress <= 0 || s.elapsedMs >= s.limitMs) { s.stage = "escaped"; s.progress = 0; }
        }
        if (s.stage !== "reeling") s.holding = false;
        return this.snapshot();
    }
}
