import type Phaser from "phaser";
import { CameraActorBounds } from "./actor-bounds";
import { framePlayerCamera, type CameraOcclusion, type CameraRect } from "./camera-framing";

/** Bounded player-follow camera. UI may reframe the world, never move the player or HTML. */
export class PlayerCamera {
    #occlusions: readonly CameraOcclusion[] = [];
    #occlusionKey = "[]";
    #lastInput = "";
    #destroyed = false;
    #actorBounds = new CameraActorBounds();
    #update = () => this.#frame();

    constructor(
        private scene: Pick<Phaser.Scene, "cameras" | "scale" | "events">,
        private target: Phaser.GameObjects.Sprite,
        private map: CameraRect,
    ) {
        const camera = scene.cameras.main;
        camera.resetFX();
        camera.stopFollow();
        camera.setFollowOffset(0, 0);
        camera.roundPixels = true;
        camera.setBounds(map.x, map.y, map.width, map.height);
        this.#frame();
        scene.scale.on("resize", this.#update);
        // After physics/sprite updates, before rendering: no one-frame trailing camera.
        scene.events.on("postupdate", this.#update);
    }

    /** Normalized stage rectangles support CSS scaling, resize and native top-layer dialogs. */
    setOcclusions(rects: readonly CameraOcclusion[]): void {
        if (this.#destroyed) return;
        const valid = rects.filter(r => [r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0)
            .map(r => ({ x: r.x, y: r.y, width: r.width, height: r.height }));
        const key = JSON.stringify(valid);
        if (key === this.#occlusionKey) return;
        this.#occlusions = valid; this.#occlusionKey = key;
        this.#frame();
    }

    #frame(): void {
        if (this.#destroyed) return;
        const { width, height } = this.scene.scale;
        if (width <= 0 || height <= 0 || !Number.isFinite(width + height)) return;
        const actor = this.#actorBounds.get(this.target);
        const input = `${width},${height},${this.target.x},${this.target.y},${actor.x},${actor.y},${actor.width},${actor.height}:${this.#occlusionKey}`;
        if (input === this.#lastInput) return;
        this.#lastInput = input;
        const obstacles = this.#occlusions.map(r => ({ x: r.x * width, y: r.y * height, width: r.width * width, height: r.height * height }));
        const frame = framePlayerCamera({ width, height, map: this.map, target: this.target, actor, obstacles });
        const camera = this.scene.cameras.main;
        camera.setViewport(0, 0, width, height);
        camera.setZoom(frame.zoom);
        camera.centerOn(frame.x, frame.y);
    }

    destroy(): void {
        if (this.#destroyed) return;
        this.#destroyed = true;
        this.scene.scale.off("resize", this.#update);
        this.scene.events.off("postupdate", this.#update);
    }
}
