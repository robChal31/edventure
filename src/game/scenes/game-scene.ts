
import { ASSET_KEYS } from "../common/assets";
import { VirtualInputComponent } from "../components/input/virtual-input-component";
import { ClickMovement, ClickWalkGrid, type WalkBounds, type WalkPoint } from "../movement/click-walk";
import { WORLD_CONFIG } from "../config/world-config";
import { DEBUG_CONFIG } from "../config/debug-config";
import { DEPTH_CONFIG } from "../config/depth-config";
import { Player } from "../game-objects/player/player";
import { WanderingNpc } from "../game-objects/npc/wandering-npc";
import { createVillageNpcConfigs } from "../game-objects/npc/village-npc-config";
import { createAnimalWanderingConfigs } from "../world/animal-wandering-config";
import { OvercastAtmosphere } from "../world/overcast-atmosphere";
import { WorldLighting } from "../world/world-lighting";
import { WorldWeather } from "../world/world-weather";
import { GameClock, getDayPhase, getDisplayedGameMinute } from "../world/day-night-cycle";
import { ObjectVisibilitySystem } from "../systems/object-visibility-system";
import { WorldMap } from "../world/world-map";
import { WorldObjectLoader } from "../world/world-object-loader";
import { SCENE_KEYS } from "./scene-keys";
import Phaser from "phaser";
import { InteractionSystem } from "../systems/interaction-system";
import { CollisionSystem } from "../systems/collision-system";
import { WorldObjectFactory } from "../world/world-object-factory";
import { WorldObjectRegistry } from "../world/world-object-registry";
import { MapAnimationLoader } from "../world/map-animation-loader";
import { HUB_MAP_ID, MapId, WORLD_MAPS } from "../world/maps/map-registry";
import { getWaterLayerNames, type WorldMapDefinition } from "../world/world-map-definition";
import type { ActivityController, ActivityPhase, GameEvent, GameOptions } from "../game-options";
import type { Activity, MapObject } from "../activities/activity";
import { ACTIVITY_REGISTRY } from "../activities/activity-registry";
import type { PlayableQuiz } from "@/quiz/types";
import { EQUIPMENT, defaultEquipment, equipmentRoute, equipmentState, isEquipmentId, type EquipmentId, type EquipmentState } from "../equipment/equipment";
import type { PreparedAction } from "../equipment/targeting";
import { TargetMarker } from "../equipment/target-marker";
import type { ActivityProgress } from "@/quiz/progress";
import { TreeBreeze } from "../world/tree-breeze";
import { WorldShadows } from "../world/world-shadows";
import { MapMusic } from "../common/audio/map-music";
import { INVENTORY_PICKUP, addItem, type InventoryItems, type PickupRequest } from "../inventory/inventory";
import { collectItem, inventoryStore } from "@/lms/repositories/inventory-repository";
import { sfx } from "../common/audio/sfx";
import { preferredFootsteps, rememberFootsteps } from "../common/audio/footsteps";

/** Data passed to `scene.restart()` when travelling between maps. */
type GameSceneData = {
    mapId?: MapId;
    quiz?: PlayableQuiz | null;
    progress?: ActivityProgress;
};

const TRAVEL_FADE_MS = 450;

export class GameScene extends Phaser.Scene {
    #controls!: VirtualInputComponent;
    #player!: Player;
    #clickMovement = new ClickMovement();
    #villageNpcs: WanderingNpc[] = [];
    #animalNpcs: WanderingNpc[] = [];
    #worldObjectLoader!: WorldObjectLoader;
    #worldObjectFactory!: WorldObjectFactory;
    #worldObjectRegistry!: WorldObjectRegistry;
    #worldMap!: WorldMap;
    #objectVisibilitySystem!: ObjectVisibilitySystem;
    #interactionSystem!: InteractionSystem;
    #collisionSystem!: CollisionSystem;
    #mapAnimationLoader!: MapAnimationLoader;
    #mapSprites: Phaser.GameObjects.Sprite[] = [];
    #activity?: Activity;
    #options?: GameOptions;
    #controller!: ActivityController;
    #equipped: EquipmentId = "none";
    #phase: ActivityPhase = "idle";
    #initialProgress?: ActivityProgress;
    #overlayOpen = false;
    #lastEquipmentState = "";
    #marker?: TargetMarker;
    #nameTag?: Phaser.GameObjects.Text;
    #nameConnector?: Phaser.GameObjects.Graphics;
    #breeze?: TreeBreeze;
    #breezeBodies: Phaser.Physics.Arcade.Body[] = [];
    #shadows?: WorldShadows;
    #overcast?: OvercastAtmosphere;
    #worldLighting?: WorldLighting;
    #worldWeather?: WorldWeather;
    #inventory: InventoryItems = { wood: 0 };
    #unsubscribeInventory?: () => void;
    #inventorySaveFailed = false;
    #unlockAudio = () => {
        sfx.unlock();
        window.removeEventListener("pointerdown", this.#unlockAudio, true);
        window.removeEventListener("keydown", this.#unlockAudio, true);
    };
    #music?: MapMusic;
    #footstepsEnabled = preferredFootsteps();

    // Per-run state (reset in init/create on every map load).
    #mapId: MapId = HUB_MAP_ID;
    // Initialized once per Phaser scene instance and intentionally not reset by init();
    // scene.restart() carries this clock through map and activity travel.
    #gameClock = new GameClock();
    #lastPublishedGameMinute = -1;
    #quiz: PlayableQuiz | null = null;
    #isReady = false;
    #isTravelling = false;
    #hasBooted = false;
    #playerBodyDebug?: Phaser.GameObjects.Graphics;

    constructor(options?: GameOptions) {
        super({
            key: SCENE_KEYS.GAME_SCENE,
        });
        this.#options = options;

        this.#controller = {
            startQuiz: (quiz, progress) =>
                this.#travelTo(ACTIVITY_REGISTRY[quiz.activityId].mapId, quiz, progress),
            getProgress: () => this.#activity?.snapshot() ?? null,
            setMusicEnabled: (enabled) => this.#music?.setEnabled(enabled),
            setFootstepsEnabled: (enabled) => {
                this.#footstepsEnabled = enabled; rememberFootsteps(enabled);
                this.#player?.setFootstepsEnabled(enabled);
                this.#options?.onEvent({ type: "footsteps", enabled });
            },
            returnToHub: () => this.#travelTo(HUB_MAP_ID, null),
            primaryAction: () => this.#controls?.pressPrimaryAction(),
            equip: (equipment) => this.#equip(equipment),
            questionClosed: (id) => this.#activity?.questionClosed?.(id),
            fishingReelInput: (id, input) => this.#activity?.fishingReelInput?.(id, input),
            serenadeRhythmInput: (id, input) => this.#activity?.serenadeRhythmInput?.(id, input),
            cricketChaseInput: (id, input) => this.#activity?.cricketChaseInput?.(id, input),
            setActivitySuspended: (paused) => {
                // No held direction/action may survive a menu, blur or resumed challenge.
                this.#cancelClickMovement();
                this.#controls?.reset(); this.input?.keyboard?.resetKeys();
                this.#activity?.setSuspended?.(paused);
            },
            answer: (answer) => this.#activity?.answer(answer),
            restart: () => {
                this.#cancelClickMovement();
                this.#controls?.reset();
                this.#marker?.hide();
                this.#activity?.restart();
                this.#syncEquipment();
            },
            setVirtualDirection: (dir, pressed) =>
                this.#controls?.setVirtualDirection(dir, pressed),
            setKeyboardEnabled: (enabled) => this.#setKeyboardEnabled(enabled),
        };
    }

    public get controller(): ActivityController {
        return this.#controller;
    }

    // ─────────────────────────────────────────
    // INIT (runs before every create, also after scene.restart)
    // ─────────────────────────────────────────

    public init(data?: GameSceneData): void {
        if (data?.mapId) {
            // Travelling between maps.
            this.#mapId = data.mapId;
            this.#quiz = data.quiz ?? null;
        } else {
            // First boot: open what the React shell asked for.
            this.#quiz = this.#options?.initialQuiz ?? null;
            this.#mapId = this.#quiz
                ? ACTIVITY_REGISTRY[this.#quiz.activityId].mapId
                : (this.#options?.initialMap ?? HUB_MAP_ID);
        }

        this.#initialProgress = data?.progress;
        this.#activity = undefined;
        this.#mapSprites = [];
        this.#villageNpcs = [];
        this.#animalNpcs = [];
        this.#breezeBodies = [];
        this.#playerBodyDebug = undefined;
        this.#clickMovement.cancel();
        this.#equipped = defaultEquipment(this.#quiz?.activityId);
        this.#phase = "idle";
        this.#overlayOpen = false;
        this.#inventorySaveFailed = false;
        this.#lastEquipmentState = "";
        this.#marker = undefined;
        this.#nameTag = undefined;
        this.#isReady = false;
        this.#isTravelling = false;
        this.#lastPublishedGameMinute = -1;
    }

    private get mapDefinition(): WorldMapDefinition {
        return WORLD_MAPS[this.#mapId];
    }

    // ─────────────────────────────────────────
    // CREATE
    // ─────────────────────────────────────────

    public create(): void {
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.#onShutdown, this);

        this.#initControls();
        this.#initWorld();
        this.#initOvercast();
        this.#initMapAnimations();
        this.#initObjects();
        this.#initPlayer();
        this.#initVillageNpcs();
        this.#initCamera();
        this.#initWorldLighting();
        this.#initSystems();
        this.#marker = new TargetMarker(this);
        this.#collisionSystem.setup();
        this.#initClickMovement();
        this.#breezeBodies = [this.#player.body as Phaser.Physics.Arcade.Body,
            ...this.#animalNpcs.map((npc) => npc.body as Phaser.Physics.Arcade.Body)];
        this.#breeze = new TreeBreeze(this, this.#worldObjectRegistry.objects, this.#worldMap);
        this.#shadows = new WorldShadows(this, this.#player, this.#worldObjectRegistry.objects, this.#worldMap, this.#mapSprites);
        this.#initDebug();

        this.#isReady = true;

        if (!this.#hasBooted) {
            this.#hasBooted = true;
            this.#options?.onEvent({ type: "game:ready" });
        }

        // Announce the map first: the shell resets its overlays on this event,
        // then the activity sends its own HUD / prompt events.
        this.#options?.onEvent({
            type: "map:loaded",
            mapId: this.#mapId,
            activityId: this.#quiz?.activityId ?? null,
            quizId: this.#quiz?.id ?? null,
        });
        this.#publishWorldClock(true);

        const owner = this.#options?.inventoryOwner;
        if (owner) {
            this.#inventory = inventoryStore.get(owner)?.items ?? { wood: 0 };
            this.#unsubscribeInventory = inventoryStore.subscribe(() => {
                this.#inventory = inventoryStore.get(owner)?.items ?? { wood: 0 };
                this.#options?.onEvent({ type: "inventory", items: { ...this.#inventory } });
            });
        }
        this.events.on(INVENTORY_PICKUP, this.#pickUp, this);
        this.#options?.onEvent({ type: "inventory", items: { ...this.#inventory } });
        this.#initActivity();
        this.#music = new MapMusic(this, this.mapDefinition.soundtrack, (state) => this.#options?.onEvent({ type: "music", ...state }));
        this.#options?.onEvent({ type: "footsteps", enabled: this.#footstepsEnabled });
        this.#syncEquipment();
        this.cameras.main.fadeIn(TRAVEL_FADE_MS, 0, 0, 0);
    }

    #onShutdown(): void {
        this.#activity?.destroy();
        this.#activity = undefined;
        this.#isReady = false;
        this.input?.off("pointerdown", this.#onWorldPointerDown, this);
        this.#cancelClickMovement();
        this.#controls?.destroy();
        this.#villageNpcs.forEach((npc) => npc.destroy());
        this.#animalNpcs.forEach((npc) => npc.destroy());
        this.#villageNpcs = [];
        this.#animalNpcs = [];
        this.#breezeBodies = [];
        this.#marker?.destroy();
        this.#nameTag?.destroy();
        this.#nameConnector?.destroy();
        this.#breeze?.destroy();
        this.#shadows?.destroy();
        this.#worldLighting?.destroy();
        this.#worldLighting = undefined;
        this.#worldWeather?.destroy();
        this.#worldWeather = undefined;
        this.#overcast?.destroy();
        this.#overcast = undefined;
        this.events.off(INVENTORY_PICKUP, this.#pickUp, this);
        this.#unsubscribeInventory?.(); this.#unsubscribeInventory = undefined;
        window.removeEventListener("pointerdown", this.#unlockAudio, true);
        window.removeEventListener("keydown", this.#unlockAudio, true);
        this.#music?.destroy();
    }

    // ─────────────────────────────────────────
    // CONTROLS
    // ─────────────────────────────────────────

    #initControls(): void {
        if (!this.input.keyboard) {
            console.warn("Phaser keyboard plugin is not setup properly");
            return;
        }

        this.input.keyboard.manager.enabled = true;
        this.input.keyboard.resetKeys();
        this.#controls = new VirtualInputComponent(this.input.keyboard);
        window.addEventListener("pointerdown", this.#unlockAudio, { capture: true, once: true });
        window.addEventListener("keydown", this.#unlockAudio, { capture: true, once: true });
    }

    #setKeyboardEnabled(enabled: boolean): void {
        this.#overlayOpen = !enabled;
        this.#applyControlsEnabled();
    }

    #applyControlsEnabled(): void {
        const allowInput = !this.#overlayOpen && !this.#isTravelling;
        if (!allowInput) this.#cancelClickMovement();
        this.#controls?.setEnabled(allowInput);
        this.#player?.setControlsPaused(!allowInput);
        const keyboard = this.input?.keyboard;
        if (keyboard) {
            // Release captures for HTML answers and clear held keys/directions on BOTH transitions.
            keyboard.manager.enabled = allowInput;
            keyboard.resetKeys();
        }
        if (!allowInput) {
            this.#marker?.hide();
            this.#nameTag?.setVisible(false);
            this.#nameConnector?.setVisible(false);
        }
        this.#syncEquipment();
    }

    #initClickMovement(): void {
        this.input.setDefaultCursor('url("/assets/images/ui/hud-pointer.png") 1 1, pointer');
        this.input.on("pointerdown", this.#onWorldPointerDown, this);
    }

    #createClickWalkGrid(): ClickWalkGrid {
        const map = this.#worldMap.map;
        const tileWidth = this.#worldMap.tileWidth;
        const tileHeight = this.#worldMap.tileHeight;
        const getTileLayer = (name: string) => this.#worldMap.getLayer(name) as Phaser.Tilemaps.TilemapLayer | undefined;
        const isFloorLayer = (name: string) => name === this.mapDefinition.layers.ground ||
            (/^(ground|sand)(?:_|$)/i.test(name) && !/(cliff|cilff|decoration|overlay|shadow|water)/i.test(name));
        const floorLayers = [...new Set(map.layers.map(layer => layer.name).filter(isFloorLayer))].map(getTileLayer).filter(Boolean);
        const blockedLayerNames = new Set([
            ...getWaterLayerNames(this.mapDefinition.layers),
            ...this.#worldMap.collisionLayerNames,
            "fence", "ground_cliff", "higher_ground_edge",
        ]);
        const blockedLayers = [...blockedLayerNames].map(getTileLayer).filter(Boolean);
        const hasTile = (layer: Phaser.Tilemaps.TilemapLayer, column: number, row: number) =>
            (layer.getTileAt(column, row)?.index ?? -1) >= 0;

        const playerBody = this.#player.body as Phaser.Physics.Arcade.Body;
        const bodyOffset = {
            left: playerBody.left - this.#player.x, right: playerBody.right - this.#player.x,
            top: playerBody.top - this.#player.y, bottom: playerBody.bottom - this.#player.y,
        };
        const blockers: WalkBounds[] = [...this.physics.world.staticBodies].filter(body => body.enable && body.width > 0 && body.height > 0).map(body => ({
            // Convert solid world bodies into forbidden sprite-center regions, padded by the player's feet.
            x: body.left - bodyOffset.right,
            y: body.top - bodyOffset.bottom,
            width: body.width + bodyOffset.right - bodyOffset.left,
            height: body.height + bodyOffset.bottom - bodyOffset.top,
        }));
        const bodyCenterOffset = { x: (bodyOffset.left + bodyOffset.right) / 2, y: (bodyOffset.top + bodyOffset.bottom) / 2 };
        const points: WalkPoint[] = [];
        for (let row = 0; row < map.height; row += 1) for (let column = 0; column < map.width; column += 1) {
            if (!floorLayers.some(layer => layer && hasTile(layer, column, row))) continue;
            if (blockedLayers.some(layer => layer && hasTile(layer, column, row))) continue;
            points.push({
                x: (column + 0.5) * tileWidth - bodyCenterOffset.x,
                y: (row + 0.5) * tileHeight - bodyCenterOffset.y,
            });
        }
        return new ClickWalkGrid(points, tileWidth, tileHeight, blockers);
    }

    #onWorldPointerDown(pointer: Phaser.Input.Pointer): void {
        if (pointer.button !== 0 || pointer.event?.target !== this.game.canvas || !this.#isReady) return;
        if (this.input.hitTestPointer(pointer).length > 0) return; // Keep pickups and other world UI interactions intact.
        if (this.#overlayOpen || this.#isTravelling || !this.#controls?.isEnabled || !this.#player.visible ||
            this.#player.isInputLocked || this.#player.isActionBusy) return;

        const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        // Build from live colliders so a chopped tree immediately opens a new route.
        const grid = this.#createClickWalkGrid();
        const body = this.#player.body as Phaser.Physics.Arcade.Body;
        const bodyOffset = { x: body.center.x - this.#player.x, y: body.center.y - this.#player.y };
        const route = grid.route(
            { x: this.#player.x, y: this.#player.y },
            { x: world.x - bodyOffset.x, y: world.y - bodyOffset.y },
        );
        if (!route.length) { this.#cancelClickMovement(); return; }
        this.#clickMovement.setRoute(route);
        this.#clearClickMovementInput();
    }

    #updateClickMovement(delta: number): void {
        if (!this.#clickMovement.active) { this.#clearClickMovementInput(); return; }
        if (this.#controls.hasManualMovement || this.#overlayOpen || this.#isTravelling || !this.#controls.isEnabled ||
            this.#player.isInputLocked || this.#player.isActionBusy || !this.#player.visible) {
            this.#cancelClickMovement();
            return;
        }
        const direction = this.#clickMovement.update({ x: this.#player.x, y: this.#player.y }, delta);
        this.#controls.setPointerVector(direction);
    }

    #clearClickMovementInput(): void {
        this.#controls?.setPointerVector(null);
    }

    #cancelClickMovement(): void {
        this.#clickMovement.cancel();
        this.#clearClickMovementInput();
    }

    // ─────────────────────────────────────────
    // WORLD
    // ─────────────────────────────────────────

    #initWorld(): void {
        this.#worldMap = new WorldMap(
            this,
            this.mapDefinition
        );
    }

    #initOvercast(): void {
        this.#overcast = new OvercastAtmosphere(
            this,
            this.#worldMap.widthInPixels,
            this.#worldMap.heightInPixels
        );
        this.#worldWeather = new WorldWeather(this);
    }

    #initWorldLighting(): void {
        if (!this.#overcast) return;
        this.#worldLighting = new WorldLighting(
            this,
            this.#worldMap,
            this.#worldObjectRegistry.objects,
            this.#mapSprites,
            [this.#player, ...this.#villageNpcs, ...this.#animalNpcs],
            this.#overcast,
            this.#gameClock.fractionalMinuteOfDay
        );
    }

    #publishWorldClock(force = false): void {
        const minuteOfDay = getDisplayedGameMinute(this.#gameClock.minuteOfDay);
        if (!force && minuteOfDay === this.#lastPublishedGameMinute) return;
        this.#lastPublishedGameMinute = minuteOfDay;
        this.#options?.onEvent({ type: "world:clock", minutesOfDay: minuteOfDay, phase: getDayPhase(minuteOfDay) });
    }

    #initSystems(): void {
        this.#objectVisibilitySystem =
            new ObjectVisibilitySystem(
                this.#player,
                this.#worldObjectRegistry.visibleObjects
            );

        this.#interactionSystem =
            new InteractionSystem(
                this,
                this.#player,
                this.#worldObjectRegistry.interactables
            );

        this.#collisionSystem = new CollisionSystem(
            this,
            this.#player,
            this.#worldMap,
            this.#worldObjectRegistry.objects,
            this.#mapSprites,
            this.#villageNpcs,
            this.#animalNpcs
        );
    }
    // ─────────────────────────────────────────
    // CAMERA
    // ─────────────────────────────────────────

    #initCamera(): void {
        const camera = this.cameras.main;
        const worldWidth = this.#worldMap.widthInPixels;
        const worldHeight = this.#worldMap.heightInPixels;

        camera.resetFX();
        camera.roundPixels = true;
        camera.setBounds(0, 0, worldWidth, worldHeight);

        const applyZoom = () => {
            const { width, height } = this.scale;
            if (width <= 0 || height <= 0 || !Number.isFinite(width + height)) return;

            const zoomX = width / worldWidth;
            const zoomY = height / worldHeight;
            camera.setZoom(Math.max(zoomX, zoomY)); // COVER, tanpa pembulatan zoom.
        };

        applyZoom();
        // Phaser menghaluskan follow lalu membatasi scroll pada tepi map per sumbu.
        camera.startFollow(this.#player, true, 0.08, 0.08);

        this.scale.on("resize", applyZoom);
        this.events.once("shutdown", () => {
            this.scale.off("resize", applyZoom);
            camera.stopFollow(); // Lepaskan target kamera milik scene ini, bukan map berikutnya.
        });
    }

    // ─────────────────────────────────────────
    // PLAYER
    // ─────────────────────────────────────────

    #initPlayer(): void {
        const spawn = this.mapDefinition.spawn;

        const position = spawn
            ? { x: spawn.x * WORLD_CONFIG.scale, y: spawn.y * WORLD_CONFIG.scale }
            : { x: this.#worldMap.widthInPixels / 2, y: this.#worldMap.heightInPixels / 2 };

        this.#player = new Player({
            scene: this,

            position,

            assetKey: ASSET_KEYS.PLAYER,
            frame: 0,
            controls: this.#controls,
            facing: spawn?.facing,
            footstepsEnabled: this.#footstepsEnabled,

            onPrimaryAction: () => this.#useEquipment(),
        });

        this.#player.setName("player").setScale(WORLD_CONFIG.scale);
        this.#player.wearAxe(this.#equipped === "axe");
        const name = this.#options?.playerName?.trim();
        if (name) {
            this.#nameTag = this.add.text(position.x, position.y - 23, name.length > 20 ? `${name.slice(0, 19)}…` : name, {
                fontFamily: '"Press Start 2P"', fontSize: "7px", color: "#fff8d5", stroke: "#172b25", strokeThickness: 2,
            }).setName("player-name-tag").setOrigin(0.5, 1).setDepth(DEPTH_CONFIG.WORLD_UI).setVisible(false);
        }

        this.#nameConnector = this.add.graphics().setName("player-name-connector").setDepth(DEPTH_CONFIG.WORLD_UI - 1).setVisible(false);
    }

    #initVillageNpcs(): void {
        if (this.#mapId !== "village") return;
        this.#villageNpcs = createVillageNpcConfigs(this.#worldMap.map).map((config) => new WanderingNpc(this, config));
        this.#animalNpcs = createAnimalWanderingConfigs(this.#worldMap.map).map((config) => new WanderingNpc(this, config));
    }

    #equipmentState(): EquipmentState {
        return equipmentState(this.#equipped, {
            phase: this.#phase, overlayOpen: this.#overlayOpen, travelling: this.#isTravelling,
            playerBusy: this.#player?.isActionBusy ?? false, playerLocked: this.#player?.isInputLocked ?? false,
        });
    }

    #syncEquipment(): void {
        const state = this.#equipmentState();
        const signature = JSON.stringify(state);
        if (signature === this.#lastEquipmentState) return;
        this.#lastEquipmentState = signature;
        this.#options?.onEvent({ type: "equipment", ...state });
    }

    #equip(equipment: EquipmentId): void {
        if (!this.#isReady || !isEquipmentId(equipment) || !EQUIPMENT[equipment].available || this.#equipmentState().locked) return;
        this.#cancelClickMovement();
        this.#controls.reset();
        this.#equipped = equipment;
        this.#player.wearAxe(equipment === "axe");
        this.#marker?.hide();
        this.#syncEquipment();
    }

    #prepareEquipment(): PreparedAction {
        const route = equipmentRoute(this.#equipped, this.#quiz?.activityId ?? null);
        if (route === "none") return { target: null, execute: () => {} };
        if (route === "axe") return this.#interactionSystem.prepareAxeAction();
        if (route === "activity" && this.#activity) {
            return this.#activity.preparePrimaryAction?.() ?? { target: null, execute: () => this.#activity?.handlePrimaryAction() };
        }
        return { target: null, execute: () => this.#options?.onEvent({
            type: "prompt", message: EQUIPMENT[this.#equipped].hint,
        }) };
    }

    #useEquipment(): void {
        if (!this.#isReady || !this.#equipmentState().actionEnabled) return;
        const prepared = this.#prepareEquipment();
        this.#marker?.show(prepared.target);
        this.#marker?.pulse();
        this.#cancelClickMovement();
        // A chase sweep plants the feet briefly, then continues the still-held
        // direction (especially a mobile D-pad). Other tools retain their reset.
        if (this.#phase !== "chasing") this.#controls.reset();
        prepared.execute();
        this.#syncEquipment();
    }

    #pickUp(request: PickupRequest): void {
        if (!this.#isReady || this.#isTravelling || this.#overlayOpen) { request.complete(false); return; }
        try {
            const owner = this.#options?.inventoryOwner;
            const items = owner ? collectItem(owner, request.itemId, request.quantity) : addItem(this.#inventory, request.itemId, request.quantity);
            this.#inventory = items;
            request.complete(true);
            sfx.pickup();
            if (this.#inventorySaveFailed) this.#options?.onEvent({ type: "prompt", message: null });
            this.#inventorySaveFailed = false;
            this.#options?.onEvent({ type: "inventory", items: { ...items } });
        } catch {
            this.#inventorySaveFailed = true;
            request.complete(false);
            this.#options?.onEvent({ type: "prompt", message: "Your bag could not be saved. The item is still here — try again." });
        }
    }

    #onActivityEvent(event: GameEvent): void {
        if (event.type === "phase") {
            this.#phase = event.phase;
            this.#controls.reset();
        }
        this.#options?.onEvent(event);
        this.#syncEquipment();
    }

    #initObjects(): void {
        this.#worldObjectFactory =
            new WorldObjectFactory(this);

        this.#worldObjectLoader =
            new WorldObjectLoader(
                this.mapDefinition,
                this.#worldObjectFactory
            );

        const objects =
            this.#worldObjectLoader.loadObjects(
                this.#worldMap.map
            );

        this.#worldObjectRegistry =
            new WorldObjectRegistry();

        this.#worldObjectRegistry.registerAll(
            objects
        );
    }

    #initMapAnimations(): void {
        this.#mapAnimationLoader =
            new MapAnimationLoader(
                this,
                this.mapDefinition
            );

        this.#mapSprites = this.#mapAnimationLoader.load(
            this.#worldMap.map
        );
    }

    // ─────────────────────────────────────────
    // DEBUG (add ?debug to the URL)
    // ─────────────────────────────────────────

    #initDebug(): void {
        if (DEBUG_CONFIG.collision) {
            this.#collisionSystem.initDebug();

            this.#worldMap.waterLayers.forEach((layer) => {
                const graphics = this.add.graphics();
                graphics.setDepth(DEPTH_CONFIG.DEBUG);
                layer.renderDebug(graphics, {
                    tileColor: null,
                    collidingTileColor: new Phaser.Display.Color(168, 85, 247, 80),
                    faceColor: new Phaser.Display.Color(168, 85, 247, 255),
                });
            });
        }

        if (DEBUG_CONFIG.playerBody) {
            this.#playerBodyDebug = this.add.graphics();
            this.#playerBodyDebug.setDepth(DEPTH_CONFIG.DEBUG);
        }
    }

    #drawPlayerBodyDebug(): void {
        const graphics = this.#playerBodyDebug;
        const body = this.#player.body as Phaser.Physics.Arcade.Body | null;
        if (!graphics || !body) return;

        graphics.clear();
        graphics.lineStyle(1, 0xff0000, 1);
        graphics.strokeRect(body.x, body.y, body.width, body.height);
    }

    // ─────────────────────────────────────────
    // ACTIVITY
    // ─────────────────────────────────────────

    #initActivity(): void {
        if (!this.#quiz) {
            this.#player.setInputLocked(false);
            return;
        }

        const entry = ACTIVITY_REGISTRY[this.#quiz.activityId];

        this.#activity = entry.create({
            scene: this,
            player: this.#player,
            worldMap: this.#worldMap,
            mapObjects: this.#collectMapObjects(),
            quiz: this.#quiz,
            progress: this.#initialProgress,
            emit: (event) => this.#onActivityEvent(event),
        });

        this.#activity.create();
    }

    #collectMapObjects(): MapObject[] {
        const objects: MapObject[] = [...this.#mapSprites];

        this.#worldObjectRegistry.objects.forEach(({ gameObject }) => {
            if (
                gameObject instanceof Phaser.GameObjects.Sprite ||
                gameObject instanceof Phaser.GameObjects.Image
            ) {
                objects.push(gameObject);
            }
        });

        return objects;
    }

    // ─────────────────────────────────────────
    // TRAVEL
    // ─────────────────────────────────────────

    #travelTo(mapId: MapId, quiz: PlayableQuiz | null, progress?: ActivityProgress): void {
        if (!this.#isReady || this.#isTravelling) return;

        this.#isTravelling = true;
        // Cancel gates/timers immediately, not 450ms later when the fade finishes.
        this.#activity?.destroy();
        this.#activity = undefined;
        this.#cancelClickMovement();
        this.#controls.setEnabled(false);
        this.#marker?.hide();
        this.#nameTag?.setVisible(false);
        this.#nameConnector?.setVisible(false);
        this.#player.setInputLocked(true);
        this.#syncEquipment();
        this.#options?.onEvent({ type: "travel:start", to: mapId });

        this.cameras.main.fadeOut(TRAVEL_FADE_MS, 0, 0, 0);
        this.cameras.main.once(
            Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE,
            () => {
                const data: GameSceneData = { mapId, quiz, progress };
                this.scene.restart(data);
            }
        );
    }

    // ─────────────────────────────────────────
    // UPDATE
    // ─────────────────────────────────────────
    public update(time: number, delta: number): void {
        if (!this.#isReady) return;
        this.#updateClickMovement(delta);
        const minuteChanged = this.#gameClock.advance(delta);
        this.#overcast?.update(delta);
        this.#worldWeather?.update(delta);
        this.#worldLighting?.update(this.#gameClock.fractionalMinuteOfDay);
        if (minuteChanged) this.#publishWorldClock();

        // Player: depth = body bottom (kaki)
        const playerBody = this.#player.body as Phaser.Physics.Arcade.Body;
        if (playerBody) {
            this.#player.setDepth(playerBody.bottom);
        }

        const residentsSuspended = this.#overlayOpen || this.#isTravelling || this.#player.isInputLocked;
        this.#villageNpcs.forEach((npc) => npc.update(time, delta, residentsSuspended));
        this.#animalNpcs.forEach((npc) => npc.update(time, delta, residentsSuspended));

        // Objects: depth = body bottom (kaki)
        this.#worldObjectRegistry.objects.forEach(({ gameObject, depthSortable, collidable }) => {
            if (!depthSortable || !gameObject.active) return;

            const body = collidable?.collisionBody;
            const depthRef = body
                ? body.y + body.height
                : depthSortable.y;  // fallback kalau ga ada body

            depthSortable.setDepth(depthRef);
        });

        this.#objectVisibilitySystem.update();
        this.#activity?.update(time, delta);
        this.#breeze?.update(time, this.#breezeBodies);
        this.#shadows?.update();
        const state = this.#equipmentState();
        if (this.#overlayOpen || this.#isTravelling) this.#marker?.hide();
        else this.#marker?.show(state.actionEnabled ? this.#prepareEquipment().target : null);
        this.#marker?.update(delta);
        const roaming = !state.locked && this.#player.visible;
        this.#nameTag?.setPosition(Math.round(this.#player.x), Math.round(this.#player.y - 23)).setVisible(roaming);
        if (this.#nameConnector) {
            this.#nameConnector.clear().setVisible(roaming && Boolean(this.#nameTag));
            if (roaming && this.#nameTag) {
                const x = Math.round(this.#player.x); const y = Math.round(this.#player.y);
                this.#nameConnector.lineStyle(1, 0xfff8d5, 0.95);
                this.#nameConnector.beginPath();
                this.#nameConnector.moveTo(x, y - 21); this.#nameConnector.lineTo(x + 2, y - 19);
                this.#nameConnector.lineTo(x, y - 17); this.#nameConnector.lineTo(x - 2, y - 19);
                this.#nameConnector.closePath(); this.#nameConnector.strokePath();
            }
        }
        this.#syncEquipment();
        this.#drawPlayerBodyDebug();
    }
}
