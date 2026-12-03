import type Phaser from "phaser";
import { DEPTH_CONFIG } from "@/game/config/depth-config";

type Pulse = { x: number; y: number; age: number; color: number; size: number };
/** One bounded world-space drawing, never camera shake, screen tint or a particle/timer per frog. */
export class SerenadeResonanceEffects {
    #graphics: Phaser.GameObjects.Graphics;
    #pulses: Pulse[] = [];
    #paused = false;
    constructor(private scene: Phaser.Scene, private reducedMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        this.#graphics = scene.add.graphics().setDepth(DEPTH_CONFIG.WORLD_UI - 4).setName("serenade-resonance");
    }
    pulse(point: { x: number; y: number }, kind: "call" | "echo" | "chorus" | "altar", strength = 0): void {
        if (this.#paused || !this.scene.cameras.main.worldView.contains(point.x, point.y)) return;
        if (this.#pulses.length >= 8) this.#pulses.shift();
        this.#pulses.push({ ...point, age: 0, color: kind === "call" ? 0xf2d799 : kind === "altar" ? 0xc2e4ad : 0xa7ebd0,
            size: (kind === "altar" ? 18 : 9) + Math.min(4, Math.max(0, strength)) * 2 });
        this.#draw();
    }
    setPaused(paused: boolean): void { this.#paused = paused; this.#graphics.setData("paused", paused); }
    update(delta: number): void {
        if (this.#paused || !Number.isFinite(delta) || delta <= 0) return;
        this.#pulses.forEach(pulse => { pulse.age += Math.min(delta, 100); });
        this.#pulses = this.#pulses.filter(pulse => pulse.age < 650);
        this.#draw();
    }
    #draw(): void {
        const g = this.#graphics; g.clear();
        this.#pulses.forEach(pulse => {
            const t = pulse.age / 650, radius = this.reducedMotion ? 7 : 4 + pulse.size * t;
            g.lineStyle(1, pulse.color, (1 - t) * 0.8);
            g.strokeEllipse(pulse.x, pulse.y, radius * 2, radius * 1.15);
        });
        g.setData({ pulses: this.#pulses.length, reducedMotion: this.reducedMotion });
    }
    clear(): void { this.#pulses = []; this.#graphics.clear().setData("pulses", 0); }
    destroy(): void { this.clear(); this.#graphics.destroy(); }
}
