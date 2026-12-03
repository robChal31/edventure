import type Phaser from "phaser";
import { DEPTH_CONFIG } from "@/game/config/depth-config";
import type { CricketChaseState } from "./cricket-chase";

/** One bounded world-space drawing; the cricket/net keep their original artwork. */
export class CricketChaseEffects {
    #graphics: Phaser.GameObjects.Graphics;
    readonly reducedMotion: boolean;
    constructor(scene: Phaser.Scene, reducedMotion = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true) {
        this.reducedMotion = reducedMotion;
        this.#graphics = scene.add.graphics().setName("cricket-chase-effects").setDepth(DEPTH_CONFIG.WORLD_UI - 3);
    }
    draw(s: CricketChaseState | null): void {
        const g = this.#graphics; g.clear().setVisible(Boolean(s));
        if (!s) return;
        g.setData({ pose: s.pose, canCatch: s.canCatch, hops: s.hops, destination: s.destination, reducedMotion: this.reducedMotion });
        const { x, y } = s.position, gold = 0xf6d17b, color = s.canCatch ? gold : s.pose === "hopping" ? 0xafd7dc : 0xe0e7bd;
        g.lineStyle(s.canCatch ? 1.6 : 1, color, 0.95).strokeEllipse(x, y + 3, 24, 12);
        if (s.canCatch) g.lineStyle(1, gold, 0.65).strokeEllipse(x, y + 3, 30, 17);
        if (s.destination) {
            const to = s.destination;
            g.lineStyle(1, color, 0.5);
            for (let i = 1; i < 6; i += 2) {
                const t = i / 6, end = (i + 0.65) / 6;
                g.lineBetween(x + (to.x - x) * t, y + (to.y - y) * t + 3, x + (to.x - x) * end, y + (to.y - y) * end + 3);
            }
            g.strokeEllipse(to.x, to.y + 3, 14, 7);
            // Readable grass rustle/landing tell, not a flashing marker or camera shake.
            const lean = this.reducedMotion || s.paused ? 0 : Math.sin(s.elapsedMs / 70) * 1.2;
            for (const dx of [-7, 0, 7]) {
                g.lineBetween(to.x + dx, to.y + 5, to.x + dx - 2 + lean, to.y - 2);
                g.lineBetween(to.x + dx, to.y + 5, to.x + dx + 3 + lean, to.y);
            }
        }
    }
    clear(): void { this.#graphics.clear().setVisible(false); }
    destroy(): void { this.#graphics.destroy(); }
}
