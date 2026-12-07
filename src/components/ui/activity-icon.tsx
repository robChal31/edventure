import { EQUIPMENT, type EquipmentId } from "@/game/equipment/equipment";
import type { ActivityId } from "@/quiz/types";
import PixelSprite from "./pixel-sprite";

const ACTIVITY_TOOL: Readonly<Record<ActivityId, EquipmentId>> = {
    fishing: "rod",
    catching_bugs: "net",
    forest_serenade: "flute",
};

/** Reuse the activity's actual in-game tool artwork in quest cards and editors. */
export default function ActivityIcon({ activityId, size = 24, label }: {
    activityId: ActivityId;
    size?: number;
    label?: string;
}) {
    const icon = EQUIPMENT[ACTIVITY_TOOL[activityId]].icon;
    if (!icon) return null;
    return <PixelSprite source={icon} size={size} label={label} className="activity-icon" />;
}
