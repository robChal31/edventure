import PixelSprite from "./pixel-sprite";
import { HUD_SPRITES, HUD_SPRITESHEET_SIZE, HUD_SPRITESHEET_URL, type HudSpriteName } from "./hud-sprites";

/** A named 16px icon from the project's original UI/HUD.png atlas. */
export default function HudIcon({ name, size = 24, label, className = "" }: {
    name: HudSpriteName;
    size?: number;
    label?: string;
    className?: string;
}) {
    const frame = HUD_SPRITES[name];
    return <PixelSprite source={{
        url: HUD_SPRITESHEET_URL,
        width: HUD_SPRITESHEET_SIZE.width,
        height: HUD_SPRITESHEET_SIZE.height,
        x: frame.x,
        y: frame.y,
        frameWidth: frame.width,
        frameHeight: frame.height,
    }} size={size} label={label} className={`hud-icon ${className}`.trim()} />;
}
