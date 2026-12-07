import type { CSSProperties } from "react";

export type PixelSpriteSource = Readonly<{
    url: string;
    width: number;
    height: number;
    x?: number;
    y?: number;
    frameWidth?: number;
    frameHeight?: number;
}>;

/** Display a pixel-art frame from an existing PNG spritesheet without resampling its art. */
export default function PixelSprite({ source, size = 32, label, className = "", style }: {
    source: PixelSpriteSource;
    /** CSS pixels along the frame's longest edge. */
    size?: number;
    label?: string;
    className?: string;
    style?: CSSProperties;
}) {
    const frameWidth = source.frameWidth ?? source.width;
    const frameHeight = source.frameHeight ?? source.height;
    const scale = size / Math.max(frameWidth, frameHeight);
    const spriteStyle: CSSProperties = {
        width: frameWidth * scale,
        height: frameHeight * scale,
        backgroundImage: `url("${source.url}")`,
        backgroundSize: `${source.width * scale}px ${source.height * scale}px`,
        backgroundPosition: `${-(source.x ?? 0) * scale}px ${-(source.y ?? 0) * scale}px`,
        ...style,
    };

    return <span className={`pixel-sprite ${className}`.trim()} style={spriteStyle}
        role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}
