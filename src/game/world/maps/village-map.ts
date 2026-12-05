import { ASSET_KEYS, WATERFALL_ANIMATION_KEYS } from "@/game/common/assets";
import type { WorldMapDefinition } from "../world-map-definition";

/** Temporary Village trial using the latest authored Tiled hub layout. */
export const VILLAGE_MAP: WorldMapDefinition = {
    key: ASSET_KEYS.WORLD_MAP,
    soundtrack: null,
    tilesets: [
        { name: "summer_grass", assetKey: ASSET_KEYS.WORLD_SUMMER_GRASS },
        { name: "summer_cliff", assetKey: ASSET_KEYS.WORLD_SUMMER_CLIFF },
        { name: "school", assetKey: ASSET_KEYS.SCHOOL },
        { name: "water", assetKey: ASSET_KEYS.WORLD_WATER },
        { name: "summer_grass_water", assetKey: ASSET_KEYS.WORLD_SUMMER_GRASS_WATER },
        { name: "waterfall_stream", assetKey: ASSET_KEYS.WORLD_WATERFALL },
        { name: "pine_tree", assetKey: ASSET_KEYS.PINE_TREE },
        { name: "shadow", assetKey: ASSET_KEYS.FARM_SHADOW },
        { name: "mahogany_tree", assetKey: ASSET_KEYS.MAHOGANY_TREE },
        { name: "birch_tree", assetKey: ASSET_KEYS.BIRCH_TREE },
    ],
    layers: {
        ground: "ground_grass",
        water: "water",
        collision: ["summer_cliff"],
    },
    // The school tile object's y-coordinate is its front edge in Tiled.
    spawn: { x: 907, y: 189, facing: "up" },
    objectLayers: [
        "school",
        "waterfall_stream",
        "large_green_pine_tree",
        "large_green_pine_tree_wither",
        "small_green_pine_tree",
        "mahogany_tree_medium",
        "mahogany_tree_large",
        "orange_mahogany_tree_large",
        "dark_green_mahogany_tree_large",
        "large_birch_tree",
    ],
    animations: [
        {
            layer: "waterfall_stream",
            animationKey: WATERFALL_ANIMATION_KEYS.SUMMER_WATERFALL_ANIMATION,
        },
    ],
};
