import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { playReelingLoop, preloadReelingSounds, REELING_SOUND } from "../src/game/common/audio/reeling-sound";
import { ASSET_KEYS, PLAYER_ANIMATION_KEYS } from "../src/game/common/assets";
import FishingReelPanel, { REEL_BOBBER_ICON } from "../src/components/student/fishing-reel-panel";
import { ReelingChallenge } from "../src/game/activities/fishing/reeling-challenge";
import { reelLinePath, reelPose } from "../src/game/activities/fishing/reeling-presentation";
import { hasTranslation, translate } from "../src/i18n/translate";
import { Footsteps } from "../src/game/common/audio/footsteps";

class AudioParamStub {
    value = 0;
    changes: { kind: string; value: number; at: number }[] = [];
    setValueAtTime(value: number, at: number) { this.value = value; this.changes.push({ kind: "set", value, at }); }
    linearRampToValueAtTime(value: number, at: number) { this.value = value; this.changes.push({ kind: "ramp", value, at }); }
    cancelScheduledValues(at: number) { this.changes.push({ kind: "cancel", value: this.value, at }); }
}
class AudioNodeStub {
    connections: unknown[] = [];
    disconnects = 0;
    connect(target: unknown) { this.connections.push(target); return target; }
    disconnect() { this.disconnects += 1; }
}
class SourceStub extends AudioNodeStub {
    buffer: unknown = null;
    loop = false;
    starts: number[] = [];
    stops: (number | undefined)[] = [];
    onended: (() => void) | null = null;
    start(at: number) { this.starts.push(at); }
    stop(at?: number) { this.stops.push(at); }
}
class AudioStub {
    state = "running";
    currentTime = 10;
    destination = {};
    decoded: ArrayBuffer[] = [];
    sources: SourceStub[] = [];
    gains: (AudioNodeStub & { gain: AudioParamStub })[] = [];
    async decodeAudioData(data: ArrayBuffer) { this.decoded.push(data); return { marker: new Uint8Array(data)[0], duration: 2.08975 }; }
    createBufferSource() { const source = new SourceStub(); this.sources.push(source); return source; }
    createGain() { const gain = Object.assign(new AudioNodeStub(), { gain: new AudioParamStub() }); this.gains.push(gain); return gain; }
    get context() { return this as unknown as AudioContext; }
}
const settleAudio = () => new Promise<void>(resolve => setImmediate(resolve));
const recording = (url: string) => new Response(Uint8Array.of(url.includes("smooth") ? 1 : 2));

test("reeling recordings: use both of the user's real MP3s, never a synthesized substitute", () => {
    const files = Object.values(REELING_SOUND.urls).map(url => readFileSync(`public${url}`));
    for (const file of files) { assert.equal(file.subarray(0, 3).toString(), "ID3"); assert.ok(file.length > 1000); }
    assert.notDeepEqual(files[0], files[1]);
    assert.ok(!readFileSync("src/game/common/audio/reeling-sound.ts", "utf8").includes("Math.sin"));
});

test("reeling recordings: preload/decode once without playing; one phase-aligned pair per hold, crossfade tension without restarts", async t => {
    const fetched: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string) => { fetched.push(url); return recording(url); });
    const audio = new AudioStub();
    await preloadReelingSounds(audio.context); await preloadReelingSounds(audio.context);
    assert.equal(fetched.length, 2); assert.equal(audio.decoded.length, 2); assert.equal(audio.sources.length, 0);
    const loop = playReelingLoop(audio.context); await settleAudio();
    assert.equal(audio.sources.length, 2); assert.equal(fetched.length, 2);
    assert.equal(audio.gains[0].gain.value, REELING_SOUND.gain); assert.equal(audio.gains[1].gain.value, 0);
    for (let i = 0; i < 40; i++) loop.setTense(false);
    const changes = audio.gains[0].gain.changes.length;
    loop.setTense(true); loop.setTense(true);
    assert.equal(audio.gains[0].gain.changes.length, changes + 3);
    assert.equal(audio.gains[0].gain.value, 0); assert.equal(audio.gains[1].gain.value, REELING_SOUND.gain);
    assert.equal(audio.gains[1].gain.changes.at(-1)?.at, 10 + REELING_SOUND.crossfadeSeconds);
    loop.setTense(false); assert.equal(audio.sources.length, 2);
    for (const source of audio.sources) {
        assert.equal(source.loop, true); assert.deepEqual(source.starts, [10]); assert.deepEqual(source.stops, [10 + REELING_SOUND.maxSeconds]);
    }
    loop.stop();
});

test("reeling recordings: release fades both sources, idempotent old cleanup never stops a newer hold", async t => {
    t.mock.method(globalThis, "fetch", async (url: string) => recording(url));
    const audio = new AudioStub(), loop = playReelingLoop(audio.context); await settleAudio();
    audio.currentTime = 10.3; loop.stop();
    for (const [i, source] of audio.sources.entries()) {
        assert.ok(source.stops.at(-1)! < 10.34); assert.equal(audio.gains[i].gain.changes.at(-1)?.value, 0);
    }
    const counts = audio.sources.map(source => source.stops.length); loop.stop(); loop.setTense(true);
    assert.deepEqual(audio.sources.map(source => source.stops.length), counts);
    const next = playReelingLoop(audio.context, true); await settleAudio();
    assert.equal(audio.sources.length, 4); assert.equal(audio.decoded.length, 2);
    loop.stop(); assert.equal(audio.sources[2].stops.length, 1);
    audio.sources[0].onended?.(); audio.sources[1].onended?.(); next.stop();
    audio.sources[2].onended?.(); audio.sources[3].onended?.();
    assert.ok(audio.sources.every(source => source.disconnects === 1));
    assert.ok(audio.gains.every(gain => gain.disconnects === 1));
    assert.ok(audio.gains.every(gain => gain.gain.changes.every(c => c.value >= 0 && c.value <= REELING_SOUND.gain)));
});

test("reeling recordings: releasing before a slow fetch/decode finishes cannot produce any delayed sound", async t => {
    const finish: (() => void)[] = [];
    t.mock.method(globalThis, "fetch", (url: string) => new Promise<Response>(resolve => finish.push(() => resolve(recording(url)))));
    const audio = new AudioStub(), old = playReelingLoop(audio.context);
    await settleAudio(); old.setTense(true); old.stop(); old.stop();
    assert.equal(finish.length, 2); finish.forEach(resolve => resolve()); await settleAudio();
    assert.equal(audio.sources.length, 0);
    const fresh = playReelingLoop(audio.context); await settleAudio();
    assert.equal(audio.sources.length, 2); old.stop(); assert.equal(audio.sources[0].stops.length, 1); fresh.stop();
});

test("reeling recordings: natural end and suspended/closed contexts clean up with no later unlock tail", async t => {
    t.mock.method(globalThis, "fetch", async (url: string) => recording(url));
    const audio = new AudioStub(), loop = playReelingLoop(audio.context); await settleAudio();
    audio.sources.forEach(source => source.onended?.()); loop.stop();
    assert.ok(audio.sources.every(source => source.disconnects === 1 && source.stops.length === 1));
    const next = playReelingLoop(audio.context); await settleAudio(); audio.state = "suspended"; next.stop(); next.stop();
    assert.ok(audio.sources.slice(2).every(source => source.stops.at(-1) === undefined && source.disconnects === 1));
    audio.state = "closed"; playReelingLoop(audio.context).stop(); await settleAudio(); assert.equal(audio.sources.length, 4);
    playReelingLoop(null).stop(); await preloadReelingSounds(null);
});

test("reeling recordings: failed requests retry, unavailable/partial nodes stay optional, one missing recording has a safe fallback", async t => {
    let failed = true;
    t.mock.method(globalThis, "fetch", async (url: string) => failed ? new Response(null, { status: 404 }) : recording(url));
    const audio = new AudioStub(); await preloadReelingSounds(audio.context); assert.equal(audio.decoded.length, 0);
    failed = false; await preloadReelingSounds(audio.context); assert.equal(audio.decoded.length, 2);
    for (const method of ["createBufferSource", "createGain"] as const) {
        const broken = new AudioStub(); broken[method] = () => { throw new Error("Audio device unavailable"); };
        const loop = playReelingLoop(broken.context); await settleAudio(); assert.doesNotThrow(() => loop.stop());
        assert.ok(broken.sources.every(source => source.disconnects === 1));
    }
    t.mock.method(globalThis, "fetch", async (url: string) => url.includes("tense") ? new Response(null, { status: 404 }) : recording(url));
    const partial = new AudioStub(), loop = playReelingLoop(partial.context, true); await settleAudio();
    assert.equal(partial.sources.length, 1); assert.equal(partial.gains[0].gain.value, REELING_SOUND.gain); loop.stop();
    const damaged = playReelingLoop(audio.context); await settleAudio();
    audio.gains[0].gain.cancelScheduledValues = () => { throw new Error("Device lost during release"); };
    assert.doesNotThrow(() => damaged.stop()); assert.equal(audio.sources[0].disconnects, 1);
    const undecodable = new AudioStub(); undecodable.decodeAudioData = async () => { throw new Error("Codec unavailable"); };
    const failedDecode = playReelingLoop(undecodable.context); await settleAudio();
    assert.equal(undecodable.sources.length, 0); assert.doesNotThrow(() => failedDecode.stop());
});

function nativePlayer() {
    const plays: { key: string; repeat: number }[] = [];
    const events = new EventEmitter();
    const body = { setSize() {}, setOffset() {}, setVelocity() {}, offset: { x: 0, y: 0 } };
    const missing = new Set<string>();
    const scene = { events, add: { existing() {} }, physics: { add: { existing() {} } },
        anims: { exists: (key: string) => !missing.has(key) }, time: { delayedCall: (_time: number, done: () => void) => done() } };
    class Sprite extends EventEmitter {
        scene: typeof scene; body = body; active = true; flipX = false;
        constructor(value: typeof scene) { super(); this.scene = value; }
        setFlipX(value: boolean) { this.flipX = value; return this; }
        play(value: { key: string; repeat: number }) { plays.push(value); return this; }
    }
    const sandboxModule = { exports: {} };
    const source = ts.transpileModule(readFileSync("src/game/game-objects/player/player.ts", "utf8"), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    }).outputText;
    runInNewContext(source, { module: sandboxModule, exports: sandboxModule.exports, require: (path: string) => {
        if (path === "phaser") return { Physics: { Arcade: { Sprite } }, GameObjects: { Events: { DESTROY: "destroy" } },
            Scenes: { Events: { UPDATE: "update", SHUTDOWN: "shutdown", PAUSE: "pause", SLEEP: "sleep" } },
            Animations: { Events: { ANIMATION_UPDATE: "animationupdate", ANIMATION_COMPLETE: "animationcomplete" } } };
        if (path.endsWith("/footsteps")) return { Footsteps };
        if (path.endsWith("/sfx")) return { sfx: { footstep: () => () => {} } };
        if (path.endsWith("/assets")) return { ASSET_KEYS, PLAYER_ANIMATION_KEYS };
        if (path.endsWith("/serenade-assets")) return { FLUTE_ANIMATION: "flute" };
        if (path.endsWith("/player-fishing-animations")) return {
            FISHING_SHEET: { splashFrame: 10 }, fishingAnimationKey: (state: string, facing: string) => `${state}_${facing}`,
            fishingFlipX: (facing: string) => facing === "left",
        };
        throw new Error(`Unexpected player dependency: ${path}`);
    } });
    const { Player } = sandboxModule.exports as typeof import("../src/game/game-objects/player/player");
    const player = new Player({ scene: scene as never, position: { x: 376, y: 360 }, assetKey: "PLAYER", controls: {} as never, facing: "left" });
    return { player, plays, missing };
}

test("native reeling pose: holds loop roll without ending the cast; release uses hooked, and actual retrieval remains one-shot", () => {
    const { player, plays } = nativePlayer();
    const before = plays.length; player.playFishingReel(); assert.equal(plays.length, before, "no imaginary rod on resumed dry-land spawns");
    player.castLine(true); player.emit("animationcomplete", { key: "cast_left" });
    player.playFishingReel();
    assert.equal(plays.at(-1)?.key, "roll_left"); assert.equal(plays.at(-1)?.repeat, -1);
    assert.equal(player.isFishing, true); assert.equal(player.facing, "left"); assert.equal(player.flipX, true);
    player.playFishingBite(); assert.equal(plays.at(-1)?.key, "hooked_left"); assert.equal(plays.at(-1)?.repeat, -1);
    player.playFishingReel();
    let retrieved = 0; player.reelIn(() => retrieved += 1);
    assert.equal(plays.at(-1)?.key, "roll_left"); assert.equal(plays.at(-1)?.repeat, 0);
    player.emit("animationcomplete", { key: "roll_left" });
    assert.equal(retrieved, 1); assert.equal(player.isFishing, false);
    assert.equal(player.listenerCount("animationcomplete"), 0);
});

test("native reeling pose: missing animation never resolves the catch or strands its later result", () => {
    const { player, missing } = nativePlayer(); player.castLine(true); player.emit("animationcomplete", { key: "cast_left" });
    missing.add("roll_left"); assert.doesNotThrow(() => player.playFishingReel());
    assert.equal(player.isFishing, true);
    let retrieved = false; player.reelIn(() => retrieved = true);
    assert.equal(retrieved, true); assert.equal(player.isFishing, false);
    const meta = JSON.parse(readFileSync("public/assets/animations/player/fishing/fishing_roll_animation.json", "utf8"));
    assert.deepEqual(meta.meta.frameTags.map((tag: { name: string; from: number; to: number }) => [tag.name, tag.to - tag.from + 1]),
        [["fishing_roll_down", 4], ["fishing_roll_back", 4], ["fishing_roll_side", 4]]);
});

test("reeling presentation: original bobber/fish (no rod), connected tension, crank, localized cues and honest pause", () => {
    const icon = readFileSync(`public${REEL_BOBBER_ICON}`); assert.equal(icon.readUInt32BE(16), 6); assert.equal(icon.readUInt32BE(20), 4);
    const model = new ReelingChallenge("visible"); model.input({ type: "tap" }); model.update(100);
    const state = model.snapshot(), original = JSON.stringify(state);
    const render = (suspended = false, effort = state.effort, tension = state.tension) => renderToStaticMarkup(createElement(FishingReelPanel, {
        state: { ...state, effort, tension }, controller: null, suspended, onPause: () => {},
    }));
    const held = render(); assert.ok(held.includes('data-reeling="true"')); assert.ok(held.includes('data-active="true"'));
    for (const part of ["fishing-reel-line", "fishing-reel-bobber", "fishing-reel-wake", "fishing-reel-spool"]) assert.ok(held.includes(part));
    assert.ok(held.includes(`d="${reelLinePath(reelPose(state))}"`));
    assert.notEqual(render(false, false, 0.2), held, "tension/effort, not a separate steering mode, drives the presentation");
    assert.ok(held.includes(translate("id", "Reeling"))); assert.ok(render(false, false).includes(translate("id", "Fish on!")));
    assert.ok(render(true).includes('data-reeling="false"')); assert.ok(render(true).includes('data-active="false"'));
    assert.equal(JSON.stringify(state), original, "presentation never edits the catch simulation"); assert.ok(!held.includes("fishing-reel-rod"));
    for (const label of ["Reeling", "Fish pulling!", "Tap to start"]) assert.ok(hasTranslation(label));
    const css = readFileSync("src/app/globals.css", "utf8");
    assert.ok(css.includes("background-size: 192px 48px")); assert.ok(css.includes("background-size: 128px 32px"));
    assert.ok(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.fishing-reel-spool[\s\S]*?animation: none !important/.test(css));
});
