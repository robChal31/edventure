import type Phaser from "phaser";
import { WORLD_CONFIG } from "../config/world-config";
import { sampleDayLighting } from "./day-night-cycle";
import type { OvercastAtmosphere } from "./overcast-atmosphere";
import type { WorldObject } from "./world-object";
import type { WorldMap } from "./world-map";

// Only the four street lamps already authored in the Hub map receive light.
// Keep both the broad wash and the local halo deliberately faint.
const LAMP_LIGHTS = [
    { layer: "street_lamp", color: 0xffca7c, radius: 120, intensity: 0.16 },
    { layer: "street_lamp_2", color: 0xffd797, radius: 108, intensity: 0.14 },
] as const;
const LAMP_GLOW = { radius: 36, intensity: 0.06, attenuation: 0.76 } as const;

type LightableGameObject = Phaser.GameObjects.GameObject & {
    setLighting?: (enabled: boolean) => unknown;
};
type LampLighting = {
    diffuse: Phaser.GameObjects.Light;
    glow: Phaser.GameObjects.PointLight;
    peakIntensity: number;
};

function enableObjectLighting(object: Phaser.GameObjects.GameObject): void {
    const lightable = object as LightableGameObject;
    if (typeof lightable.setLighting === "function") lightable.setLighting(true);

    // Containers don't render themselves with the Light Filter. Enable it on
    // child images/sprites too (including the nested tree and bush art).
    const children = (object as Phaser.GameObjects.Container).list;
    if (Array.isArray(children)) children.forEach(enableObjectLighting);
}

function getUintColor({ r, g, b }: { r: number; g: number; b: number }): number {
    const toByte = (value: number) => Math.max(0, Math.min(255, Math.round(value * 255)));
    return (toByte(r) << 16) | (toByte(g) << 8) | toByte(b);
}

/** Applies the Hub's time-of-day color grade and restrained street-lamp light. */
export class HubLighting {
    readonly #scene: Phaser.Scene;
    readonly #atmosphere: OvercastAtmosphere;
    readonly #lights: Phaser.GameObjects.Light[] = [];
    readonly #glows: Phaser.GameObjects.PointLight[] = [];
    readonly #lamps: LampLighting[] = [];
    readonly #wasEnabled: boolean;
    readonly #previousAmbientColor: number;

    constructor(
        scene: Phaser.Scene,
        worldMap: WorldMap,
        worldObjects: readonly WorldObject[],
        mapSprites: readonly Phaser.GameObjects.Sprite[],
        actors: readonly Phaser.GameObjects.GameObject[],
        atmosphere: OvercastAtmosphere,
        initialMinuteOfDay: number
    ) {
        this.#scene = scene;
        this.#atmosphere = atmosphere;
        this.#wasEnabled = scene.lights.active;
        this.#previousAmbientColor = getUintColor(scene.lights.ambientColor);
        scene.lights.enable();

        // Light the authored Hub tile layers, static and animated map art, and
        // actors. The map's objects and tileset images are only read, not edited.
        worldMap.map.layers.forEach(({ name }) => worldMap.getLayer(name)?.setLighting(true));
        worldObjects.forEach(({ gameObject }) => enableObjectLighting(gameObject));
        mapSprites.forEach(enableObjectLighting);
        actors.forEach(enableObjectLighting);

        LAMP_LIGHTS.forEach(({ layer, color, radius, intensity }) => {
            const objectLayer = worldMap.map.getObjectLayer(layer);
            if (objectLayer?.visible === false) return;
            objectLayer?.objects.forEach((object) => {
                const { x, y, width, height } = object;
                if (
                    object.visible === false ||
                    typeof x !== "number" || typeof y !== "number" ||
                    typeof width !== "number" || typeof height !== "number" ||
                    !Number.isFinite(x + y + width + height) || width <= 0 || height <= 0
                ) return;
                const lightX = (x + width / 2) * WORLD_CONFIG.scale;
                const lightY = (y - height + 9) * WORLD_CONFIG.scale;
                const diffuse = scene.lights.addLight(lightX, lightY, radius * WORLD_CONFIG.scale, color, 0);
                const glow = scene.lights.addPointLight(
                    lightX,
                    lightY,
                    color,
                    LAMP_GLOW.radius * WORLD_CONFIG.scale,
                    0,
                    LAMP_GLOW.attenuation
                ).setDepth(lightY);
                this.#lights.push(diffuse);
                this.#glows.push(glow);
                this.#lamps.push({ diffuse, glow, peakIntensity: intensity });
            });
        });

        this.update(initialMinuteOfDay);
    }

    /** Apply one smooth sample each frame; Phaser delta keeps the cycle frame-rate independent. */
    public update(minuteOfDay: number): void {
        const lighting = sampleDayLighting(minuteOfDay);
        this.#scene.lights.setAmbientColor(lighting.ambientColor);
        this.#atmosphere.setTint(lighting.tintColor, lighting.tintAlpha);

        this.#lamps.forEach(({ diffuse, glow, peakIntensity }) => {
            diffuse.setIntensity(peakIntensity * lighting.lampIntensity);
            glow.intensity = LAMP_GLOW.intensity * lighting.lampIntensity;
            glow.setVisible(lighting.lampIntensity > 0.01);
        });
    }

    public destroy(): void {
        this.#lights.forEach((light) => this.#scene.lights.removeLight(light));
        this.#glows.forEach((glow) => glow.destroy());
        this.#lights.length = 0;
        this.#glows.length = 0;
        this.#lamps.length = 0;
        this.#scene.lights.setAmbientColor(this.#previousAmbientColor);
        if (!this.#wasEnabled) this.#scene.lights.disable();
    }
}
