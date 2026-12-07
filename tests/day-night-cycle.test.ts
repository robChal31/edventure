import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DAY_CYCLE_DURATION_MS, GameClock, formatGameTime, getDayPhase, getDisplayedGameMinute, sampleDayLighting } from "../src/game/world/day-night-cycle";

test("World clock: advances through a four-minute day and keeps fractional minutes between UI ticks", () => {
    const clock = new GameClock();
    assert.equal(clock.minuteOfDay, 17 * 60, "the world opens in golden-hour dusk");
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

test("World HUD: Clock 2 animates by in-game time without a digital clock or phase label", () => {
    const clock = readFileSync("src/components/student/world-clock.tsx", "utf8");
    const css = readFileSync("src/app/globals.css", "utf8");
    const screen = readFileSync("src/components/student/game-screen.tsx", "utf8");
    const menu = readFileSync("src/components/student/game-menu.tsx", "utf8");
    const badge = readFileSync("src/components/student/hub/student-badge.tsx", "utf8");

    assert.ok(clock.includes("CLOCK2_HUD_SHEET"));
    assert.ok(clock.includes("clock2FrameColumn(minutesOfDay)"));
    assert.ok(clock.includes("world-clock-art"));
    assert.equal(clock.includes("formatGameTime"), false, "no digital time is printed on the HUD");
    assert.equal(clock.includes("PHASE_LABEL"), false, "no dawn/day/dusk/night caption is printed");
    assert.equal(clock.includes("<svg"), false, "the world clock uses the original sprite art");
    assert.ok(css.includes(".world-clock-art"));
    assert.match(css, /\.world-clock-panel\s*\{[^}]*left:/);
    const desktopHudCss = css.split("@media (min-width: 640px) {")[1]?.split("\n}")[0] ?? "";
    assert.match(desktopHudCss, /\.world-clock-panel\s*\{[^}]*left:/);
    assert.doesNotMatch(desktopHudCss, /\.world-clock-panel\s*\{[^}]*right:/);
    assert.match(css, /\.activity-hud\s*\{[^}]*top: calc\(104px \+ max\(/, "the activity HUD leaves room for the shared clock");
    assert.ok(screen.includes("account={badge}"));
    assert.equal(screen.includes("game-hub-header"), false);
    assert.ok(menu.includes("{account && <div"));
    assert.ok(badge.includes("t(\"Sign out\")"));
    assert.equal(badge.includes("tabIndex={-1}"), false);
});

test("World scene: the shared clock, lighting, cloud shadows, and rain continue on every map", () => {
    const scene = readFileSync("src/game/scenes/game-scene.ts", "utf8");
    const screen = readFileSync("src/components/student/game-screen.tsx", "utf8");
    const init = scene.split("public init(data?: GameSceneData): void {")[1]?.split("private get mapDefinition")[0] ?? "";
    const atmosphereInit = scene.split("#initOvercast(): void {")[1]?.split("#initWorldLighting(): void {")[0] ?? "";
    const update = scene.split("public update(time: number, delta: number): void {")[1]?.split("// Player: depth")[0] ?? "";

    assert.ok(scene.includes("#gameClock = new GameClock()"));
    assert.match(scene, /scene\.restart\(\) carries this clock through map and activity travel/);
    assert.equal(init.includes("#gameClock = new GameClock()"), false, "map restarts do not replace the shared clock");
    assert.ok(atmosphereInit.includes("new OvercastAtmosphere"));
    assert.ok(atmosphereInit.includes("new WorldWeather"));
    assert.equal(atmosphereInit.includes("this.#mapId"), false, "weather services initialize on every map");
    assert.ok(update.includes("this.#gameClock.advance(delta)"));
    assert.ok(update.includes("this.#overcast?.update(delta)"));
    assert.ok(update.includes("this.#worldWeather?.update(delta)"));
    assert.ok(update.includes("this.#worldLighting?.update(this.#gameClock.fractionalMinuteOfDay)"));
    assert.ok(update.includes("this.#publishWorldClock()"));
    assert.equal(update.includes("this.#mapId === HUB_MAP_ID"), false, "world atmosphere is not gated to the Hub");
    assert.ok(scene.includes('type: "world:clock"'));
    assert.match(screen, /mapId && !travelling && worldClock && <WorldClock/);
    assert.equal(screen.includes("setWorldClock(null)"), false, "map changes preserve the current global time");
});

test("World lighting profile: bright daytime, warm dusk, cool readable night, and smooth dawn transitions", () => {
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
    assert.equal(midnight.ambientColor, 0x8999bb, "the night ambient wash is slightly dimmer");
    assert.equal(midnight.tintAlpha, 0.24, "midnight gets a touch more cool darkness");
    assert.equal(sampleDayLighting(4 * 60).ambientColor, 0x8191b2, "pre-dawn stays a little darker too");
    assert.equal(sampleDayLighting(21 * 60).tintAlpha, 0.25, "late night keeps the darker grade");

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
