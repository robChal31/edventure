"use client";

import { useI18n } from "@/i18n/provider";
import type { InventoryItems } from "@/game/inventory/inventory";
import { INVENTORY_UI_SHEET, ITEM_DEFINITIONS } from "@/game/inventory/inventory";
import Modal from "@/components/ui/modal";

export function ItemIcon() {
    const item = ITEM_DEFINITIONS.wood;
    return <span className="inventory-item-icon" aria-hidden style={{ backgroundImage: `url("${item.icon}")`,
        backgroundSize: `${item.sheet.width * 2}px ${item.sheet.height * 2}px`,
        backgroundPosition: `${-item.frame.x * 2}px ${-item.frame.y * 2}px` }} />;
}

export default function InventoryPanel({ items, open, onOpenChange, visible = true }: {
    items: InventoryItems; open: boolean; onOpenChange: (open: boolean) => void; visible?: boolean;
}) {
    const { t } = useI18n();
    return <>
        <button hidden={!visible} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => onOpenChange(true)}
            aria-label={t("Inventory: {count} wood logs", { count: items.wood })} title={t("Inventory")}
            className="inventory-button">
            <span className="inventory-button-slot" aria-hidden="true" style={{ backgroundImage: `url("${INVENTORY_UI_SHEET}")` }}>
                <ItemIcon />
                <span className="inventory-button-count">{items.wood}</span>
            </span>
            <span className="inventory-button-label">{t("Inventory")}</span>
            <span className="sr-only" aria-live="polite">{t("Inventory: {count} wood logs", { count: items.wood })}</span>
        </button>
        <Modal open={open} title={t("Your inventory")} onClose={() => onOpenChange(false)} panelClassName="inventory-modal-panel">
            <p className="inventory-intro">{t("Click dropped logs in the world to put them in your bag. Collecting is optional and never changes your quiz score.")}</p>
            <div className="inventory-log-card">
                <div role="img" aria-label={t("Inventory: {count} wood logs", { count: items.wood })}
                    className="inventory-log-panel" style={{ backgroundImage: `url("${INVENTORY_UI_SHEET}")` }}>
                    <ItemIcon />
                    <span className="inventory-log-count" aria-hidden="true" data-testid="inventory-wood">{items.wood}</span>
                </div>
                <div className="inventory-log-copy">
                    <p className="inventory-log-title">{t("Wood logs")}</p>
                    <p className="inventory-log-description">{t("Collected from trees and bushes")}</p>
                </div>
            </div>
            <p className="inventory-note">{t("Your bag follows you between maps. Student items are saved on this browser; previews are temporary.")}</p>
        </Modal>
    </>;
}
