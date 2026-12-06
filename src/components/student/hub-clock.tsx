"use client";

import { useI18n } from "@/i18n/provider";
import { formatGameTime, type DayPhase } from "@/game/world/day-night-cycle";

const PHASE_LABEL: Record<DayPhase, string> = {
    dawn: "Dawn",
    day: "Day",
    dusk: "Dusk",
    night: "Night",
};
const PHASE_COLOR: Record<DayPhase, string> = {
    dawn: "text-amber-300",
    day: "text-yellow-200",
    dusk: "text-orange-300",
    night: "text-sky-300",
};

/** Compact Hub time-and-weather HUD, anchored at the top-left of the world. */
export default function HubClock({ minutesOfDay, phase }: { minutesOfDay: number; phase: DayPhase }) {
    const { t } = useI18n();
    const time = formatGameTime(minutesOfDay);
    const weatherIcon = phase === "night" ? "moon" : "sun";

    return <div role="img" aria-label={`${t("In-game time")}: ${time}, ${t(PHASE_LABEL[phase])}`}
        className="hub-clock-panel pointer-events-none flex items-center gap-2.5 rounded-xl border border-white/15 bg-slate-950/85 px-3 py-2 shadow-[0_8px_24px_rgba(2,6,23,0.42)] ring-1 ring-black/20 backdrop-blur-md">
        <span aria-hidden="true" className={`hub-clock-weather-icon hub-clock-weather-icon--${weatherIcon}`} />
        <div aria-hidden="true" className="flex flex-col gap-1">
            <span className="font-mono text-sm font-bold leading-none tracking-[0.08em] text-slate-50 tabular-nums">{time}</span>
            <span className={`font-pixel text-[7px] uppercase leading-none tracking-[0.14em] ${PHASE_COLOR[phase]}`}>{t(PHASE_LABEL[phase])}</span>
        </div>
        <span aria-hidden="true" className={`ml-1 h-1.5 w-1.5 rounded-full shadow-[0_0_10px_currentColor] ${PHASE_COLOR[phase]}`} />
    </div>;
}
