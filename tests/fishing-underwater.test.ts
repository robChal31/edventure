import { hybridInput } from "./helpers/fishing-input";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import FishingReelPanel from "../src/components/student/fishing-reel-panel";
import { ReelingChallenge, REELING_RULES, type FishingReelState } from "../src/game/activities/fishing/reeling-challenge";
import { getActivity } from "../src/quiz/activities";
import { hasTranslation, translate } from "../src/i18n/translate";

function render(changes: Partial<FishingReelState> = {}, suspended = false) {
    return renderToStaticMarkup(createElement(FishingReelPanel, {
        state: { ...new ReelingChallenge("underwater-view").snapshot(), ...changes },
        controller: null, suspended, onPause() {},
    }));
}
function style(html: string, className: string) {
    const match = html.match(new RegExp(`class="${className}" style="([^"]+)"`));
    assert.ok(match, className);
    return Object.fromEntries(match[1].split(";").filter(Boolean).map(property => {
        const colon = property.indexOf(":"); return [property.slice(0, colon), property.slice(colon + 1)];
    }));
}

test("underwater reel: the surface float follows the actual control, not a fixed left edge or the fish", () => {
    const reel = new ReelingChallenge("float-controls");
    reel.input({ type: "hold", held: true }); const right = reel.update(100);
    reel.input({ type: "hold", held: false }); const left = reel.update(100);
    assert.ok(right.zone > left.zone);
    for (const state of [right, left]) {
        const html = render(state);
        assert.equal(parseFloat(style(html, "fishing-reel-bobber").left), state.zone * 100);
        assert.equal(parseFloat(style(html, "fishing-reel-wake").left), state.zone * 100);
        assert.equal(parseFloat(style(html, "fishing-reel-fish").left), state.fish * 100);
        const band = style(html, "fishing-reel-zone");
        assert.equal(parseFloat(band.left), (state.zone - state.zoneWidth / 2) * 100);
        assert.equal(parseFloat(band.width), state.zoneWidth * 100, "visible band matches actual contact width");
    }
});

test("underwater reel: line attaches to the moving surface float and underwater fish at all control positions", () => {
    const half = REELING_RULES.zoneWidth / 2;
    for (const zone of [half, 0.5, 1 - half]) for (const fish of [0.18, 0.5, 0.82]) {
        for (const holding of [false, true]) for (const paused of [false, true]) {
            const html = render({ stage: "reeling", zone, fish, holding, paused });
            const path = html.match(/class="fishing-reel-line" d="M (\d+) 18 Q (\d+) (\d+) (\d+) 66"/);
            assert.ok(path); assert.equal(Number(path[1]), Math.round(zone * 500));
            assert.equal(Number(path[4]), Math.round(fish * 500));
            assert.equal(Number(path[3]), holding && !paused ? 42 : 84, "taut on hold, bowed on release/pause");
        }
    }
    const suspended = render({ stage: "reeling", holding: true }, true);
    assert.ok(suspended.includes('d="M 250 18 Q 278 84 250 66"'));
});

test("underwater reel: native fish art faces the swim direction, independently of upcoming warning arrows", () => {
    const directions = new Set<number>();
    for (let index = 1; index <= 24; index++) {
        const reel = new ReelingChallenge(`fishing-reel-${index}`); reel.input({ type: "hold", held: true });
        let previous = reel.snapshot();
        for (let frame = 0; frame < 600 && previous.stage === "reeling"; frame++) {
            hybridInput(previous, input => reel.input(input));
            const state = reel.update(1000 / 60), movement = state.fish - previous.fish;
            directions.add(state.fishDirection);
            // A frame straddling a reversal can include movement from both legs.
            if (state.fishDirection === previous.fishDirection && Math.abs(movement) > 1e-8) {
                assert.equal(Math.sign(movement), state.fishDirection, `${state.id}: actual mirrored swim direction`);
            }
            previous = state;
        }
    }
    assert.deepEqual([...directions].sort(), [-1, 1]);
    for (const fishDirection of [-1, 1] as const) {
        const html = render({ fishDirection, fight: "warning", fightDirection: -fishDirection as -1 | 1, stage: "reeling" });
        assert.ok(html.includes(`data-fish-direction="${fishDirection}"`));
        assert.ok(html.includes(`data-fight-direction="${-fishDirection}"`));
        assert.ok(html.includes("fishing-reel-fish-art"));
    }
    const css = readFileSync("src/app/globals.css", "utf8");
    assert.match(css, /\[data-fish-direction="-1"\] \.fishing-reel-fish-art\s*\{ transform: scaleX\(-1\); \}/);
    assert.match(css, /\.fishing-reel-bobber\s*\{[^}]*top: 18%/);
    assert.match(css, /\.fishing-reel-fish\s*\{[^}]*top: 66%/);
});

test("underwater reel: wood frame and seaweed reuse original pack art, with no rod or extra layout layer", () => {
    const frame = readFileSync("public/assets/images/ui/fishing-window.png");
    assert.equal(frame.readUInt32BE(16), 30); assert.equal(frame.readUInt32BE(20), 19);
    const seaweed = readFileSync("public/assets/images/farm asset pack/Objects/Exterior/Beach/sea coral.png");
    assert.equal(seaweed.readUInt32BE(16), 176); assert.equal(seaweed.readUInt32BE(20), 144);
    const html = render();
    assert.ok(html.includes("fishing-reel-surface")); assert.ok(html.includes("fishing-reel-seabed"));
    assert.equal((html.match(/class="fishing-reel-seaweed(?: is-small)?"/g) ?? []).length, 4);
    assert.ok(!html.includes("fishing-reel-rod")); assert.ok(!html.includes("data-placement"));
    const css = readFileSync("src/app/globals.css", "utf8");
    assert.ok(css.includes('border-image: url("/assets/images/ui/fishing-window.png") 4 stretch'));
    assert.ok(css.includes("no-repeat -64px -32px / 352px 288px"));
    assert.ok(css.includes(".fishing-reel-bobber,\n    .fishing-reel-wake"), "new float motion is covered by reduced-motion rules");
});

test("underwater reel: forgiving tuning retains genuine stakes, six surge patterns and a timed active challenge", () => {
    assert.equal(REELING_RULES.zoneWidth, 0.34); assert.equal(REELING_RULES.finishingZoneWidth, 0.3);
    assert.equal(REELING_RULES.gainPerSecond, 0.18); assert.equal(REELING_RULES.lossPerSecond, 0.2);
    assert.equal(REELING_RULES.slipGraceMs, 180); assert.equal(REELING_RULES.warningMs, 500);
    assert.equal(REELING_RULES.graceMs, 800); assert.equal(REELING_RULES.limitMs, 9000);
    // Slow, imperfect corrections can recover after a late input, rather than needing a perfect bot.
    for (let index = 1; index <= 24; index++) {
        const reel = new ReelingChallenge(`fishing-reel-${index}`); reel.input({ type: "hold", held: true });
        let state = reel.snapshot(), nextInput = 0;
        while (state.stage === "reeling") {
            if (state.clash.phase !== "tracking") {
                hybridInput(state, input => reel.input(input)); nextInput = 0;
            } else if (state.elapsedMs >= nextInput) {
                reel.input({ type: "hold", held: state.fish >= state.zone }); nextInput = state.elapsedMs + 350;
            }
            state = reel.update(1000 / 60);
        }
        assert.equal(state.stage, "caught", state.id);
    }
});

test("underwater reel: instructions describe the float and light band in ID/EN without lengthening the quick intro", () => {
    const messages = ["Keep the fish in the glow below the float. Hold: right. Release: left.",
        "Float over fish. Hold → Release ←",
        "Hold F / Space or the button to move the float right; release to drift left. Keep the fish in the glow beneath it to fill the catch meter.",
        "Reeling: hold right, release left; align the float above the fish"];
    for (const message of messages) {
        assert.ok(hasTranslation(message)); assert.equal(translate("en", translate("id", message)), message);
    }
    const html = render();
    assert.ok(html.includes(translate("id", messages[0]))); assert.ok(html.includes(translate("id", messages[1])));
    assert.ok(getActivity("fishing").guide.steps.includes(messages[2]));
    assert.ok(getActivity("fishing").quickInstruction.split(/\s+/).length <= 30);
});
