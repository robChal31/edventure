export const RAIN_TIMING = {
    firstShowerMs: [16_000, 30_000],
    showerMs: [8_000, 14_000],
    clearMs: [38_000, 72_000],
} as const;

type MillisecondRange = readonly [number, number];

function randomDuration(range: MillisecondRange, random: () => number): number {
    const [minimum, maximum] = range;
    const value = random();
    const normalized = Number.isFinite(value) ? Math.max(0, Math.min(0.999999999, value)) : 0.5;
    return minimum + Math.floor(normalized * (maximum - minimum + 1));
}

/** A dry village punctuated by short, occasional showers; injectable randomness keeps it testable. */
export class IntermittentRainCycle {
    #raining = false;
    #timeUntilChange: number;

    constructor(private readonly random: () => number = Math.random) {
        this.#timeUntilChange = randomDuration(RAIN_TIMING.firstShowerMs, random);
    }

    public get raining(): boolean {
        return this.#raining;
    }

    /** Advance the weather clock and return whether rain is currently active. */
    public advance(deltaMs: number): boolean {
        if (!Number.isFinite(deltaMs) || deltaMs <= 0) return this.#raining;
        let remaining = deltaMs;
        while (remaining >= this.#timeUntilChange) {
            remaining -= this.#timeUntilChange;
            this.#raining = !this.#raining;
            this.#timeUntilChange = randomDuration(this.#raining ? RAIN_TIMING.showerMs : RAIN_TIMING.clearMs, this.random);
        }
        this.#timeUntilChange -= remaining;
        return this.#raining;
    }
}
