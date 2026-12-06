import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DAY_CYCLE_DURATION_MS, GameClock, formatGameTime, getDayPhase, getDisplayedGameMinute, sampleDayLighting } from "../src/game/world/day-night-cycle";

test("Hub clock: advances through a four-minute test day and keeps fractional minutes between UI ticks", () => {
    const clock = new GameClock();
    assert.equal(clock.minuteOfDay, 17 * 60, "the Hub opens in golden-hour dusk");
    assert.equal(clock.advance(1_000 / 12), false);
    assert.equal(clock.minuteOfDay, 17 * 60);
    assert.equal(clock.fractionalMinuteOfDay, 17 * 60 + 0.5);
    assert.equal(clock.advance(1_000 / 12), true, "the in-game clock advances six minutes per real second");
    assert.equal(clock.minuteOfDay, 17 * 60 + 1);
    assert.equal(clock.advance(Number.NaN), false);
    assert.equal(clock.advance(-5), false);

    const sunsetClock = new GameClock();
    sunsetClock.advance(10_000);
    assert.equal(sunsetClock.minuteOfDay, 18 * 60, "sunset arrives after 10 seconds in the four-minute test cycle");
    assert.equal(getDayPhase(sunsetClock.minuteOfDay), "dusk");
    sunsetClock.advance(15_000);
    assert.equal(sunsetClock.minuteOfDay, 19 * 60 + 30);
    assert.equal(getDayPhase(sunsetClock.minuteOfDay), "night");

    const fullDayClock = new GameClock();
    assert.equal(fullDayClock.advance(DAY_CYCLE_DURATION_MS), false, "a complete cycle returns to the same displayed minute");
    assert.equal(fullDayClock.minuteOfDay, 17 * 60);
    assert.equal(getDisplayedGameMinute(17 * 60 + 4), 17 * 60, "the fast HUD clock updates in five-minute steps");
    assert.equal(getDisplayedGameMinute(17 * 60 + 5), 17 * 60 + 5);
    assert.equal(getDisplayedGameMinute(24 * 60 - 1), 24 * 60 - 5);
    assert.equal(formatGameTime(17 * 60), "17:00");
    assert.equal(formatGameTime(24 * 60), "00:00");
    assert.equal(formatGameTime(-1), "23:59");
});

test("Hub HUD: top-left time uses the weather sprite sheet and student controls are in the menu", () => {
    const weather = readFileSync("public/assets/images/farm asset pack/UI/weather icons.png");
    assert.equal(weather.readUInt32BE(16), 160);
    assert.equal(weather.readUInt32BE(20), 48);
    const clock = readFileSync("src/components/student/hub-clock.tsx", "utf8");
    const css = readFileSync("src/app/globals.css", "utf8");
    const screen = readFileSync("src/components/student/game-screen.tsx", "utf8");
    const menu = readFileSync("src/components/student/game-menu.tsx", "utf8");
    const badge = readFileSync("src/components/student/hub/student-badge.tsx", "utf8");

    assert.ok(clock.includes("hub-clock-weather-icon--${weatherIcon}"));
    assert.equal(clock.includes("<svg"), false, "the Hub clock no longer draws a substitute icon");
    assert.ok(css.includes("UI/weather%20icons.png"));
    assert.ok(css.includes(".hub-clock-weather-icon--moon { background-position: -128px -64px; }"));
    assert.match(css, /\.hub-clock-panel\s*\{[^}]*left:/);
    const desktopHudCss = css.split("@media (min-width: 640px) {")[1]?.split("\n}")[0] ?? "";
    assert.match(desktopHudCss, /\.hub-clock-panel\s*\{[^}]*left:/);
    assert.doesNotMatch(desktopHudCss, /\.hub-clock-panel\s*\{[^}]*right:/);
    assert.ok(screen.includes("account={badge}"));
    assert.equal(screen.includes("game-hub-header"), false);
    assert.ok(menu.includes("{account && <div"));
    assert.ok(badge.includes("t(\"Sign out\")"));
    assert.equal(badge.includes("tabIndex={-1}"), false);
});

test("Hub lighting profile: bright daytime, warm dusk, cool readable night, and smooth dawn transitions", () => {
    const midnight = sampleDayLighting(0);
    const noon = sampleDayLighting(12 * 60);
    const sunset = sampleDayLighting(18 * 60);
    const night = sampleDayLighting(22 * 60);
    const dawn = sampleDayLighting(5 * 60 + 30);

    assert.equal(getDayPhase(5 * 60 + 30), "dawn");
    assert.equal(getDayPhase(12 * 60), "day");
    assert.equal(getDayPhase(18 * 60), "dusk");
    assert.equal(getDayPhase(22 * 60), "night");
    assert.equal(noon.lampIntensity, 0, "street lamps stay off during bright daytime");
    assert.equal(midnight.lampIntensity, 1, "street lamps are fully lit overnight");
    assert.ok(sunset.lampIntensity > 0 && sunset.lampIntensity < 1, "lamps fade in gently around sunset");
    assert.ok(dawn.lampIntensity > 0, "lamps fade out gradually through dawn");
    assert.ok(noon.tintAlpha < night.tintAlpha, "the daytime cool wash remains very subtle");
    assert.ok(night.ambientColor !== noon.ambientColor, "ambient light changes with the time of day");

    for (const midpoint of [270, 330, 390, 450, 720, 930, 990, 1080, 1170, 1260, 1439]) {
        const profile = sampleDayLighting(midpoint);
        assert.ok(profile.tintAlpha >= 0 && profile.tintAlpha <= 1);
        assert.ok(profile.lampIntensity >= 0 && profile.lampIntensity <= 1);
        assert.ok(Number.isSafeInteger(profile.ambientColor));
    }

    const beforeSunset = sampleDayLighting(17 * 60 + 59.9);
    const afterSunset = sampleDayLighting(18 * 60 + 0.1);
    assert.ok(Math.abs(beforeSunset.tintAlpha - afterSunset.tintAlpha) < 0.001, "color grading eases across keyframes instead of popping");
});
