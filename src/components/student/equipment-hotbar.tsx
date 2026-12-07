"use client";

import { useEffect, useId, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useI18n } from "@/i18n/provider";
import { EQUIPMENT, INVENTORY_SLOTS, toggleEquipmentSelection, type EquipmentId, type EquipmentState } from "@/game/equipment/equipment";
import { ITEM_DEFINITIONS, type InventoryItems } from "@/game/inventory/inventory";
import { HOTBAR_SLOTS } from "@/game/hotbar/hotbar";
import PixelSprite from "@/components/ui/pixel-sprite";
import HudIcon from "@/components/ui/hud-icon";
import { ItemIcon } from "./inventory-panel";

function EquipmentIcon({ id }: { id: EquipmentId }) {
    const icon = EQUIPMENT[id].icon;
    if (!icon) return <span className="equipment-hotbar-empty-icon" aria-hidden="true">—</span>;
    // Crop one authored frame from the original RPG tool spritesheet.
    return <PixelSprite source={icon} size={32} className="equipment-hotbar-icon" />;
}

function isTextEntry(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

function keepButtonActivationOutOfGame(event: ReactKeyboardEvent<HTMLButtonElement>): void {
    if (event.key === " " || event.key === "Enter") event.stopPropagation();
}

/** The original eight wooden slots in a collapsible, keyboard-accessible bottom drawer. */
export default function EquipmentHotbar({ state, items, onEquip, onInventoryOpen, suspended = false }: {
    state: EquipmentState;
    items: InventoryItems;
    onEquip: (id: EquipmentId) => void;
    onInventoryOpen: (open: boolean) => void;
    suspended?: boolean;
}) {
    const { t } = useI18n();
    const panelId = useId();
    const [drawerOpen, setDrawerOpen] = useState(true);

    useEffect(() => {
        if (suspended) return;
        const selectSlot = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || isTextEntry(event.target)) return;
            const index = Number(event.key) - 1;
            if (!Number.isInteger(index) || index < 0 || index >= HOTBAR_SLOTS.length || state.locked) return;
            const slot = HOTBAR_SLOTS[index];
            if (!slot) return;
            event.preventDefault();
            if (slot.type === "tool") {
                if (EQUIPMENT[slot.id].available) onEquip(toggleEquipmentSelection(state.equipped, slot.id));
            } else {
                onInventoryOpen(true);
            }
        };
        document.addEventListener("keydown", selectSlot);
        return () => document.removeEventListener("keydown", selectSlot);
    }, [onEquip, onInventoryOpen, state.equipped, state.locked, suspended]);

    return <div className="equipment-drawer" data-testid="equipment-drawer" data-open={drawerOpen}>
        <button type="button" className="equipment-drawer-toggle" aria-expanded={drawerOpen} aria-controls={panelId}
            aria-label={t(drawerOpen ? "Hide equipment" : "Show equipment")}
            onMouseDown={event => event.preventDefault()} onKeyDown={keepButtonActivationOutOfGame}
            onClick={() => setDrawerOpen(value => !value)}>
            <HudIcon name={drawerOpen ? "arrowDown" : "arrowUp"} size={16} />
        </button>
        <div id={panelId} className="equipment-drawer-panel" data-open={drawerOpen}>
            <div className="equipment-hotbar" data-testid="equipment-hotbar" role="group" aria-label={t("Tools and items")}
                style={{ backgroundImage: `url("${INVENTORY_SLOTS}")` }}>
                <div className="equipment-hotbar-slots" hidden={!drawerOpen}>
                    {HOTBAR_SLOTS.map((slot, index) => {
                        const number = index + 1;
                        if (!slot) return <span key={`empty-${number}`} aria-hidden="true" />;

                        if (slot.type === "tool") {
                            const tool = EQUIPMENT[slot.id];
                            const selected = state.equipped === slot.id;
                            const label = t("Slot {value0}: {value1}", { value0: number, value1: t(tool.label) });
                            return <button key={slot.id} type="button" className="equipment-hotbar-slot" disabled={state.locked || suspended || !tool.available}
                                onMouseDown={(event) => event.preventDefault()} onKeyDown={keepButtonActivationOutOfGame}
                                aria-label={label} aria-pressed={selected} aria-keyshortcuts={String(number)}
                                title={!tool.available ? t(tool.hint) : state.locked ? t("Wait for the action to finish before switching tools") : selected ? t("Click again to put away {value0}", { value0: t(tool.label) }) : t(tool.hint)}
                                onClick={() => onEquip(toggleEquipmentSelection(state.equipped, slot.id))}>
                                <EquipmentIcon id={slot.id} />
                                <span className="equipment-hotbar-key" aria-hidden="true">{number}</span>
                            </button>;
                        }

                        return <button key={`item-${slot.id}`} type="button" className="equipment-hotbar-slot equipment-hotbar-item"
                            onMouseDown={(event) => event.preventDefault()} onKeyDown={keepButtonActivationOutOfGame}
                            aria-disabled={suspended} aria-label={t("Slot {value0}: {value1} wood logs. Open inventory", { value0: number, value1: items.wood })}
                            aria-keyshortcuts={String(number)} aria-haspopup="dialog" title={t("Open inventory")}
                            onClick={() => { if (!suspended) onInventoryOpen(true); }}>
                            <ItemIcon />
                            <span className="equipment-hotbar-key" aria-hidden="true">{number}</span>
                            <span className="equipment-hotbar-count" aria-hidden="true" data-testid="hotbar-wood-count">{items.wood}</span>
                            <span className="sr-only">{t(ITEM_DEFINITIONS[slot.id].label)}</span>
                        </button>;
                    })}
                </div>
            </div>
        </div>
    </div>;
}
