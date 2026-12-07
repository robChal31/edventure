import { test } from "node:test";
import assert from "node:assert/strict";
import { IntermittentRainCycle, RAIN_TIMING } from "../src/game/world/intermittent-rain-cycle";

test("village rain: a dry interval is followed by a short shower, then a long clear break", () => {
    const weather = new IntermittentRainCycle(() => 0);
    assert.equal(weather.raining, false);
    assert.equal(weather.advance(RAIN_TIMING.firstShowerMs[0] - 1), false);
    assert.equal(weather.advance(1), true, "the first shower begins after the opening dry stretch");
    assert.equal(weather.advance(RAIN_TIMING.showerMs[0] - 1), true);
    assert.equal(weather.advance(1), false, "rain ends automatically");
    assert.equal(weather.advance(RAIN_TIMING.clearMs[0] - 1), false);
    assert.equal(weather.advance(1), true, "showers return only after another clear interval");
});

test("village rain: invalid deltas do not change state and long frames catch up across weather phases", () => {
    const weather = new IntermittentRainCycle(() => 0);
    assert.equal(weather.advance(Number.NaN), false);
    assert.equal(weather.advance(-10), false);
    assert.equal(weather.advance(0), false);
    assert.equal(weather.advance(
        RAIN_TIMING.firstShowerMs[0] + RAIN_TIMING.showerMs[0] + RAIN_TIMING.clearMs[0]
    ), true);
});

test("village weather: shower timing stays occasional with readable rain durations", () => {
    const [firstMin, firstMax] = RAIN_TIMING.firstShowerMs;
    const [rainMin, rainMax] = RAIN_TIMING.showerMs;
    const [clearMin, clearMax] = RAIN_TIMING.clearMs;
    assert.ok(firstMin >= 10_000 && firstMax <= 40_000);
    assert.ok(rainMin >= 5_000 && rainMax <= 20_000);
    assert.ok(clearMin >= 30_000 && clearMax >= rainMax * 2);
});
