import type { EquipmentId } from "@/game/equipment/equipment";
import type { ItemId } from "@/game/inventory/inventory";

/** Slot contents are a layout only; selected equipment and item counts stay in their existing owners. */
export type HotbarToolId = Exclude<EquipmentId, "log" | "none">;
export type HotbarSlot = { type: "tool"; id: HotbarToolId } | { type: "item"; id: ItemId } | null;

/** Matches the eight-cell wooden row at the bottom of the original Slots.png sheet. */
export const HOTBAR_SLOTS = [
    { type: "tool", id: "axe" },
    { type: "tool", id: "rod" },
    { type: "tool", id: "net" },
    { type: "tool", id: "flute" },
    { type: "tool", id: "shovel" },
    { type: "item", id: "wood" },
    null,
    null,
] as const satisfies readonly HotbarSlot[];
