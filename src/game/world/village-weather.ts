import Phaser from "phaser";
import { DEPTH_CONFIG } from "../config/depth-config";
import { IntermittentRainCycle } from "./intermittent-rain-cycle";

const RAIN_DROP_COUNT = 72;
const RAIN_WIND_SPEED = 38;
const MAX_FRAME_DELTA_MS = 100;

type RainDrop = { x: number; y: number; length: number; speed: number };

function makeDrop(x: number, y: number): RainDrop {
    return {
        x,
        y,
        length: 7 + Math.random() * 5,
        speed: 250 + Math.random() * 100,
    };
}

/** Small, screen-space rain streaks that cycle in and out without cloud sprites or particle churn. */
export class VillageWeather {
    readonly #scene: Phaser.Scene;
    readonly #rain: Phaser.GameObjects.Graphics;
    readonly #cycle = new IntermittentRainCycle();
    readonly #drops: RainDrop[] = [];
    #showingRain = false;

    constructor(scene: Phaser.Scene) {
        this.#scene = scene;
        this.#rain = scene.add.graphics()
            .setName("intermittent-village-rain")
            .setScrollFactor(0)
            .setDepth(DEPTH_CONFIG.CLOUDS + 1)
            .setVisible(false);
    }

    public update(deltaMs: number): void {
        const raining = this.#cycle.advance(deltaMs);
        if (!raining) {
            if (this.#showingRain) this.#rain.clear().setVisible(false);
            this.#showingRain = false;
            return;
        }

        const camera = this.#scene.cameras.main;
        const width = camera.width;
        const height = camera.height;
        if (!this.#showingRain) {
            this.#drops.length = 0;
            for (let index = 0; index < RAIN_DROP_COUNT; index += 1) {
                this.#drops.push(makeDrop(Math.random() * width, Math.random() * height));
            }
            this.#rain.setVisible(true);
            this.#showingRain = true;
        }

        const delta = Math.min(deltaMs, MAX_FRAME_DELTA_MS) / 1_000;
        this.#rain.clear().lineStyle(1, 0xc3d9e4, 0.42);
        this.#drops.forEach((drop) => {
            drop.x -= RAIN_WIND_SPEED * delta;
            drop.y += drop.speed * delta;
            if (drop.y - drop.length > height || drop.x < -16) {
                Object.assign(drop, makeDrop(Math.random() * (width + 32), -Math.random() * 80 - drop.length));
            }
            this.#rain.lineBetween(drop.x, drop.y, drop.x - 2, drop.y + drop.length);
        });
    }

    public destroy(): void {
        this.#rain.destroy();
        this.#drops.length = 0;
    }
}
