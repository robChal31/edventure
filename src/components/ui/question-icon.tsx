import PixelSprite from "./pixel-sprite";

/** Purple question mark from the project's 16px UI icon atlas. */
export const QUESTION_ICON_SOURCE = {
    url: "/assets/images/ui/icons.png",
    width: 702,
    height: 64,
    x: 288,
    y: 16,
    frameWidth: 16,
    frameHeight: 16,
} as const;

export default function QuestionIcon({ size = 20 }: { size?: number }) {
    return <PixelSprite source={QUESTION_ICON_SOURCE} size={size} className="question-icon" />;
}
