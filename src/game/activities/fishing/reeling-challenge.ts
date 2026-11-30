/** One continuous power/reeling fight. No browser, Phaser, grading, or wall-clock time. */
export const REELING_RULES = {
    initialProgress: 0.42,
    gainPerSecond: 0.3,
    lossPerSecond: 0.28,
    graceMs: 650,
    limitMs: 14000,
    tapDrive: 0.64,
    driveDecay: 1.8,
    assistedDrive: 0.58,
    minTapIntervalMs: 150,
    effortTailMs: 900,
} as const;

export type FishingReelInput =
    | { type: "hold"; held: boolean }
    | { type: "tap" }
    // Keep the existing local accessibility preference / controller command.
    | { type: "clash-assist"; enabled: boolean }
    | { type: "pause"; paused: boolean }
    | { type: "let-go" };

export type FishingReelState = {
    id: string;
    stage: "ready" | "reeling" | "caught" | "escaped";
    progress: number;
    elapsedMs: number;
    limitMs: number;
    holding: boolean;
    paused: boolean;
    assist: boolean;
    effort: boolean;
    taps: number;
    /** Mouth/hook coordinates, not the centre of the fish artwork. */
    fish: number;
    fishDepth: number;
    /** The fish braces away from the float, even while being reeled backwards. */
    fishDirection: -1 | 1;
    fishAngle: number;
    /** Rear-body and tail-joint angles in degrees; these never move the mouth. */
    bodyBend: number;
    tailAngle: number;
    /** Caudal-fin width (0.8–1), not whole-fish squash/stretch. */
    tailFan: number;
    pull: number;
    float: number;
    floatDepth: number;
    floatAngle: number;
    tension: number;
    fishForce: number;
    playerForce: number;
    fight: "steady" | "warning" | "surge";
};

type Pull = { start: number; warning: number; duration: number; recovery: number; strength: number; sway: number };
const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const ease = (t: number) => { const n = clamp(t); return n * n * (3 - 2 * n); };
const approach = (current: number, target: number, seconds: number, rate = 8) => current + (target - current) * (1 - Math.exp(-rate * seconds));
function seedFor(id: string) {
    let seed = 2166136261;
    for (let i = 0; i < id.length; i++) seed = Math.imul(seed ^ id.charCodeAt(i), 16777619) >>> 0;
    return seed;
}
function randomFor(seed: number) {
    return () => {
        seed = (seed + 0x6d2b79f5) >>> 0;
        let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

export class ReelingChallenge {
    #state: FishingReelState;
    #pulls: Pull[] = [];
    #side: -1 | 1;
    #anchor: number;
    #swayPhase: number;
    #drive = 0;
    #velocity = { fish: 0, fishDepth: 0, float: 0, floatDepth: 0 };
    #lastTapMs = -Infinity;
    #effortUntilMs = 0;

    constructor(id: string) {
        const seed = seedFor(id), random = randomFor(seed);
        this.#side = seed & 1 ? 1 : -1;
        this.#anchor = 0.5 - this.#side * 0.12;
        this.#swayPhase = random() * Math.PI * 2;
        // Random gaps, wind-ups, strength and length for each fish, not a fixed round schedule.
        // Generated once, so pauses/frame rate/input spam cannot reroll a difficult pull.
        for (let start = 650 + random() * 700; start < REELING_RULES.limitMs;) {
            const pull = { start, warning: 260 + random() * 180, duration: 550 + random() * 550,
                recovery: 450 + random() * 250, strength: 0.76 + random() * 0.22, sway: (random() - 0.5) * 0.05 };
            this.#pulls.push(pull);
            start += pull.warning + pull.duration + pull.recovery + 400 + random() * 800;
        }
        this.#state = { id, stage: "ready", progress: REELING_RULES.initialProgress, elapsedMs: 0, limitMs: REELING_RULES.limitMs,
            holding: false, paused: false, assist: false, effort: false, taps: 0,
            fish: this.#anchor + this.#side * 0.27, fishDepth: 0.66, fishDirection: this.#side, fishAngle: this.#side * 45,
            bodyBend: 0, tailAngle: 0, tailFan: 1, pull: 0,
            float: this.#anchor + this.#side * 0.07, floatDepth: 0.18, floatAngle: 0,
            tension: 0.4, fishForce: 0.34, playerForce: 0, fight: "steady" };
    }

    snapshot(): FishingReelState { return { ...this.#state }; }

    input(command: FishingReelInput): void {
        const s = this.#state;
        if (s.stage === "caught" || s.stage === "escaped") return;
        if (command.type === "pause") {
            s.paused = command.paused; s.holding = false; s.effort = false;
            this.#drive = 0; this.#effortUntilMs = 0; return;
        }
        if (s.paused) return;
        if (command.type === "let-go") { s.stage = "escaped"; s.progress = 0; s.holding = false; s.effort = false; return; }
        if (command.type === "clash-assist") {
            s.assist = command.enabled; s.holding = false; s.effort = false;
            this.#drive = 0; this.#effortUntilMs = 0; return;
        }
        if (command.type === "tap") {
            if (s.assist || s.elapsedMs - this.#lastTapMs + 1e-6 < REELING_RULES.minTapIntervalMs) return;
            s.stage = "reeling"; s.taps++;
            this.#lastTapMs = s.elapsedMs;
            this.#drive = Math.min(1, this.#drive + REELING_RULES.tapDrive);
            this.#effortUntilMs = s.elapsedMs + REELING_RULES.effortTailMs; s.effort = true;
            // A tap creates force, not an instantaneous fish/meter teleport.
            return;
        }
        s.holding = command.held;
        if (s.assist) {
            s.effort = command.held;
            if (command.held) s.stage = "reeling";
        }
    }

    #pullAt(time: number) {
        const base = 0.34 + Math.sin(time / 1100 + this.#swayPhase) * 0.035;
        for (const pull of this.#pulls) {
            const age = time - pull.start;
            if (age < 0) break;
            if (age >= pull.warning + pull.duration + pull.recovery) continue;
            const envelope = age < pull.warning ? ease(age / pull.warning)
                : age < pull.warning + pull.duration ? 1
                : 1 - ease((age - pull.warning - pull.duration) / pull.recovery);
            // Centre each short tail stroke around its cycle mean (5/16), rather
            // than adding a sustained difficulty spike on top of the stronger pull.
            const cycleMs = 360 + (pull.duration - 550) / 5.5;
            const phase = (age - pull.warning) / cycleMs * Math.PI * 2;
            const kick = ((1 + Math.cos(phase)) / 2) ** 3;
            return { force: clamp(base + (pull.strength - base) * envelope + (kick - 0.3125) * 0.09 * envelope),
                load: envelope, kick, swimPhase: phase, beat: Math.sin(phase), sway: pull.sway * envelope,
                fight: age < pull.warning ? "warning" as const : age < pull.warning + pull.duration ? "surge" as const : "steady" as const };
        }
        return { force: base, load: 0, kick: 0, swimPhase: time / 180, beat: Math.sin(time / 180), sway: 0, fight: "steady" as const };
    }

    /** Sub-stepped, damped motion: the fish lunges first; the float follows under load.
     * Tiny recoil belongs to this tether, never the window or world camera. */
    #follow(part: "fish" | "fishDepth" | "float" | "floatDepth", target: number, seconds: number, frequency: number, damping: number, min = 0.1, max = 0.9): void {
        const s = this.#state;
        const acceleration = (target - s[part]) * frequency * frequency - 2 * damping * frequency * this.#velocity[part];
        this.#velocity[part] += acceleration * seconds;
        const next = s[part] + this.#velocity[part] * seconds;
        s[part] = clamp(next, min, max);
        if (s[part] !== next) this.#velocity[part] = 0;
    }

    update(deltaMs: number): FishingReelState {
        const s = this.#state;
        if (s.paused || s.stage !== "reeling" || !Number.isFinite(deltaMs) || deltaMs <= 0) return this.snapshot();
        let remaining = Math.min(deltaMs, 100);
        while (remaining > 0 && s.stage === "reeling") {
            const step = Math.min(remaining, 1000 / 120), seconds = step / 1000;
            remaining -= step; s.elapsedMs = Math.min(s.limitMs, s.elapsedMs + step);
            if (s.elapsedMs + 1e-6 >= s.limitMs) s.elapsedMs = s.limitMs;
            const pull = this.#pullAt(s.elapsedMs);
            s.fight = pull.fight;
            s.pull = approach(s.pull, pull.load, seconds, 10);
            s.fishForce = approach(s.fishForce, pull.force, seconds, 5);
            this.#drive = s.assist && s.holding ? REELING_RULES.assistedDrive : this.#drive * Math.exp(-REELING_RULES.driveDecay * seconds);
            const effort = this.#drive > 0.015 ? 0.15 + Math.sqrt(this.#drive) * 0.85 : 0;
            s.playerForce = approach(s.playerForce, effort, seconds, 10);
            s.effort = s.assist ? s.holding : s.elapsedMs < this.#effortUntilMs;
            const loss = s.elapsedMs > REELING_RULES.graceMs ? s.fishForce * REELING_RULES.lossPerSecond : 0;
            s.progress = clamp(s.progress + (s.playerForce * REELING_RULES.gainPerSecond - loss) * seconds);
            const stroke = s.pull * pull.kick;
            s.tension = approach(s.tension, clamp(0.15 + s.fishForce * 0.55 + s.playerForce * 0.4 + stroke * 0.04), seconds, 7);
            const sway = Math.sin(s.elapsedMs / 550 + this.#swayPhase) * 0.012 + pull.sway;
            const stretch = Math.max(0, s.fishForce - s.playerForce * 0.55);
            // A longer, damped run pays line out under the SAME resistance: this is
            // visible travel, not an elastic SVG stretch or an extra gameplay penalty.
            // The mouth stays attached and the fish keeps bracing away from the float.
            this.#follow("fish", clamp(this.#anchor + this.#side *
                (0.13 + 0.23 * (1 - s.progress) + stretch * 0.115 + s.pull * 0.07 + stroke * 0.07) + sway, 0.12, 0.88), seconds, 14, 0.9, 0.12, 0.88);
            this.#follow("fishDepth", clamp(0.44 + 0.3 * (1 - s.progress) + 0.065 * s.fishForce - 0.07 * s.playerForce + stroke * 0.025, 0.38, 0.68), seconds, 16, 0.85, 0.38, 0.68);
            this.#follow("float", this.#anchor + this.#side * (0.045 + 0.085 * s.fishForce - 0.05 * s.playerForce + stroke * 0.016) + sway * 0.2, seconds, 11, 0.9);
            this.#follow("floatDepth", 0.18 + s.fishForce * 0.025 - s.playerForce * 0.012 + stroke * 0.024, seconds, 12, 0.85, 0.15, 0.24);
            s.floatAngle = approach(s.floatAngle, this.#side * ((s.fishForce - s.playerForce) * 18 + stroke * 9), seconds, 7);
            s.fishAngle = approach(s.fishAngle, this.#side * (45 + s.pull * 14 - s.playerForce * 5 + pull.beat * s.pull * 2), seconds, 12);
            // A travelling bend reaches the rear body before the tail. Fanning the
            // native tail around that joint reads as swimming, not a rigid icon wobble.
            const tailPhase = pull.swimPhase - 0.85;
            s.bodyBend = approach(s.bodyBend, pull.beat * (1.25 + s.pull * 4.5), seconds, 18);
            s.tailAngle = approach(s.tailAngle, Math.sin(tailPhase) * (3 + s.pull * 12), seconds, 24);
            s.tailFan = approach(s.tailFan, 0.9 + Math.cos(tailPhase) * 0.1, seconds, 18);
            if (s.progress >= 1) s.stage = "caught";
            else if (s.progress <= 0 || s.elapsedMs >= s.limitMs) { s.stage = "escaped"; s.progress = 0; }
        }
        if (s.stage !== "reeling") { s.holding = false; s.effort = false; }
        return this.snapshot();
    }
}
