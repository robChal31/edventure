import type Phaser from "phaser";
import { playerCameraZoom, type CameraRect } from "./camera-framing";

/** Plain clamped follow for fishing. Only player position and viewport size affect the view. */
export class FishingCamera {
    #camera: Phaser.Cameras.Scene2D.Camera;
    #destroyed = false;
    #resize = () => this.#fit();

    constructor(
        private scene: Pick<Phaser.Scene, "cameras" | "scale">,
        private target: { x: number; y: number },
        private map: CameraRect,
    ) {
        this.#camera = scene.cameras.main;
        this.#camera.resetFX();
        this.#camera.stopFollow();
        this.#camera.setOrigin(0.5, 0.5);
        this.#camera.setDeadzone();
        this.#camera.setBounds(map.x, map.y, map.width, map.height);
        this.#fit();
        // Native follow centers the player, then Phaser clamps each axis at the map edge.
        // No trailing lerp, panel offset, animation bounds, or activity-dependent zoom.
        this.#camera.startFollow(target, true, 1, 1, 0, 0);
        scene.scale.on("resize", this.#resize);
    }

    #fit(): void {
        if (this.#destroyed) return;
        const { width, height } = this.scene.scale;
        if (width <= 0 || height <= 0 || !Number.isFinite(width + height)) return;
        this.#camera.setViewport(0, 0, width, height);
        // Keep native pixels readable and the viewport inside the map. Recompute only on resize.
        this.#camera.setZoom(playerCameraZoom(width, height, this.map.width, this.map.height));
        this.#camera.centerOn(this.target.x, this.target.y);
    }

    destroy(): void {
        if (this.#destroyed) return;
        this.#destroyed = true;
        this.scene.scale.off("resize", this.#resize);
        this.#camera.stopFollow();
    }
}
