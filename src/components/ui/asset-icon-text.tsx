import type { ReactNode } from "react";
import HudIcon from "./hud-icon";
import type { HudSpriteName } from "./hud-sprites";

/** Exact UI symbols that already have an equivalent authored HUD sprite. */
const SYMBOL_ICONS: Readonly<Record<string, HudSpriteName>> = {
    "🗑": "trash",
    "➕": "plus",
    "⬇": "arrowDown",
    "▶": "play",
    "+": "plus",
    "↑": "arrowUp",
    "↓": "arrowDown",
    "←": "arrowLeft",
    "→": "arrowRight",
    "✔": "check",
    "✅": "check",
    "❌": "close",
    "✘": "close",
    "✕": "close",
    "📍": "mapPin",
    "📖": "book",
    "🎲": "dice",
    "🔒": "blocked",
};

/** Replace only symbols with a real matching sprite; unmatched copy stays untouched. */
export default function AssetIconText({ children, size = 16 }: { children: ReactNode; size?: number }) {
    if (typeof children !== "string") return children;

    const symbols = Array.from(children);
    const parts: ReactNode[] = [];
    let text = "";
    const appendText = () => {
        if (text) parts.push(text);
        text = "";
    };

    for (let index = 0; index < symbols.length; index += 1) {
        const symbol = symbols[index];
        const isLeadingPlus = symbol === "+" && symbols.slice(0, index).every((part) => part.trim() === "") &&
            symbols[index + 1]?.trim() === "";
        const icon = isLeadingPlus ? "plus" : symbol === "+" ? undefined : SYMBOL_ICONS[symbol];
        if (icon) {
            appendText();
            parts.push(<HudIcon key={`icon-${index}`} name={icon} size={size} />);
            // Some authored labels include the emoji-presentation selector; the sprite already carries its art.
            if (symbols[index + 1] === "\uFE0F") index += 1;
        } else {
            text += symbol;
        }
    }
    appendText();
    return <>{parts}</>;
}
