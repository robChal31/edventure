export const CLOCK2_HUD_SHEET = "/assets/images/farm asset pack/UI/Clock/Others/Clock 2.png";
export const CLOCK2_FRAME = { width: 32, height: 48, columns: 5, rows: 3, scale: 2 } as const;
const MINUTES_PER_DAY = 24 * 60;

/** Pick one of the five authored clock states across a day; keep the green variant row. */
export function clock2FrameColumn(minutesOfDay: number): number {
    const minute = Number.isFinite(minutesOfDay)
        ? ((Math.floor(minutesOfDay) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
        : 0;
    return Math.min(CLOCK2_FRAME.columns - 1, Math.floor(minute * CLOCK2_FRAME.columns / MINUTES_PER_DAY));
}
