import Phaser from "phaser";
import type { Facing, Position } from "@/game/common/types";
import {
    chooseCollisionYieldStep,
    chooseStuckRecoveryStep,
    getWaypointAxisDistance,
    hasWaypointProgress,
    shouldYieldOnCollision,
    type RouteDirection,
    type WaypointAxis,
} from "./avoidance-route";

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
};

const NPC_BODY = { width: 12, height: 8, offsetX: 10, offsetY: 16 } as const;
const ARRIVAL_TOLERANCE = 1.5;
const BLOCKED_TIMEOUT_MS = 1_500;
const STALLED_IDLE_ANIMATION_MS = 350;
const BLOCKED_RECOVERY_PAUSE_MS = 2_000;
const COLLISION_PAUSE_MS = 1_000;
const COLLISION_REACTION_COOLDOWN_MS = 2_000;
const DEFAULT_INITIAL_PAUSE_MS = 5_000;
const DEFAULT_WAYPOINT_PAUSE_MS = 8_000;
const DEFAULT_WAYPOINT_PAUSE_VARIATION_MS = 2_000;

/** A small, deterministic walking resident that stays on its authored route. */
export class WanderingNpc extends Phaser.Physics.Arcade.Sprite {
    readonly #route: readonly Position[];
    readonly #animations: NpcDirectionalAnimations;
    readonly #speed: number;
    readonly #mirrorLeft: boolean;
    readonly #mirrorRight: boolean;
    readonly #waypointPauseMs: readonly number[];
    #facing: Facing;
    #targetIndex = 0;
    #routeDirection: RouteDirection = 1;
    #idleUntil: number;
    #blockedFor = 0;
    #trackedTargetIndex = -1;
    #trackedMovementAxis: WaypointAxis | null = null;
    #bestTargetAxisDistance = Number.POSITIVE_INFINITY;
    #collisionReactionCooldowns = new Map<string, number>();
    #collisionYielding = false;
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
        this.#idleUntil = scene.time.now + (config.initialPauseMs ?? DEFAULT_INITIAL_PAUSE_MS);

        scene.add.existing(this);
        scene.physics.add.existing(this);
        this.setName(config.name).setOrigin(0.5, 0.5).setScale(1);

        const body = this.body as Phaser.Physics.Arcade.Body;
        body.setSize(NPC_BODY.width, NPC_BODY.height);
        body.setOffset(NPC_BODY.offsetX, NPC_BODY.offsetY);
        this.setCollideWorldBounds(true);
        this.setDepth(body.bottom);
        this.#play("idle", this.#facing);
    }

    /** Let one wanderer yield briefly along a neighboring safe route step. */
    public reactToNpcCollision(other: WanderingNpc): void {
        if (!this.active || !other.active || this.#route.length < 2 || other.#route.length === 0) return;

        const now = this.scene.time.now;
        if (now < (this.#collisionReactionCooldowns.get(other.name) ?? 0)) return;
        const selfPosition = { x: this.x, y: this.y };
        const otherPosition = { x: other.x, y: other.y };
        const selfTarget = this.#route[this.#targetIndex];
        const otherTarget = other.#route[other.#targetIndex];
        const shouldYield = shouldYieldOnCollision(
            this.name,
            other.name,
            this.#blockedFor >= STALLED_IDLE_ANIMATION_MS,
            other.#blockedFor >= STALLED_IDLE_ANIMATION_MS,
            { selfPosition, selfTarget, otherPosition, otherTarget }
        );
        if (!shouldYield) return;
        this.#collisionReactionCooldowns.set(other.name, now + COLLISION_REACTION_COOLDOWN_MS);

        const recovery = chooseCollisionYieldStep(
            this.#route,
            selfPosition,
            this.#targetIndex,
            this.#routeDirection
        );
        this.#targetIndex = recovery.targetIndex;
        this.#routeDirection = recovery.direction;
        this.#idleUntil = now + COLLISION_PAUSE_MS;
        this.#collisionYielding = true;
        // Rebase distance tracking without forgiving a persistent stall.
        this.#trackCurrentTargetProgress();
        const body = this.body as Phaser.Physics.Arcade.Body;
        body.setVelocity(0, 0);
        this.#faceToward(this.#route[this.#targetIndex]);
        this.#play("idle", this.#facing);
    }

    public update(time: number, delta: number, suspended = false): void {
        const body = this.body as Phaser.Physics.Arcade.Body;

        if (!this.active || suspended || this.#route.length === 0) {
            body.setVelocity(0, 0);
            this.#play("idle", this.#facing);
            this.#suspended = suspended;
            this.setDepth(body.bottom);
            return;
        }

        if (this.#suspended) {
            this.#idleUntil = Math.max(this.#idleUntil, time + 250);
            this.#resetStallTracking();
            this.#suspended = false;
        }

        if (time < this.#idleUntil) {
            body.setVelocity(0, 0);
            this.#play("idle", this.#facing);
            this.setDepth(body.bottom);
            return;
        }

        const target = this.#route[this.#targetIndex];
        const dx = target.x - this.x;
        const dy = target.y - this.y;
        if (Math.abs(dx) <= ARRIVAL_TOLERANCE && Math.abs(dy) <= ARRIVAL_TOLERANCE) {
            body.setVelocity(0, 0);
            const arrivedIndex = this.#targetIndex;
            const arrivedAfterYield = this.#collisionYielding;
            this.#targetIndex = (arrivedIndex + this.#routeDirection + this.#route.length) % this.#route.length;
            this.#resetStallTracking();
            const nextTarget = this.#route[this.#targetIndex];
            const nextLegMs = Math.hypot(nextTarget.x - this.x, nextTarget.y - this.y) /
                Math.max(this.#speed, 1) * 1_000;
            const defaultPauseMs = Math.max(
                DEFAULT_WAYPOINT_PAUSE_MS + (arrivedIndex % 3) * DEFAULT_WAYPOINT_PAUSE_VARIATION_MS,
                Math.ceil(nextLegMs * 2)
            );
            const waypointPauseMs = Math.max(this.#waypointPauseMs[arrivedIndex] ?? 0, defaultPauseMs);
            this.#idleUntil = time + (arrivedAfterYield ? COLLISION_PAUSE_MS : waypointPauseMs);
            this.#play("idle", this.#facing);
            this.setDepth(body.bottom);
            return;
        }

        const { axis: movementAxis, distance: targetAxisDistance } = getWaypointAxisDistance(dx, dy, ARRIVAL_TOLERANCE);
        const blockedSide = movementAxis === "x"
            ? (dx < 0 ? "left" : "right")
            : (dy < 0 ? "up" : "down");
        const bodyCollision = body.blocked[blockedSide] || body.touching[blockedSide] || body.wasTouching[blockedSide];
        if (this.#trackedTargetIndex !== this.#targetIndex || this.#trackedMovementAxis !== movementAxis) {
            this.#trackedTargetIndex = this.#targetIndex;
            this.#trackedMovementAxis = movementAxis;
            this.#bestTargetAxisDistance = targetAxisDistance;
            this.#blockedFor = 0;
        } else if (hasWaypointProgress(this.#bestTargetAxisDistance, targetAxisDistance)) {
            this.#bestTargetAxisDistance = targetAxisDistance;
            this.#blockedFor = 0;
        } else {
            const stallMultiplier = bodyCollision ? 2 : 1;
            this.#blockedFor += Math.min(delta, 100) * stallMultiplier;
        }

        if (this.#blockedFor >= BLOCKED_TIMEOUT_MS) {
            const recovery = chooseStuckRecoveryStep(this.#route.length, this.#targetIndex, this.#routeDirection);
            this.#targetIndex = recovery.targetIndex;
            this.#routeDirection = recovery.direction;
            this.#idleUntil = time + BLOCKED_RECOVERY_PAUSE_MS;
            this.#resetStallTracking();
            body.setVelocity(0, 0);
            this.#faceToward(this.#route[this.#targetIndex]);
            this.#play("idle", this.#facing);
            this.setDepth(body.bottom);
            return;
        }

        if (this.#blockedFor >= STALLED_IDLE_ANIMATION_MS && !this.#collisionYielding) {
            // Don't loop the walk animation against a wall while recovery is pending.
            body.setVelocity(0, 0);
            this.#play("idle", this.#facing);
            this.setDepth(body.bottom);
            return;
        }

        // Waypoints are axis-aligned so the character never cuts a diagonal
        // corner through a building, tree, or water tile.
        if (movementAxis === "x") {
            this.#facing = dx < 0 ? "left" : "right";
            const speed = Math.min(this.#speed, Math.abs(dx) * 1000 / Math.max(delta, 1));
            body.setVelocity(Math.sign(dx) * speed, 0);
        } else {
            this.#facing = dy < 0 ? "up" : "down";
            const speed = Math.min(this.#speed, Math.abs(dy) * 1000 / Math.max(delta, 1));
            body.setVelocity(0, Math.sign(dy) * speed);
        }
        this.#play("walk", this.#facing);
        this.setDepth(body.bottom);
    }

    #resetStallTracking(): void {
        this.#blockedFor = 0;
        this.#collisionYielding = false;
        this.#resetTargetProgress();
    }

    #trackCurrentTargetProgress(): void {
        const target = this.#route[this.#targetIndex];
        const { axis, distance } = getWaypointAxisDistance(target.x - this.x, target.y - this.y, ARRIVAL_TOLERANCE);
        this.#trackedTargetIndex = this.#targetIndex;
        this.#trackedMovementAxis = axis;
        this.#bestTargetAxisDistance = distance;
    }

    #resetTargetProgress(): void {
        this.#trackedTargetIndex = -1;
        this.#trackedMovementAxis = null;
        this.#bestTargetAxisDistance = Number.POSITIVE_INFINITY;
    }

    #faceToward(target: Position): void {
        const dx = target.x - this.x;
        const dy = target.y - this.y;
        if (Math.abs(dx) > ARRIVAL_TOLERANCE) this.#facing = dx < 0 ? "left" : "right";
        else if (Math.abs(dy) > ARRIVAL_TOLERANCE) this.#facing = dy < 0 ? "up" : "down";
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
