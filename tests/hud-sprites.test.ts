import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { HUD_SPRITES, HUD_SPRITESHEET_SIZE, HUD_SPRITESHEET_URL, hudSpriteFrameIsValid } from "../src/components/ui/hud-sprites";
import { QUESTION_ICON_SOURCE } from "../src/components/ui/question-icon";
import { QUEST_SCROLL_ICON_SOURCE } from "../src/components/ui/scroll-icon";

test("HUD sprites: every named frame stays inside the original atlas and the PNG dimensions match", () => {
    const sheetPath = `public${HUD_SPRITESHEET_URL}`;
    assert.ok(existsSync(sheetPath), `missing original HUD atlas: ${sheetPath}`);
    const png = readFileSync(sheetPath);
    assert.equal(png.readUInt32BE(16), HUD_SPRITESHEET_SIZE.width);
    assert.equal(png.readUInt32BE(20), HUD_SPRITESHEET_SIZE.height);

    for (const [name, frame] of Object.entries(HUD_SPRITES)) {
        assert.ok(hudSpriteFrameIsValid(frame), `${name} frame is outside the atlas`);
    }
});

test("HUD audio controls use the authored loudspeaker and muted-speaker frames", () => {
    assert.deepEqual(HUD_SPRITES.audioOn, { x: 144, y: 64, width: 16, height: 16 });
    assert.deepEqual(HUD_SPRITES.audioOff, { x: 96, y: 64, width: 16, height: 16 });
});

test("Help and quest icon sources are distinct, relevant original pixel-art frames", () => {
    assert.deepEqual(
        { url: QUESTION_ICON_SOURCE.url, width: QUESTION_ICON_SOURCE.width, height: QUESTION_ICON_SOURCE.height,
            x: QUESTION_ICON_SOURCE.x, y: QUESTION_ICON_SOURCE.y, frameWidth: QUESTION_ICON_SOURCE.frameWidth, frameHeight: QUESTION_ICON_SOURCE.frameHeight },
        { url: "/assets/images/ui/icons.png", width: 702, height: 64, x: 288, y: 16, frameWidth: 16, frameHeight: 16 },
    );
    assert.deepEqual(
        { url: QUEST_SCROLL_ICON_SOURCE.url, width: QUEST_SCROLL_ICON_SOURCE.width, height: QUEST_SCROLL_ICON_SOURCE.height,
            x: QUEST_SCROLL_ICON_SOURCE.x, y: QUEST_SCROLL_ICON_SOURCE.y, frameWidth: QUEST_SCROLL_ICON_SOURCE.frameWidth, frameHeight: QUEST_SCROLL_ICON_SOURCE.frameHeight },
        { url: "/assets/images/farm asset pack/Icons/RPG icons/Extras/Books.png", width: 240, height: 64,
            x: 0, y: 48, frameWidth: 16, frameHeight: 16 },
    );

    for (const source of [QUESTION_ICON_SOURCE, QUEST_SCROLL_ICON_SOURCE]) {
        const path = `public${source.url}`;
        assert.ok(existsSync(path), `missing icon source: ${path}`);
        const png = readFileSync(path);
        assert.equal(png.readUInt32BE(16), source.width);
        assert.equal(png.readUInt32BE(20), source.height);
    }
});

test("Phaser uses a small cursor cropped from the HUD pointer frame", () => {
    const cursorPath = "public/assets/images/ui/hud-pointer.png";
    assert.ok(existsSync(cursorPath), "missing cropped HUD pointer cursor");
    const cursor = readFileSync(cursorPath);
    assert.equal(cursor.readUInt32BE(16), 16);
    assert.equal(cursor.readUInt32BE(20), 16);

    const scene = readFileSync("src/game/scenes/game-scene.ts", "utf8");
    assert.ok(scene.includes('url("/assets/images/ui/hud-pointer.png") 1 1, pointer'));
});
