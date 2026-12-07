import Phaser from "phaser";
import { DEPTH_CONFIG } from "../config/depth-config";

export type LampDarknessCutout = {
    x: number;
    y: number;
    radius: number;
    feather: number;
};

const MAX_LAMP_CUTOUTS = 4;
const OVERCAST_FRAGMENT = `
precision mediump float;
uniform vec2 uMapSize;
uniform vec3 uTintColor;
uniform float uTintAlpha;
uniform float uLampPower;
uniform float uCloudTime;
uniform vec4 uLamp0;
uniform vec4 uLamp1;
uniform vec4 uLamp2;
uniform vec4 uLamp3;
varying vec2 outTexCoord;

float cloudHash(vec2 point) {
    vec2 value = fract(point * vec2(123.34, 456.21));
    value += vec2(dot(value, value + vec2(45.32)));
    return fract(value.x * value.y);
}

float cloudNoise(vec2 point) {
    vec2 cell = floor(point);
    vec2 blend = fract(point);
    blend = blend * blend * (3.0 - 2.0 * blend);
    float lower = mix(cloudHash(cell), cloudHash(cell + vec2(1.0, 0.0)), blend.x);
    float upper = mix(cloudHash(cell + vec2(0.0, 1.0)), cloudHash(cell + vec2(1.0, 1.0)), blend.x);
    return mix(lower, upper, blend.y);
}

// Broad moving shade only: the shader never draws cloud shapes or cloud sprites.
float movingCloudShadow(vec2 position) {
    vec2 drift = vec2(uCloudTime * 0.018, -uCloudTime * 0.006);
    vec2 samplePoint = position / vec2(640.0, 400.0) + drift;
    float broad = cloudNoise(samplePoint);
    float softDetail = cloudNoise(samplePoint * 1.75 + vec2(11.2, -4.7));
    return broad * 0.78 + softDetail * 0.22;
}

float darknessAtLamp(vec2 position, vec4 lamp) {
    if (lamp.z <= 0.0) return 1.0;
    float distanceFromLamp = length(position - lamp.xy);
    return mix(1.0, smoothstep(lamp.z - lamp.w, lamp.z, distanceFromLamp), uLampPower);
}

void main() {
    vec2 mapPosition = vec2(outTexCoord.x * uMapSize.x, (1.0 - outTexCoord.y) * uMapSize.y);
    float darkness = 1.0;
    darkness = min(darkness, darknessAtLamp(mapPosition, uLamp0));
    darkness = min(darkness, darknessAtLamp(mapPosition, uLamp1));
    darkness = min(darkness, darknessAtLamp(mapPosition, uLamp2));
    darkness = min(darkness, darknessAtLamp(mapPosition, uLamp3));
    float shadowAmount = smoothstep(0.46, 0.64, movingCloudShadow(mapPosition));
    float shadowAlpha = shadowAmount * 0.22 * (1.0 - uLampPower);
    float combinedAlpha = shadowAlpha + uTintAlpha * (1.0 - shadowAlpha);
    vec3 shadowColor = vec3(0.12, 0.15, 0.18);
    vec3 overlayColor = mix(uTintColor, shadowColor, shadowAlpha / max(combinedAlpha, 0.001));
    float alpha = combinedAlpha * darkness;
    // Phaser uses premultiplied-alpha blending for Shader game objects.
    gl_FragColor = vec4(overlayColor * alpha, alpha);
}
`;

/** A shared time-of-day tint with soft drifting shade and optional lamp cutouts. */
export class OvercastAtmosphere {
    readonly #shade: Phaser.GameObjects.Shader;
    readonly #mapSize: [number, number];
    #tintColor = 0x72808d;
    #tintAlpha = 0.12;
    #lampPower = 0;
    #elapsedMs = 0;
    #lampCutouts: LampDarknessCutout[] = [];

    constructor(scene: Phaser.Scene, width: number, height: number) {
        this.#mapSize = [width, height];
        this.#shade = scene.add.shader({
            name: "overcast-color-wash",
            fragmentSource: OVERCAST_FRAGMENT,
            setupUniforms: (setUniform: (name: string, value: number | number[]) => void) => {
                const r = ((this.#tintColor >> 16) & 0xff) / 255;
                const g = ((this.#tintColor >> 8) & 0xff) / 255;
                const b = (this.#tintColor & 0xff) / 255;
                setUniform("uMapSize", this.#mapSize);
                setUniform("uTintColor", [r, g, b]);
                setUniform("uTintAlpha", this.#tintAlpha);
                setUniform("uLampPower", this.#lampPower);
                setUniform("uCloudTime", this.#elapsedMs / 1_000);
                for (let index = 0; index < MAX_LAMP_CUTOUTS; index += 1) {
                    const cutout = this.#lampCutouts[index];
                    setUniform(`uLamp${index}`, cutout
                        ? [cutout.x, cutout.y, cutout.radius, cutout.feather]
                        : [0, 0, 0, 1]);
                }
            },
        }, width / 2, height / 2, width, height)
            .setName("overcast-color-wash")
            .setDepth(DEPTH_CONFIG.OVERCAST);
    }

    /** Drift the diffuse cloud-shadow field slowly across the map; no cloud art is rendered. */
    public update(deltaMs: number): void {
        if (Number.isFinite(deltaMs) && deltaMs > 0) this.#elapsedMs += deltaMs;
    }

    /** Supply the existing lamp positions; the transparent holes track their night lighting. */
    public setLampCutouts(cutouts: readonly LampDarknessCutout[]): void {
        this.#lampCutouts = cutouts.slice(0, MAX_LAMP_CUTOUTS).map((cutout) => ({ ...cutout }));
    }

    /** Smooth color-grade updates also fade the darkness exclusion in with the lamps. */
    public setTint(color: number, alpha: number, lampPower = 0): void {
        this.#tintColor = color;
        this.#tintAlpha = Math.max(0, Math.min(1, alpha));
        this.#lampPower = Math.max(0, Math.min(1, lampPower));
    }

    public destroy(): void {
        this.#shade.destroy();
        this.#lampCutouts.length = 0;
    }
}
