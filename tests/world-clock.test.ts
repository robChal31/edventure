import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLOCK2_FRAME, CLOCK2_HUD_SHEET, clock2FrameColumn } from "../src/game/world/clock-hud";

test("World clock HUD: Clock 2 sheet has the expected five time frames and selects them through the day", () => {
    const sheet = readFileSync(`public${CLOCK2_HUD_SHEET}`);
    assert.equal(sheet.readUInt32BE(16), CLOCK2_FRAME.width * CLOCK2_FRAME.columns);
    assert.equal(sheet.readUInt32BE(20), CLOCK2_FRAME.height * CLOCK2_FRAME.rows);
    assert.deepEqual([0, 287, 288, 576, 864, 1152, 1439, 1440, -1, NaN].map(clock2FrameColumn),
        [0, 0, 1, 2, 3, 4, 4, 0, 4, 0]);
});
