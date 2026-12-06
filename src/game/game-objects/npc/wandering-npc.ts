import Phaser from "phaser";
import type { Facing, Position } from "@/game/common/types";
import { DEPTH_CONFIG } from "../../config/depth-config";
import { chooseAvoidanceWaypoint } from "./avoidance-route";

export type NpcDirectionalAnimations = {
    idle: Record<Facing, string>;
    walk: Record<Facing, string>;
};

export type WanderingNpcConfig = {
    name: string;
    assetKey: string;
    position: Position;
    /** A closed, axis-aligned route, expressed in world pixels. */
    route: readonly Position[];
    animations: NpcDirectionalAnimations;
    speed?: number;
    mirrorLeft?: boolean;
    /** Mirror side-facing sprites for rightward travel when their source art faces left. */
    mirrorRight?: boolean;
    initialPauseMs?: number;
    /** Idle duration after each matching route waypoint, in milliseconds. */
    waypointPauseMs?: readonly number[];
    /** Wildlife does not need the character nameplate; residents default to visible. */
    showNameTag?: boolean;
};

const NPC_BODY = { width: 12, height: 8, offsetX: 10, offsetY: 16 } as const;
const ARRIVAL_TOLERANCE = 1.5;
const BLOCKED_TIMEOUT_MS = 1_800;
const COLLISION_PAUSE_MS = 520;
const COLLISION_REACTION_COOLDOWN_MS = 1_100;

/** A small, deterministic walking resident that stays on its authored route. */
export class WanderingNpc extends Phaser.Physics.Arcade.Sprite {
    readonly #route: readonly Position[];
    readonly #animations: NpcDirectionalAnimations;
    readonly #speed: number;
    readonly #mirrorLeft: boolean;
    readonly #mirrorRight: boolean;
    readonly #waypointPauseMs: readonly number[];
    readonly #nameTag: Phaser.GameObjects.Text | undefined;
    #facing: Facing;
    #targetIndex = 0;
    #idleUntil: number;
    #blockedFor = 0;
    #lastPosition: Position;
    #nextCollisionReactionAt = 0;
    #suspended = false;

    constructor(scene: Phaser.Scene, config: WanderingNpcConfig) {
        super(scene, config.position.x, config.position.y, config.assetKey, 0);
        this.#route = config.route;
        this.#animations = config.animations;
        this.#speed = config.speed ?? 28;
        this.#mirrorLeft = config.mirrorLeft ?? false;
        this.#mirrorRight = config.mirrorRight ?? false;
        this.#waypointPauseMs = config.waypointPauseMs ?? [];
        this.#facing = "down";
        this.#idleUntil = scene.time.now + (config.initialPauseMs ?? 500);
        this.#lastPosition = { x: config.position.x, y: config.position.y };

        scene.add.existing(this);
        scene.physics.add.existing(this);
        this.setName(config.name).setOrigin(0.5, 0.5).setScale(1);

        const body = this.body as Phaser.Physics.Arcade.Body;
        body.setSize(NPC_BODY.width, NPC_BODY.height);
        body.setOffset(NPC_BODY.offsetX, NPC_BODY.offsetY);
        this.setCollideWorldBounds(true);
        this.setDepth(body.bottom);

        this.#nameTag = config.showNameTag === false
            ? undefined
            : scene.add.text(config.position.x, config.position.y - 23, config.name, {
                fontFamily: '"Press Start 2P"',
                fontSize: "6px",
                color: "#fff8d5",
                stroke: "#172b25",
                strokeThickness: 2,
            }).setName(`${config.name.toLowerCase()}-name-tag`).setOrigin(0.5, 1).setDepth(DEPTH_CONFIG.WORLD_UI);
        this.once(Phaser.GameObjects.Events.DESTROY, () => this.#nameTag?.destroy());
        this.#play("idle", this.#facing);
    }

    /** Stop briefly and choose a route waypoint away from the wanderer we hit. */
    public reactToNpcCollision(other: WanderingNpc): void {
        if (!this.active || !other.active || this.#route.length < 2) return;

        const now = this.scene.time.now;
        if (now < this.#nextCollisionReactionAt) return;
        this.#nextCollisionReactionAt = now + COLLISION_REACTION_COOLDOWN_MS;

        const destinationIndex = chooseAvoidanceWaypoint(
            this.#route,
            { x: this.x, y: this.y },
            { x: other.x, y: other.y },
            this.#targetIndex
        );
        if (destinationIndex < 0) return;
        this.#targetIndex = destinationIndex;
        this.#idleUntil = now + COLLISION_PAUSE_MS;
        this.#blockedFor = 0;
        this.#lastPosition = { x: this.x, y: this.y };
        const body = this.body as Phaser.Physics.Arcade.Body;
        body.setVelocity(0, 0);

        const target = this.#route[destinationIndex];
        const dx = target.x - this.x;
        const dy = target.y - this.y;
        if (Math.abs(dx) > ARRIVAL_TOLERANCE) this.#facing = dx < 0 ? "left" : "right";
        else if (Math.abs(dy) > ARRIVAL_TOLERANCE) this.#facing = dy < 0 ? "up" : "down";
        this.#play("idle", this.#facing);
    }

    public update(time: number, delta: number, suspended = false): void {
        const body = this.body as Phaser.Physics.Arcade.Body;
        this.#nameTag?.setPosition(Math.round(this.x), Math.round(this.y - 23)).setVisible(this.active && this.visible);

        if (!this.active || suspended || this.#route.length === 0) {
            body.setVelocity(0, 0);
            this.#play("idle", this.#facing);
            this.#lastPosition = { x: this.x, y: this.y };
            this.#suspended = suspended;
            this.setDepth(body.bottom);
            return;
        }

        if (this.#suspended) {
            this.#idleUntil = Math.max(this.#idleUntil, time + 250);
            this.#suspended = false;
        }

        if (time < this.#idleUntil) {
            body.setVelocity(0, 0);
            this.#play("idle", this.#facing);
            this.#lastPosition = { x: this.x, y: this.y };
            this.setDepth(body.bottom);
            return;
        }

        const target = this.#route[this.#targetIndex];
        const dx = target.x - this.x;
        const dy = target.y - this.y;
        if (Math.abs(dx) <= ARRIVAL_TOLERANCE && Math.abs(dy) <= ARRIVAL_TOLERANCE) {
            body.setVelocity(0, 0);
            const arrivedIndex = this.#targetIndex;
            this.#targetIndex = (arrivedIndex + 1) % this.#route.length;
            const defaultPauseMs = 650 + (arrivedIndex % 3) * 180;
            this.#idleUntil = time + (this.#waypointPauseMs[arrivedIndex] ?? defaultPauseMs);
            this.#blockedFor = 0;
            this.#play("idle", this.#facing);
            this.#lastPosition = { x: this.x, y: this.y };
            this.setDepth(body.bottom);
            return;
        }

        // Waypoints are axis-aligned so the character never cuts a diagonal
        // corner through a building, tree, or water tile.
        if (Math.abs(dx) > ARRIVAL_TOLERANCE) {
            this.#facing = dx < 0 ? "left" : "right";
            const speed = Math.min(this.#speed, Math.abs(dx) * 1000 / Math.max(delta, 1));
            body.setVelocity(Math.sign(dx) * speed, 0);
        } else {
            this.#facing = dy < 0 ? "up" : "down";
            const speed = Math.min(this.#speed, Math.abs(dy) * 1000 / Math.max(delta, 1));
            body.setVelocity(0, Math.sign(dy) * speed);
        }
        this.#play("walk", this.#facing);

        const moved = Math.hypot(this.x - this.#lastPosition.x, this.y - this.#lastPosition.y);
        this.#blockedFor = moved < 0.02 ? this.#blockedFor + Math.min(delta, 100) : 0;
        this.#lastPosition = { x: this.x, y: this.y };
        if (this.#blockedFor >= BLOCKED_TIMEOUT_MS) {
            // A changed map or a collision may close a route segment; skip it
            // rather than pushing against the obstacle indefinitely.
            this.#targetIndex = (this.#targetIndex + 1) % this.#route.length;
            this.#idleUntil = time + 400;
            this.#blockedFor = 0;
            body.setVelocity(0, 0);
            this.#play("idle", this.#facing);
        }
        this.setDepth(body.bottom);
    }

    #play(state: "idle" | "walk", facing: Facing): void {
        const key = this.#animations[state][facing];
        this.setFlipX(
            (this.#mirrorLeft && facing === "left") ||
            (this.#mirrorRight && facing === "right")
        );
        if (this.anims.currentAnim?.key !== key || this.anims.isPaused) {
            this.play({ key, repeat: -1 }, true);
        }
    }
}
