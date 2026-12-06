import Phaser from "phaser";
import { DEPTH_CONFIG } from "../config/depth-config";

/** A gentle cool-gray wash for the Hub, without any cloud sprites. */
export class OvercastAtmosphere {
    readonly #shade: Phaser.GameObjects.Rectangle;

    constructor(scene: Phaser.Scene, width: number, height: number) {
        this.#shade = scene.add.rectangle(width / 2, height / 2, width, height, 0x72808d, 0.12)
            .setName("overcast-color-wash")
            .setDepth(DEPTH_CONFIG.OVERCAST);
    }

    /** Smooth color-grade updates keep the Hub readable through dawn and night. */
    public setTint(color: number, alpha: number): void {
        this.#shade.setFillStyle(color, Math.max(0, Math.min(1, alpha)));
    }

    public destroy(): void {
        this.#shade.destroy();
    }
}
