/** A deterministic hybrid hold/release and power-clash fight. No browser, Phaser, quiz grading or wall-clock timers. */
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

/** Three short contests interrupt tracking time, never the learner's reading time. */
export const CLASH_RULES = {
    atTrackingMs: [1200, 2500, 3800],
    total: 3,
    winsRequired: 2,
    limitMs: 2400,
    minActiveMs: 900,
    resultMs: 550,
    initialPower: 0.45,
    fishPowerPerSecond: 0.18,
    tapPower: 0.18,
    minTapIntervalMs: 150,
    holdPowerPerSecond: 0.4,
    winningPower: 0.5,
    effortTailMs: 450,
    resumeGraceMs: 450,
    winProgress: 0.06,
    lossProgress: 0.16,
    pendingProgressCap: 0.95,
} as const;

export type FishingClashState = {
    phase: "tracking" | "ready" | "active" | "result";
    round: number;
    total: number;
    power: number;
    elapsedMs: number;
    limitMs: number;
    result: "won" | "lost" | null;
    outcomes: readonly ("won" | "lost")[];
    assist: boolean;
    effort: boolean;
    taps: number;
};

export type FishingReelInput =
    | { type: "hold"; held: boolean }
    | { type: "tap" }
    | { type: "clash-assist"; enabled: boolean }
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
    clash: FishingClashState;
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
    #lastTapMs = -Infinity;
    #effortUntilMs = 0;
    #recoveryUntilMs = 0;

    constructor(id: string) {
        const seed = seedFor(id);
        this.#route = routes[(seed >>> 1) % routes.length];
        this.#mirrored = Boolean(seed & 1);
        this.#state = { id, stage: "ready", fish: 0.5, fishDirection: 1, zone: 0.5, zoneWidth: REELING_RULES.zoneWidth,
            progress: REELING_RULES.initialProgress, elapsedMs: 0, limitMs: REELING_RULES.limitMs,
            holding: false, paused: false, tracking: true, fight: "steady", fightDirection: 0, finishing: false,
            clash: { phase: "tracking", round: 0, total: CLASH_RULES.total, power: CLASH_RULES.initialPower,
                elapsedMs: 0, limitMs: CLASH_RULES.limitMs, result: null, outcomes: [], assist: false, effort: false, taps: 0 } };
    }

    snapshot(): FishingReelState {
        return { ...this.#state, clash: { ...this.#state.clash, outcomes: [...this.#state.clash.outcomes] } };
    }

    input(command: FishingReelInput): void {
        const s = this.#state, c = s.clash;
        if (s.stage === "caught" || s.stage === "escaped") return;
        if (command.type === "pause") {
            s.paused = command.paused; s.holding = false; c.effort = false; this.#effortUntilMs = 0; return;
        }
        if (s.paused) return;
        if (command.type === "let-go") { s.stage = "escaped"; s.holding = false; c.effort = false; s.progress = 0; return; }
        if (command.type === "clash-assist") {
            c.assist = command.enabled; s.holding = false; c.effort = false; this.#effortUntilMs = 0; return;
        }
        if (command.type === "tap") {
            if (c.assist || (c.phase !== "ready" && c.phase !== "active")) return;
            if (c.phase === "ready") this.#startClash();
            // Cap simultaneous inputs/autoclick bursts by MODEL time, not browser clocks.
            // No banking taps while reading, paused, tracking, or showing a result.
            if (c.elapsedMs - this.#lastTapMs < CLASH_RULES.minTapIntervalMs) return;
            this.#lastTapMs = c.elapsedMs;
            c.power = Math.min(1, c.power + CLASH_RULES.tapPower); c.taps++;
            this.#effortUntilMs = c.elapsedMs + CLASH_RULES.effortTailMs; c.effort = true;
            if (c.power >= 1 && c.elapsedMs >= CLASH_RULES.minActiveMs) this.#finishClash(true);
            return;
        }
        if (c.phase === "result") return;
        s.holding = command.held;
        if (c.phase === "ready") {
            if (c.assist && command.held) this.#startClash();
            else s.holding = false;
        }
        if (c.assist && c.phase === "active") c.effort = s.holding;
        // Unlimited preparation time; neither reading nor a stale hold starts a clash.
        if (command.held && s.stage === "ready") s.stage = "reeling";
    }

    #startClash(): void {
        const c = this.#state.clash;
        c.phase = "active"; c.elapsedMs = 0; c.effort = c.assist && this.#state.holding;
        this.#lastTapMs = -Infinity; this.#effortUntilMs = 0;
    }

    #finishClash(won: boolean): void {
        const s = this.#state, c = s.clash;
        c.result = won ? "won" : "lost"; c.outcomes = [...c.outcomes, c.result];
        c.phase = "result"; c.elapsedMs = 0; c.effort = false; s.holding = false;
        s.progress = Math.max(0, Math.min(c.outcomes.length === c.total ? 1 : CLASH_RULES.pendingProgressCap,
            s.progress + (won ? CLASH_RULES.winProgress : -CLASH_RULES.lossProgress)));
    }

    #resolve(): void {
        const s = this.#state, c = s.clash;
        const allClashes = c.outcomes.length === c.total;
        const enoughWins = c.outcomes.filter(result => result === "won").length >= CLASH_RULES.winsRequired;
        if (s.progress >= 1 && allClashes && enoughWins) s.stage = "caught";
        else if (s.progress <= 0 || s.elapsedMs >= s.limitMs || (allClashes && !enoughWins)) {
            s.stage = "escaped"; s.progress = 0;
        }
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
            const c = s.clash;
            if (c.phase === "ready") break; // unlimited time to read the new action / choose hold assistance
            if (c.phase === "active") {
                c.elapsedMs = Math.min(c.limitMs, c.elapsedMs + step);
                if (c.elapsedMs + 1e-6 >= c.limitMs) c.elapsedMs = c.limitMs;
                c.power = Math.max(0, Math.min(1, c.power + seconds *
                    ((c.assist && s.holding ? CLASH_RULES.holdPowerPerSecond : 0) - CLASH_RULES.fishPowerPerSecond)));
                c.effort = c.assist ? s.holding : c.elapsedMs < this.#effortUntilMs;
                if (c.elapsedMs >= CLASH_RULES.minActiveMs && c.power >= 1) this.#finishClash(true);
                else if (c.elapsedMs >= c.limitMs) this.#finishClash(c.power >= CLASH_RULES.winningPower);
                continue;
            }
            if (c.phase === "result") {
                c.elapsedMs += step;
                if (c.elapsedMs + 1e-6 >= CLASH_RULES.resultMs) {
                    c.phase = "tracking"; c.elapsedMs = 0; s.holding = false; this.#slippingMs = 0;
                    // Give a fresh steering input time to arrive after the control-mode change.
                    this.#recoveryUntilMs = s.elapsedMs + CLASH_RULES.resumeGraceMs;
                    this.#resolve();
                }
                continue;
            }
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
            if (s.tracking) s.progress = Math.min(c.outcomes.length === c.total ? 1 : CLASH_RULES.pendingProgressCap,
                s.progress + REELING_RULES.gainPerSecond * seconds);
            // Brief edge crossings get a recovery window; sustained mistakes still lose the fish.
            else if (s.elapsedMs > Math.max(REELING_RULES.graceMs, this.#recoveryUntilMs) && this.#slippingMs > REELING_RULES.slipGraceMs) {
                s.progress = Math.max(0, s.progress - REELING_RULES.lossPerSecond * seconds);
            }
            this.#resolve();
            if (s.stage === "reeling" && c.round < c.total && s.elapsedMs >= CLASH_RULES.atTrackingMs[c.round]) {
                c.round++; c.phase = "ready"; c.power = CLASH_RULES.initialPower; c.elapsedMs = 0;
                c.result = null; c.taps = 0; c.effort = false; s.holding = false; this.#slippingMs = 0;
            }
        }
        if (s.stage !== "reeling") { s.holding = false; s.clash.effort = false; }
        return this.snapshot();
    }
}
