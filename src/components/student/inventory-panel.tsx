"use client";

import { useI18n } from "@/i18n/provider";
import type { InventoryItems } from "@/game/inventory/inventory";
import { INVENTORY_UI_SHEET, ITEM_DEFINITIONS } from "@/game/inventory/inventory";
import Modal from "@/components/ui/modal";
import PixelSprite from "@/components/ui/pixel-sprite";

export function ItemIcon() {
    const item = ITEM_DEFINITIONS.wood;
    return <PixelSprite className="inventory-item-icon" source={{ url: item.icon, width: item.sheet.width, height: item.sheet.height,
        x: item.frame.x, y: item.frame.y, frameWidth: item.frame.width, frameHeight: item.frame.height }} size={32} />;
}

/** The hotbar opens this detail view; its count is supplied by the existing inventory owner. */
export default function InventoryPanel({ items, open, onOpenChange }: {
    items: InventoryItems; open: boolean; onOpenChange: (open: boolean) => void;
}) {
    const { t } = useI18n();
    return <Modal open={open} title={t("Your inventory")} onClose={() => onOpenChange(false)} panelClassName="inventory-modal-panel">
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
    </Modal>;
}
