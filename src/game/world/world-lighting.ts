import type Phaser from "phaser";
import { WORLD_CONFIG } from "../config/world-config";
import { sampleDayLighting } from "./day-night-cycle";
import type { LampDarknessCutout, OvercastAtmosphere } from "./overcast-atmosphere";
import type { WorldObject } from "./world-object";
import type { WorldMap } from "./world-map";

// Phaser Light objects shade lit map art through the lighting filter; unlike
// PointLight game objects, they do not draw a glow sprite over the tiles.
// Keep their reach local so the background stays readable. Both sheets use
// frame 0 for the unlit lamp and frame 1 for the existing lit artwork.
const LAMP_LIGHTS = [
    { layer: "street_lamp", color: 0xfff0d7, radius: 56, intensity: 0.45, litFrame: 1 },
    { layer: "street_lamp_2", color: 0xfff0d7, radius: 48, intensity: 0.42, litFrame: 1 },
] as const;
const LAMP_RADIUS_SCALE = 1.5;
const LAMP_FRAME_THRESHOLD = 0.01;

type LightableGameObject = Phaser.GameObjects.GameObject & {
    setLighting?: (enabled: boolean) => unknown;
};
type FrameableGameObject = LightableGameObject & {
    frame: Phaser.Textures.Frame;
    lighting?: boolean;
    setFrame: (frame: string | number, updateSize?: boolean, updateOrigin?: boolean) => unknown;
};
type LampArtwork = {
    gameObject: FrameableGameObject;
    unlitFrame: string | number;
    litFrame: number;
    wasLightingEnabled: boolean | undefined;
};
type LampLight = {
    light: Phaser.GameObjects.Light;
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

function getFrameableLamp(object: Phaser.GameObjects.GameObject): FrameableGameObject | undefined {
    const candidate = object as Partial<FrameableGameObject>;
    if (!candidate.frame || typeof candidate.setFrame !== "function") return undefined;
    return object as FrameableGameObject;
}

function getUintColor({ r, g, b }: { r: number; g: number; b: number }): number {
    const toByte = (value: number) => Math.max(0, Math.min(255, Math.round(value * 255)));
    return (toByte(r) << 16) | (toByte(g) << 8) | toByte(b);
}

/** Applies shared time-of-day lighting, adding local light only for authored street lamps. */
export class WorldLighting {
    readonly #scene: Phaser.Scene;
    readonly #atmosphere: OvercastAtmosphere;
    readonly #lamps: LampLight[] = [];
    readonly #lampArtwork: LampArtwork[] = [];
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

        // Light this map's authored tile layers, static and animated map art,
        // and actors. Select lamp frames only where matching objects are authored.
        worldMap.map.layers.forEach(({ name }) => worldMap.getLayer(name)?.setLighting(true));
        worldObjects.forEach(({ gameObject }) => {
            const lamp = LAMP_LIGHTS.find(({ layer }) => gameObject.name === layer);
            const artwork = lamp ? getFrameableLamp(gameObject) : undefined;
            if (lamp && artwork) {
                this.#lampArtwork.push({
                    gameObject: artwork,
                    unlitFrame: artwork.frame.name,
                    litFrame: lamp.litFrame,
                    wasLightingEnabled: typeof artwork.lighting === "boolean" ? artwork.lighting : undefined,
                });
                // Keep the hand-painted lit pixels crisp instead of dimming the bulb with the night grade.
                (gameObject as LightableGameObject).setLighting?.(false);
                return;
            }
            enableObjectLighting(gameObject);
        });
        mapSprites.forEach(enableObjectLighting);
        actors.forEach(enableObjectLighting);

        const lampCutouts: LampDarknessCutout[] = [];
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
                const lightRadius = radius * LAMP_RADIUS_SCALE * WORLD_CONFIG.scale;
                const light = scene.lights.addLight(lightX, lightY, lightRadius, color, 0, lightRadius * 0.5);
                lampCutouts.push({
                    x: lightX,
                    y: lightY,
                    radius: lightRadius * 0.72,
                    feather: lightRadius * 0.28,
                });
                this.#lamps.push({ light, peakIntensity: intensity });
            });
        });

        this.#atmosphere.setLampCutouts(lampCutouts);
        this.update(initialMinuteOfDay);
    }

    /** Apply one smooth sample each frame; Phaser delta keeps the cycle frame-rate independent. */
    public update(minuteOfDay: number): void {
        const lighting = sampleDayLighting(minuteOfDay);
        this.#scene.lights.setAmbientColor(lighting.ambientColor);
        const lampPower = this.#lamps.length > 0 ? lighting.lampIntensity : 0;
        this.#atmosphere.setTint(lighting.tintColor, lighting.tintAlpha, lampPower);

        this.#lamps.forEach(({ light, peakIntensity }) => {
            light.setIntensity(peakIntensity * lighting.lampIntensity);
        });

        const isLampLit = lighting.lampIntensity > LAMP_FRAME_THRESHOLD;
        this.#lampArtwork.forEach(({ gameObject, unlitFrame, litFrame }) => {
            const frame = isLampLit ? litFrame : unlitFrame;
            if (String(gameObject.frame.name) !== String(frame)) gameObject.setFrame(frame, false, false);
        });
    }

    public destroy(): void {
        this.#lamps.forEach(({ light }) => this.#scene.lights.removeLight(light));
        this.#lampArtwork.forEach(({ gameObject, unlitFrame, wasLightingEnabled }) => {
            gameObject.setFrame(unlitFrame, false, false);
            if (wasLightingEnabled !== undefined) gameObject.setLighting?.(wasLightingEnabled);
        });
        this.#lamps.length = 0;
        this.#lampArtwork.length = 0;
        this.#scene.lights.setAmbientColor(this.#previousAmbientColor);
        if (!this.#wasEnabled) this.#scene.lights.disable();
    }
}
