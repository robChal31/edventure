import Phaser from "phaser";
import { Player } from "../game-objects/player/player";
import { WanderingNpc } from "../game-objects/npc/wandering-npc";
import { WorldMap } from "../world/world-map";
import { WorldObject } from "../world/world-object";
import { WORLD_CONFIG } from "../config/world-config";
import { DEPTH_CONFIG } from "../config/depth-config";
import { getOpaqueBounds } from "../common/texture/opaque-bounds";
import { readTiledCollisionRectangles } from "../world/tiled-collision";
import { uniquePairs } from "./unique-pairs";

export class CollisionSystem {
    #tiledBodies: Phaser.GameObjects.Rectangle[] = [];

    constructor(
        private scene: Phaser.Scene,
        private player: Player,
        private worldMap: WorldMap,
        private objects: readonly WorldObject[],
        private animationSprites: readonly Phaser.GameObjects.Sprite[] = [],
        private additionalActors: readonly WanderingNpc[] = [],
        private wildlifeActors: readonly WanderingNpc[] = []
    ) {}

    #actors(): Phaser.Physics.Arcade.Sprite[] {
        return [this.player, ...this.additionalActors, ...this.wildlifeActors];
    }

    #collideActorsWith(body: Phaser.GameObjects.GameObject): void {
        const colliders = this.#actors().map((actor) => this.scene.physics.add.collider(actor, body));
        body.once("destroy", () => colliders.forEach((collider) => collider.destroy()));
    }

    public setup(): void {
        this.#setupWorldCollision();
        this.#setupWaterCollision();
        this.#setupFenceCollision(); 
        this.#setupHigherGroundEdgeCollision(); 
        this.#setupObjectCollision();
        this.#setupAnimationCollision();
        this.#setupActorCollision();
        // Authored geometry is additive: never replace or resize automatic object bodies.
        this.#setupTiledCollision();
    }

    #setupActorCollision(): void {
        const wanderers = [...this.additionalActors, ...this.wildlifeActors];
        wanderers.forEach((actor) => this.scene.physics.add.collider(this.player, actor));
        uniquePairs(wanderers).forEach(([first, second]) => {
            this.scene.physics.add.collider(first, second, () => {
                first.reactToNpcCollision(second);
                second.reactToNpcCollision(first);
            });
        });
    }

    #setupTiledCollision(): void {
        readTiledCollisionRectangles(this.worldMap.map.objects, WORLD_CONFIG.scale).forEach((bounds) => {
            const body = this.scene.add.rectangle(bounds.x, bounds.y, bounds.width, bounds.height)
                .setOrigin(0, 0).setVisible(false).setName(`tiled-collision-${bounds.layer}-${bounds.objectId}`);
            this.scene.physics.add.existing(body, true);
            this.#collideActorsWith(body);
            this.#tiledBodies.push(body);
        });
    }

    #setupWorldCollision(): void {
        this.#actors().forEach((actor) => actor.setCollideWorldBounds(true));
    }

    #setupWaterCollision(): void {
        // Every layer defined as water blocks walking (shallow + deep).
        this.worldMap.waterLayers.forEach((waterLayer) => {
            this.#actors().forEach((actor) => this.scene.physics.add.collider(actor, waterLayer));
        });
    }

    #setupFenceCollision(): void {
        const fenceLayer = this.worldMap.map.getLayer("fence")
            ?.tilemapLayer as Phaser.Tilemaps.TilemapLayer | undefined;

        // Some maps (e.g. the beach) deliberately have no fence.
        if (!fenceLayer) return;

        // Semua tile yang bukan -1 (empty) collidable
        fenceLayer.setCollisionByExclusion([-1]);

        this.#actors().forEach((actor) => this.scene.physics.add.collider(actor, fenceLayer));
    }

    #setupHigherGroundEdgeCollision(): void {
        // Boundary layers are optional and independent. A map with only a cliff
        // must still collide with it, even when it has no higher-ground layer.
        for (const name of new Set(["higher_ground_edge", "ground_cliff", ...this.worldMap.collisionLayerNames])) {
            const layer = this.worldMap.getLayer(name);
            if (!layer) continue;
            layer.setCollisionByExclusion([-1]);
            this.#actors().forEach((actor) => this.scene.physics.add.collider(actor, layer));
        }
    }

    #setupAnimationCollision(): void {
        this.animationSprites.forEach((sprite) => {
            if (!sprite.getData("collidable")) return;

            const collisionBody = this.#createCollisionBody(sprite);
            sprite.setData("collisionFootprint", collisionBody);

            sprite.once(Phaser.GameObjects.Events.DESTROY, () => collisionBody.destroy());
            this.#collideActorsWith(collisionBody);
        });
    }

    #setupObjectCollision(): void {
        this.objects.forEach((object) => {
            const gameObject = object.gameObject;
            if (gameObject.getData("atmosphere")) return;

            if (object.collidable?.collisionBody) {
                this.#collideActorsWith(object.collidable.collisionBody);
                return;
            }

            if (!(gameObject instanceof Phaser.GameObjects.Image)) {
                return;
            }

            const collisionBody = this.#createCollisionBody(gameObject);

            object.collidable = { collisionBody };
            gameObject.once("destroy", () => collisionBody.destroy());

            this.#collideActorsWith(collisionBody);
        });
    }

    #createCollisionBody(
        image: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite 
    ): Phaser.GameObjects.Rectangle {
        const opaqueBounds = getOpaqueBounds(
            image.texture,
            image.frame
        );

        let width: number;
        let height: number;
        let offsetX: number;
        let offsetY: number;

        if (opaqueBounds) {
            // Full opaque width, tapi bisa dipersempit dikit
            const widthRatio = 0.9;
            // Cuma 25% dari BAWAH opaque bounds
            const bottomHeightRatio = 0.25;

            const opaqueWorldX = opaqueBounds.x * WORLD_CONFIG.scale;
            const opaqueWorldY = opaqueBounds.y * WORLD_CONFIG.scale;
            const opaqueWorldW = opaqueBounds.width * WORLD_CONFIG.scale;
            const opaqueWorldH = opaqueBounds.height * WORLD_CONFIG.scale;

            width = opaqueWorldW * widthRatio;
            // Cuma ambil bagian bawah opaque bounds
            height = opaqueWorldH * bottomHeightRatio;

            // Center horizontal dari opaque bounds
            offsetX = opaqueWorldX + (opaqueWorldW - width) / 2;
            // Bottom dari opaque bounds
            offsetY = opaqueWorldY + opaqueWorldH - height;
        } else {
            // Fallback: cuma bagian bawah sprite
            width = image.displayWidth * 0.6;
            height = image.displayHeight * 0.15;
            offsetX = (image.displayWidth - width) / 2;
            offsetY = image.displayHeight - height;
        }

        // Image origin = (0, 1) → image.y = bottom sprite
        const bodyX = image.x + offsetX;
        const bodyY = image.y - image.displayHeight + offsetY;

        const body = this.scene.add.rectangle(
            bodyX,
            bodyY,
            width,
            height
        );

        body.setOrigin(0, 0);
        body.setVisible(false);

        this.scene.physics.add.existing(body, true);

        return body;
    }

    public initDebug(): void {
        const graphics = this.scene.add.graphics();
        graphics.setDepth(DEPTH_CONFIG.DEBUG);

        graphics.lineStyle(2, 0x00ff00, 1);

        this.objects.forEach(({ collidable }) => {
            const body = collidable?.collisionBody;
            if (!body) return;

            graphics.strokeRect(
                body.x,
                body.y,
                body.width,
                body.height
            );
        });

        // Cyan: exact Tiled-authored rectangles, alongside the existing green auto bodies.
        graphics.lineStyle(2, 0x38bdf8, 1);
        this.#tiledBodies.forEach((body) => graphics.strokeRect(body.x, body.y, body.width, body.height));

        // ⬇️ Debug render buat fence
        const fenceLayer = this.worldMap.map.getLayer("fence")
            ?.tilemapLayer as Phaser.Tilemaps.TilemapLayer | undefined;

        if (fenceLayer) {
            fenceLayer.renderDebug(graphics, {
                tileColor: null,
                collidingTileColor: new Phaser.Display.Color(255, 165, 0, 80),  // orange
                faceColor: new Phaser.Display.Color(255, 165, 0, 255),
            });
        }
    }
}