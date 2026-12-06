import type Phaser from "phaser";
import { ASSET_KEYS } from "../common/assets";

export type AnimalFacing = "side" | "front" | "back";

export type AnimalAnimationSet = {
    texture: string;
    idle: Record<AnimalFacing, string>;
    walk: Record<AnimalFacing, string>;
};

export const DEER_ANIMATIONS: readonly AnimalAnimationSet[] = [
    {
        texture: ASSET_KEYS.DEER_FEMALE_IDLE,
        idle: {
            side: "deer_female_idle_side",
            front: "deer_female_idle_front",
            back: "deer_female_idle_back",
        },
        walk: {
            side: "deer_female_walk_side",
            front: "deer_female_walk_front",
            back: "deer_female_walk_back",
        },
    },
    {
        texture: ASSET_KEYS.DEER_MALE_IDLE,
        idle: {
            side: "deer_male_idle_side",
            front: "deer_male_idle_front",
            back: "deer_male_idle_back",
        },
        walk: {
            side: "deer_male_walk_side",
            front: "deer_male_walk_front",
            back: "deer_male_walk_back",
        },
    },
] as const;

const sheepAnimations = (variant: string, texture: string): AnimalAnimationSet => ({
    texture,
    idle: {
        side: `sheep_${variant}_idle_side`,
        front: `sheep_${variant}_idle_front`,
        back: `sheep_${variant}_idle_back`,
    },
    walk: {
        side: `sheep_${variant}_walk_side`,
        front: `sheep_${variant}_walk_front`,
        back: `sheep_${variant}_walk_back`,
    },
});

export const SHEEP_ANIMATIONS: readonly AnimalAnimationSet[] = [
    sheepAnimations("baby", ASSET_KEYS.SHEEP_BABY),
    sheepAnimations("female", ASSET_KEYS.SHEEP_FEMALE),
    sheepAnimations("female_2", ASSET_KEYS.SHEEP_FEMALE_2),
    sheepAnimations("male", ASSET_KEYS.SHEEP_MALE),
    sheepAnimations("male_2", ASSET_KEYS.SHEEP_MALE_2),
];

/** Build the directional tags used by the wildlife NPCs from Aseprite JSON. */
export function createAnimalAnimations(scene: Phaser.Scene): void {
    DEER_ANIMATIONS.forEach((animal) => {
        scene.anims.createFromAseprite(animal.texture);
        scene.anims.createFromAseprite(animal.texture.replace("_IDLE", "_WALK"));
    });
    SHEEP_ANIMATIONS.forEach((animal) => scene.anims.createFromAseprite(animal.texture));
}
