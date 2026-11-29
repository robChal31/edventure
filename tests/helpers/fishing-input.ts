import type { FishingReelInput, FishingReelState } from "../../src/game/activities/fishing/reeling-challenge";

/** Drive the real public input API; never skip a clash, edit model state, or award a catch. */
export function hybridInput(state: FishingReelState, send: (input: FishingReelInput) => void,
    { track = true, winClash = true } = {}) {
    if (state.stage === "ready") { send({ type: "hold", held: true }); return; }
    if (state.stage !== "reeling") return;
    if (state.clash.phase === "tracking") send({ type: "hold", held: track ? state.fish >= state.zone : state.fish < state.zone });
    else if (state.clash.phase === "ready") send(state.clash.assist ? { type: "hold", held: true } : { type: "tap" });
    else if (state.clash.phase === "active") {
        if (state.clash.assist) send({ type: "hold", held: winClash });
        else if (winClash) send({ type: "tap" });
    }
}
