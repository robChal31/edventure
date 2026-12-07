"use client";

import { useI18n } from "@/i18n/provider";
import { CLOCK2_FRAME, CLOCK2_HUD_SHEET, clock2FrameColumn } from "@/game/world/clock-hud";

/** Clock 2 is a sprite animation: the frame advances with the in-game minute. */
export default function WorldClock({ minutesOfDay }: { minutesOfDay: number }) {
    const { t } = useI18n();
    const column = clock2FrameColumn(minutesOfDay);
    const scale = CLOCK2_FRAME.scale;

    return <div role="img" aria-label={t("In-game time")} className="world-clock-panel world-clock-art pointer-events-auto"
        data-testid="world-clock-art" style={{
            backgroundImage: `url("${CLOCK2_HUD_SHEET}")`,
            backgroundSize: `${CLOCK2_FRAME.width * CLOCK2_FRAME.columns * scale}px ${CLOCK2_FRAME.height * CLOCK2_FRAME.rows * scale}px`,
            backgroundPosition: `${-column * CLOCK2_FRAME.width * scale}px 0px`,
        }} />;
}
