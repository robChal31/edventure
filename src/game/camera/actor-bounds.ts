import type Phaser from "phaser";
import type { CameraRect } from "./camera-framing";

type Sprite = Phaser.GameObjects.Sprite;

/**
 * Fishing sheets have large transparent margins. Use the native animation's visible-pixel
 * UNION (including the rod), not its empty 64x64 frame and not a different box every frame.
 * Hooked + roll share one union: holding/releasing the reel must not send the camera to
 * opposite sides of a panel. Each source frame is read once; DOM work is lazy/browser-only.
 */
export class CameraActorBounds {
    #frames = new WeakMap<Phaser.Textures.Frame, CameraRect>();
    #animations = new WeakMap<object, { originX: number; originY: number; bounds: CameraRect }>();
    #canvas?: HTMLCanvasElement;

    get(sprite: Sprite): CameraRect {
        let animation = sprite.anims.currentAnim;
        let companion: Phaser.Animations.Animation | undefined;
        const reel = /^fishing_(?:hooked|roll)_(down|back|side)$/.exec(animation?.key ?? "");
        if (reel) {
            const manager = sprite.anims.animationManager;
            const hooked = manager.get(`fishing_hooked_${reel[1]}`);
            const roll = manager.get(`fishing_roll_${reel[1]}`);
            if (hooked && roll) { animation = hooked; companion = roll; }
        }
        const family = animation ?? sprite.frame;
        let cached = this.#animations.get(family);
        if (!cached || cached.originX !== sprite.originX || cached.originY !== sprite.originY) {
            const frames = animation ? [...animation.frames, ...(companion?.frames ?? [])].map(frame => frame.frame) : [sprite.frame];
            let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
            for (const frame of frames) {
                const pixels = this.#pixels(frame);
                const x = pixels.x - frame.realWidth * sprite.originX, y = pixels.y - frame.realHeight * sprite.originY;
                left = Math.min(left, x); top = Math.min(top, y);
                right = Math.max(right, x + pixels.width); bottom = Math.max(bottom, y + pixels.height);
            }
            cached = { originX: sprite.originX, originY: sprite.originY, bounds: { x: left, y: top, width: right - left, height: bottom - top } };
            this.#animations.set(family, cached);
        }
        const local = cached.bounds;
        const x = sprite.flipX ? -local.x - local.width : local.x, y = sprite.flipY ? -local.y - local.height : local.y;
        const x1 = sprite.x + x * sprite.scaleX, x2 = x1 + local.width * sprite.scaleX;
        const y1 = sprite.y + y * sprite.scaleY, y2 = y1 + local.height * sprite.scaleY;
        return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
    }

    #pixels(frame: Phaser.Textures.Frame): CameraRect {
        const cached = this.#frames.get(frame);
        if (cached) return cached;
        let bounds = { x: 0, y: 0, width: frame.realWidth, height: frame.realHeight };
        try {
            const canvas = this.#canvas ??= document.createElement("canvas");
            canvas.width = frame.cutWidth; canvas.height = frame.cutHeight;
            const context = canvas.getContext("2d", { willReadFrequently: true });
            if (context) {
                context.drawImage(frame.source.image as CanvasImageSource, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight, 0, 0, frame.cutWidth, frame.cutHeight);
                const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
                let left = canvas.width, top = canvas.height, right = -1, bottom = -1;
                for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
                    if (!data[(y * canvas.width + x) * 4 + 3]) continue;
                    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
                }
                if (right >= left) bounds = { x: frame.x + left, y: frame.y + top, width: right - left + 1, height: bottom - top + 1 };
            }
        } catch { /* Unsupported/read-protected image: the complete native frame is the safe fallback. */ }
        this.#frames.set(frame, bounds);
        return bounds;
    }
}
