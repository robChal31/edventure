import { ASSET_KEYS, ASSET_PACK_KEYS } from "../common/assets";
import { createPlayerFishingAnimations } from "../game-objects/player/player-fishing-animations";
import { SCENE_KEYS } from "./scene-keys";
import { createCatchingBugsAnimations } from "../activities/catching-bugs/catching-bugs-assets";
import { createSerenadeAnimations } from "../activities/forest-serenade/serenade-assets";
import { createAnimalAnimations } from "../world/animal-animations";
import Phaser from "phaser";
import { WORLD_MAPS } from "../world/maps/map-registry";
import type { GameEvent } from "../game-options";

export class PreloadScene extends Phaser.Scene {
    constructor(private emit?: (event: GameEvent) => void) {
        super({
            key: SCENE_KEYS.PRELOAD_SCENE,
        });
    }

    public preload(): void {
        this.load.on(Phaser.Loader.Events.PROGRESS, (progress: number) => this.emit?.({ type: "game:loading", progress }));
        this.load.pack(ASSET_PACK_KEYS.MAIN, 'assets/data/assets.json');
        const queued = new Set<string>();
        Object.values(WORLD_MAPS).forEach(({ soundtrack }) => {
            if (soundtrack && !queued.has(soundtrack.key)) { queued.add(soundtrack.key); this.load.audio(soundtrack.key, soundtrack.urls); }
        });
    }

    public create(): void {
        this.#createAnimations();
        this.scene.start(SCENE_KEYS.GAME_SCENE);
    }

    #createAnimations(): void {
        // this.anims.createFromAseprite(ASSET_KEYS.PLAYER);
        this.anims.createFromAseprite(ASSET_KEYS.PLAYER);
        this.anims.createFromAseprite(ASSET_KEYS.PLAYER_WALK);
        this.anims.createFromAseprite(ASSET_KEYS.ALEX_IDLE);
        this.anims.createFromAseprite(ASSET_KEYS.ALEX_WALK);
        this.anims.createFromAseprite(ASSET_KEYS.JOSH_IDLE);
        this.anims.createFromAseprite(ASSET_KEYS.JOSH_WALK);
        this.anims.createFromAseprite(ASSET_KEYS.MANU_IDLE);
        this.anims.createFromAseprite(ASSET_KEYS.MANU_WALK);
        this.anims.createFromAseprite(ASSET_KEYS.BLACKSMITH_IDLE);
        this.anims.createFromAseprite(ASSET_KEYS.BLACKSMITH_WALK);
        this.anims.createFromAseprite(ASSET_KEYS.PLAYER_AXE);
        // Down/Up/Right/Left cast tags + derived miss/bite/reel animations.
        createPlayerFishingAnimations(this.anims);
        createCatchingBugsAnimations(this);
        createSerenadeAnimations(this);
        this.anims.createFromAseprite(ASSET_KEYS.MAHOGANY_ANIMATION);
        this.anims.createFromAseprite(ASSET_KEYS.WOOD_LOG_ANIMATION);
        this.anims.createFromAseprite(ASSET_KEYS.WATERFALL_ANIMATION);
        this.anims.createFromAseprite(ASSET_KEYS.WATER_PROPS_SUMMER_ANIMATION);
        this.anims.createFromAseprite(ASSET_KEYS.BOAT_ANIMATION);
        this.anims.createFromAseprite(ASSET_KEYS.CANOE_ANIMATION);
        this.anims.createFromAseprite(ASSET_KEYS.WATER_STONE_RIPPLE_ANIMATION);
        this.anims.createFromAseprite(ASSET_KEYS.WATER_STONE_RIPPLE2_ANIMATION);
        this.anims.createFromAseprite(ASSET_KEYS.WATER_STONE_RIPPLE3_ANIMATION);
        this.anims.createFromAseprite(ASSET_KEYS.WATER_FOUNTAIN_ANIMATION);
        createAnimalAnimations(this);
    }
}