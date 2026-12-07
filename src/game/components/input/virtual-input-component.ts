import { KeyboardComponent } from "./keyboard-component";
import type { VirtualDirection } from "@/game/game-options";

/** Keyboard, touch, and click-to-move share one movement API and reset lifecycle. */
export class VirtualInputComponent extends KeyboardComponent {
    #directions = new Set<VirtualDirection>();
    #pointerVector: { x: number; y: number } | null = null;

    override get isUpDown(): boolean { return this.isEnabled && (super.isUpDown || this.#directions.has("up") || (this.#pointerVector?.y ?? 0) < 0); }
    override get isDownDown(): boolean { return this.isEnabled && (super.isDownDown || this.#directions.has("down") || (this.#pointerVector?.y ?? 0) > 0); }
    override get isLeftDown(): boolean { return this.isEnabled && (super.isLeftDown || this.#directions.has("left") || (this.#pointerVector?.x ?? 0) < 0); }
    override get isRightDown(): boolean { return this.isEnabled && (super.isRightDown || this.#directions.has("right") || (this.#pointerVector?.x ?? 0) > 0); }
    get pointerVector(): Readonly<{ x: number; y: number }> | null { return this.#pointerVector; }
    get hasManualMovement(): boolean {
        return this.isEnabled && (super.isUpDown || super.isDownDown || super.isLeftDown || super.isRightDown || this.#directions.size > 0);
    }

    /** Touch/gamepad-style directions remain independent from click-to-move directions. */
    setVirtualDirection(direction: VirtualDirection, pressed: boolean): void {
        if (pressed && this.isEnabled) this.#directions.add(direction);
        else this.#directions.delete(direction);
    }

    setPointerVector(vector: { x: number; y: number } | null): void {
        if (!vector || !this.isEnabled || !Number.isFinite(vector.x) || !Number.isFinite(vector.y)) {
            this.#pointerVector = null;
            return;
        }
        const length = Math.hypot(vector.x, vector.y);
        this.#pointerVector = length > 0 ? { x: vector.x / length, y: vector.y / length } : null;
    }

    override reset(): void {
        super.reset();
        this.#directions?.clear();
        this.#pointerVector = null;
    }
}
