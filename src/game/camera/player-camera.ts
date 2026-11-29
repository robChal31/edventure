import type Phaser from "phaser";

/** Integer zoom keeps native pixels readable, independent of the size of the authored map. */
export function playerCameraZoom(width: number, height: number): number {
    return Math.max(2, Math.floor(Math.min(width / 480, height / 270)));
}

/**
 * A player-centred view, not a fit-to-map overview. Camera bounds are deliberately
 * independent of physics bounds: even at a pier/map edge the player stays centred.
 * Unauthored space has a dark backdrop; no tiles/collisions are invented or extended.
 */
export class PlayerCamera {
    #bottomInset = 0;
    #destroyed = false;
    #resize = () => this.#frame();

    constructor(private scene: Pick<Phaser.Scene, "cameras" | "scale">, private target: { x: number; y: number }) {
        const camera = scene.cameras.main;
        camera.resetFX();
        camera.removeBounds();
        camera.setBackgroundColor("#101b24");
        // No trailing lerp/dead zone: movement scrolls the world, not the player's screen position.
        camera.startFollow(target, true, 1, 1);
        this.#frame();
        scene.scale.on("resize", this.#resize);
    }

    /** Reserve only the fixed reel footer. It never relocates/resizes the HTML panel. */
    setBottomInset(pixels: number): void {
        if (this.#destroyed) return;
        const value = Number.isFinite(pixels) ? Math.max(0, pixels) : 0;
        if (value === this.#bottomInset) return;
        this.#bottomInset = value;
        this.#frame();
    }

    #frame(): void {
        if (this.#destroyed) return;
        const { width, height } = this.scene.scale;
        if (width <= 0 || height <= 0) return;
        const camera = this.scene.cameras.main, zoom = playerCameraZoom(width, height);
        const footer = Math.min(this.#bottomInset, Math.max(0, height - 96));
        const offsetY = -footer / (2 * zoom);
        camera.setViewport(0, 0, width, height);
        camera.setZoom(zoom);
        // Phaser subtracts the follow offset in world units. Negative Y frames the
        // player at the centre of the visible play area above the fixed footer.
        camera.setFollowOffset(0, offsetY);
        camera.centerOn(this.target.x, this.target.y - offsetY);
    }

    destroy(): void {
        if (this.#destroyed) return;
        this.#destroyed = true;
        this.scene.scale.off("resize", this.#resize);
    }
}
