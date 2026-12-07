import PixelSprite from "./pixel-sprite";

/** Blank parchment scroll from the original RPG Books icon sheet. */
export const QUEST_SCROLL_ICON_SOURCE = {
    url: "/assets/images/farm asset pack/Icons/RPG icons/Extras/Books.png",
    width: 240,
    height: 64,
    x: 0,
    y: 48,
    frameWidth: 16,
    frameHeight: 16,
} as const;

export default function ScrollIcon({ size = 24 }: { size?: number }) {
    return <PixelSprite source={QUEST_SCROLL_ICON_SOURCE} size={size} className="scroll-icon" />;
}
