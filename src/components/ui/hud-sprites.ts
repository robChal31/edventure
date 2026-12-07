export type HudSpriteName =
    | "pointer" | "play" | "trash" | "mail" | "mapPin" | "gamepad" | "settings" | "blocked"
    | "arrowUp" | "arrowDown" | "arrowLeft" | "arrowRight" | "map" | "book" | "hand" | "dice" | "music"
    | "audioOn" | "audioOff" | "plus" | "minus" | "check" | "close" | "coins";

export type HudSpriteFrame = Readonly<{ x: number; y: number; width: number; height: number }>;

/** Original 16px UI icon sheet included in the farm asset pack. */
export const HUD_SPRITESHEET_URL = "/assets/images/farm asset pack/UI/HUD.png";
export const HUD_SPRITESHEET_SIZE = { width: 416, height: 96 } as const;

/** Frame coordinates are source pixels, not scaled CSS pixels. Some authored icons span two cells. */
export const HUD_SPRITES: Readonly<Record<HudSpriteName, HudSpriteFrame>> = {
    pointer: { x: 0, y: 0, width: 16, height: 16 },
    play: { x: 32, y: 0, width: 16, height: 16 },
    trash: { x: 64, y: 0, width: 16, height: 16 },
    mail: { x: 96, y: 0, width: 16, height: 16 },
    mapPin: { x: 112, y: 0, width: 16, height: 16 },
    gamepad: { x: 128, y: 0, width: 16, height: 16 },
    settings: { x: 144, y: 0, width: 16, height: 16 },
    arrowUp: { x: 160, y: 0, width: 16, height: 16 },
    arrowDown: { x: 176, y: 0, width: 16, height: 16 },
    arrowLeft: { x: 192, y: 0, width: 16, height: 16 },
    arrowRight: { x: 208, y: 0, width: 16, height: 16 },
    map: { x: 64, y: 32, width: 16, height: 16 },
    book: { x: 80, y: 32, width: 32, height: 16 },
    hand: { x: 0, y: 32, width: 16, height: 16 },
    dice: { x: 48, y: 48, width: 16, height: 16 },
    music: { x: 64, y: 48, width: 16, height: 16 },
    audioOn: { x: 144, y: 64, width: 16, height: 16 },
    audioOff: { x: 96, y: 64, width: 16, height: 16 },
    blocked: { x: 144, y: 16, width: 16, height: 16 },
    plus: { x: 192, y: 64, width: 16, height: 16 },
    minus: { x: 208, y: 64, width: 16, height: 16 },
    check: { x: 256, y: 64, width: 16, height: 16 },
    close: { x: 272, y: 64, width: 16, height: 16 },
    coins: { x: 96, y: 80, width: 16, height: 16 },
};

export function hudSpriteFrameIsValid(frame: HudSpriteFrame): boolean {
    return Number.isInteger(frame.x) && Number.isInteger(frame.y) && frame.x >= 0 && frame.y >= 0 &&
        frame.width > 0 && frame.height > 0 &&
        frame.x + frame.width <= HUD_SPRITESHEET_SIZE.width && frame.y + frame.height <= HUD_SPRITESHEET_SIZE.height;
}
