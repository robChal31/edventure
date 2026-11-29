import type { FishingReelInput, FishingReelState } from "../../src/game/activities/fishing/reeling-challenge";

/** Deliberate, paced public inputs, never a snapshot edit, skipped mechanic, or awarded catch. */
export function createReelDriver(tapEveryMs = 500) {
    let id = "", lastTapMs = -Infinity;
    return (state: FishingReelState, send: (input: FishingReelInput) => void, pulling = true) => {
        if (state.id !== id) { id = state.id; lastTapMs = -Infinity; }
        if (state.paused || (state.stage !== "ready" && state.stage !== "reeling")) return;
        if (state.assist) send({ type: "hold", held: pulling });
        else if (pulling && state.elapsedMs - lastTapMs + 1e-6 >= tapEveryMs) {
            send({ type: "tap" }); lastTapMs = state.elapsedMs;
        }
    };
}
