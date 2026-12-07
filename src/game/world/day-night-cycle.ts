export type DayPhase = "dawn" | "day" | "dusk" | "night";

export type DayLighting = {
    ambientColor: number;
    tintColor: number;
    tintAlpha: number;
    lampIntensity: number;
};

type Keyframe = DayLighting & { minuteOfDay: number };

/** One complete in-game day takes four real minutes for rapid lighting tests. */
export const DAY_CYCLE_DURATION_MS = 4 * 60 * 1_000;
/** Keep the HUD clock legible when the accelerated test cycle is active. */
export const CLOCK_DISPLAY_INTERVAL_MINUTES = 5;
export const INITIAL_MINUTE_OF_DAY = 17 * 60;
const MINUTES_PER_DAY = 24 * 60;

// The cool Hub wash is retained in daylight; dawn and dusk add gentle color,
// while the slightly deeper night grade keeps faint warm lamps as the local highlights.
const LIGHTING_KEYFRAMES: readonly Keyframe[] = [
    { minuteOfDay: 0, ambientColor: 0x8999bb, tintColor: 0x10203f, tintAlpha: 0.24, lampIntensity: 1 },
    { minuteOfDay: 240, ambientColor: 0x8191b2, tintColor: 0x17294d, tintAlpha: 0.26, lampIntensity: 1 },
    { minuteOfDay: 330, ambientColor: 0xa6a9c1, tintColor: 0x534763, tintAlpha: 0.18, lampIntensity: 0.92 },
    { minuteOfDay: 390, ambientColor: 0xd7b9ac, tintColor: 0x9c625e, tintAlpha: 0.12, lampIntensity: 0.55 },
    { minuteOfDay: 450, ambientColor: 0xf0f4fb, tintColor: 0x71828d, tintAlpha: 0.055, lampIntensity: 0 },
    { minuteOfDay: 720, ambientColor: 0xf3f7fc, tintColor: 0x73848a, tintAlpha: 0.025, lampIntensity: 0 },
    { minuteOfDay: 930, ambientColor: 0xf0f1ee, tintColor: 0x78848c, tintAlpha: 0.045, lampIntensity: 0 },
    { minuteOfDay: 990, ambientColor: 0xffddb5, tintColor: 0xb67352, tintAlpha: 0.085, lampIntensity: 0 },
    { minuteOfDay: 1080, ambientColor: 0xf6b67c, tintColor: 0x934f4d, tintAlpha: 0.16, lampIntensity: 0.45 },
    { minuteOfDay: 1170, ambientColor: 0xb4c0d8, tintColor: 0x1e3154, tintAlpha: 0.23, lampIntensity: 0.94 },
    { minuteOfDay: 1260, ambientColor: 0x8999bb, tintColor: 0x10203f, tintAlpha: 0.25, lampIntensity: 1 },
];

function smoothStep(value: number): number {
    return value * value * (3 - 2 * value);
}

function interpolateColor(start: number, end: number, amount: number): number {
    const channel = (color: number, shift: number) => (color >> shift) & 0xff;
    const mix = (shift: number) => Math.round(channel(start, shift) + (channel(end, shift) - channel(start, shift)) * amount);
    return (mix(16) << 16) | (mix(8) << 8) | mix(0);
}

function interpolateNumber(start: number, end: number, amount: number): number {
    return start + (end - start) * amount;
}

/** A small, deterministic clock shared across map travel for one game session. */
export class GameClock {
    #minuteOfDay = INITIAL_MINUTE_OF_DAY;
    #fractionalMinute = 0;

    public get minuteOfDay(): number {
        return this.#minuteOfDay;
    }

    public get fractionalMinuteOfDay(): number {
        return this.#minuteOfDay + this.#fractionalMinute;
    }

    /** Advance using Phaser's delta. Returns true when the displayed minute changes. */
    public advance(deltaMs: number): boolean {
        if (!Number.isFinite(deltaMs) || deltaMs <= 0) return false;
        const previousMinute = this.#minuteOfDay;
        this.#fractionalMinute += deltaMs * MINUTES_PER_DAY / DAY_CYCLE_DURATION_MS;
        const passedMinutes = Math.floor(this.#fractionalMinute);
        if (passedMinutes > 0) {
            this.#fractionalMinute -= passedMinutes;
            this.#minuteOfDay = (this.#minuteOfDay + passedMinutes) % MINUTES_PER_DAY;
        }
        return this.#minuteOfDay !== previousMinute;
    }
}

export function getDayPhase(minuteOfDay: number): DayPhase {
    const minute = ((Math.floor(minuteOfDay) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    if (minute >= 270 && minute < 450) return "dawn";
    if (minute >= 450 && minute < 990) return "day";
    if (minute >= 990 && minute < 1_170) return "dusk";
    return "night";
}

/** Round the accelerated clock down to a five-minute HUD tick. */
export function getDisplayedGameMinute(minuteOfDay: number): number {
    const minute = ((Math.floor(minuteOfDay) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    return Math.floor(minute / CLOCK_DISPLAY_INTERVAL_MINUTES) * CLOCK_DISPLAY_INTERVAL_MINUTES;
}

/** Smoothly sample ambient color, atmospheric tint, and local-light levels. */
export function sampleDayLighting(minuteOfDay: number): DayLighting {
    const minute = ((Number.isFinite(minuteOfDay) ? minuteOfDay : 0) % MINUTES_PER_DAY + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    let startIndex = LIGHTING_KEYFRAMES.length - 1;
    for (let index = 0; index < LIGHTING_KEYFRAMES.length - 1; index += 1) {
        if (minute >= LIGHTING_KEYFRAMES[index].minuteOfDay && minute < LIGHTING_KEYFRAMES[index + 1].minuteOfDay) {
            startIndex = index;
            break;
        }
    }

    const start = LIGHTING_KEYFRAMES[startIndex];
    const end = LIGHTING_KEYFRAMES[(startIndex + 1) % LIGHTING_KEYFRAMES.length];
    const endMinute = startIndex === LIGHTING_KEYFRAMES.length - 1
        ? end.minuteOfDay + MINUTES_PER_DAY
        : end.minuteOfDay;
    const currentMinute = minute < start.minuteOfDay ? minute + MINUTES_PER_DAY : minute;
    const amount = (currentMinute - start.minuteOfDay) / (endMinute - start.minuteOfDay);
    const eased = smoothStep(Math.max(0, Math.min(1, amount)));

    return {
        ambientColor: interpolateColor(start.ambientColor, end.ambientColor, eased),
        tintColor: interpolateColor(start.tintColor, end.tintColor, eased),
        tintAlpha: interpolateNumber(start.tintAlpha, end.tintAlpha, eased),
        lampIntensity: interpolateNumber(start.lampIntensity, end.lampIntensity, eased),
    };
}

export function formatGameTime(minuteOfDay: number): string {
    const minute = ((Math.floor(minuteOfDay) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    const hour = Math.floor(minute / 60).toString().padStart(2, "0");
    const minuteText = (minute % 60).toString().padStart(2, "0");
    return `${hour}:${minuteText}`;
}
