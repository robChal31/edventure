import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { playReelingLoop, reelingSamples, REELING_SOUND } from "../src/game/common/audio/reeling-sound";
import { ASSET_KEYS, PLAYER_ANIMATION_KEYS } from "../src/game/common/assets";
import FishingReelPanel, { REEL_ROD_ICON } from "../src/components/student/fishing-reel-panel";
import { ReelingChallenge } from "../src/game/activities/fishing/reeling-challenge";
import { hasTranslation, translate } from "../src/i18n/translate";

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
    sampleRate = 48000;
    destination = {};
    buffers: Float32Array[] = [];
    sources: SourceStub[] = [];
    gains: (AudioNodeStub & { gain: AudioParamStub })[] = [];
    createBuffer(_channels: number, frames: number) {
        const samples = new Float32Array(frames); this.buffers.push(samples);
        return { getChannelData: () => samples };
    }
    createBufferSource() { const source = new SourceStub(); this.sources.push(source); return source; }
    createGain() { const gain = Object.assign(new AudioNodeStub(), { gain: new AudioParamStub() }); this.gains.push(gain); return gain; }
    get context() { return this as unknown as AudioContext; }
}

test("reeling sound: audible bounded deterministic clicks and a seamless whirr at common device sample rates", () => {
    for (const rate of [8000, 22050, 44100, 48000, 96000]) {
        const pcm = reelingSamples(rate);
        assert.equal(pcm.length, Math.round(rate * REELING_SOUND.toothSeconds) * REELING_SOUND.teeth);
        assert.deepEqual(pcm, reelingSamples(rate));
        const peak = pcm.reduce((max, n) => Math.max(max, Math.abs(n)), 0);
        const rms = Math.sqrt(pcm.reduce((sum, n) => sum + n * n, 0) / pcm.length);
        assert.ok(peak > 0.35 && peak < 1, `bounded, non-silent ${rate} Hz: ${peak}`);
        assert.ok(rms > 0.04 && rms < 0.3, `no clipped/constant square-wave buzz: ${rms}`);
        assert.ok(Math.abs(pcm[0] - pcm[pcm.length - 1]) < 0.01, "no hard click at the buffer seam");
    }
});

test("reeling sound: one source per hold, shared cached PCM, gentle gain envelope and bounded lifetime", () => {
    const audio = new AudioStub();
    const cancel = playReelingLoop(audio.context);
    assert.equal(audio.sources.length, 1); assert.equal(audio.buffers.length, 1);
    const source = audio.sources[0], gain = audio.gains[0];
    assert.equal(source.loop, true);
    assert.deepEqual(source.starts, [10]); assert.deepEqual(source.stops, [10 + REELING_SOUND.maxSeconds]);
    assert.equal(source.connections[0], gain); assert.equal(gain.connections[0], audio.destination);
    assert.equal(gain.gain.changes[0].value, 0);
    assert.ok(gain.gain.changes.some(c => c.kind === "ramp" && c.value === REELING_SOUND.gain));
    audio.currentTime = 10.3; cancel();
    assert.ok(source.stops.at(-1)! < 10.34);
    assert.equal(gain.gain.changes.at(-1)?.value, 0);
    assert.equal(gain.gain.changes.at(-1)?.at, 10.3 + REELING_SOUND.releaseSeconds);
    const stopCount = source.stops.length; cancel(); cancel(); assert.equal(source.stops.length, stopCount);
    const nextCancel = playReelingLoop(audio.context);
    assert.equal(audio.sources.length, 2); assert.equal(audio.buffers.length, 1, "rapid release/hold does not rebuild PCM");
    cancel(); assert.equal(audio.sources[1].stops.length, 1, "old cleanup cannot stop a new hold");
    source.onended?.();
    assert.equal(source.disconnects, 1); assert.equal(gain.disconnects, 1);
    nextCancel(); audio.sources[1].onended?.();
    assert.ok(audio.sources.every(s => s.disconnects === 1));
    assert.ok(audio.gains.every(g => g.gain.changes.every(c => c.value >= 0 && c.value <= 0.07)));
});

test("reeling sound: automatic end cleans up; suspending/closing audio stops immediately with no delayed unlock tail", () => {
    const audio = new AudioStub(), cancel = playReelingLoop(audio.context);
    audio.sources[0].onended?.(); cancel();
    assert.equal(audio.sources[0].disconnects, 1); assert.equal(audio.sources[0].stops.length, 1);
    const stop = playReelingLoop(audio.context); audio.state = "suspended"; stop(); stop();
    assert.equal(audio.sources[1].stops.at(-1), undefined);
    assert.equal(audio.sources[1].disconnects, 1); assert.equal(audio.gains[1].disconnects, 1);
    audio.state = "closed"; assert.doesNotThrow(() => playReelingLoop(audio.context)());
    assert.equal(audio.sources.length, 2);
});

test("reeling sound: missing or broken WebAudio is always optional, including partial node creation and cancellation", () => {
    assert.doesNotThrow(() => playReelingLoop(null)());
    for (const method of ["createBuffer", "createBufferSource", "createGain"] as const) {
        const audio = new AudioStub();
        audio[method] = () => { throw new Error("Audio unavailable"); };
        assert.doesNotThrow(() => { const cancel = playReelingLoop(audio.context); cancel(); cancel(); });
        assert.ok(audio.sources.every(source => source.disconnects === 1));
    }
    const audio = new AudioStub(), cancel = playReelingLoop(audio.context);
    audio.gains[0].gain.cancelScheduledValues = () => { throw new Error("Audio device lost"); };
    assert.doesNotThrow(cancel); assert.equal(audio.sources[0].disconnects, 1);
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
        if (path === "phaser") return { Physics: { Arcade: { Sprite } }, Scenes: { Events: { UPDATE: "update", SHUTDOWN: "shutdown" } },
            Animations: { Events: { ANIMATION_UPDATE: "animationupdate", ANIMATION_COMPLETE: "animationcomplete" } } };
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

test("reeling presentation: larger original fish/rod, taut vs slack line, crank state, localized labels and honest pause", () => {
    const icon = readFileSync(`public${REEL_ROD_ICON}`); assert.equal(icon.readUInt32BE(16), 32); assert.equal(icon.readUInt32BE(20), 16);
    const model = new ReelingChallenge("visible"); model.input({ type: "hold", held: true });
    const state = model.snapshot(), original = JSON.stringify(state);
    const render = (suspended = false, holding = state.holding) => renderToStaticMarkup(createElement(FishingReelPanel, {
        state: { ...state, holding }, controller: null, suspended, onPause: () => {},
    }));
    const held = render();
    assert.ok(held.includes('data-reeling="true"')); assert.ok(held.includes('data-active="true"'));
    for (const part of ["fishing-reel-line", "fishing-reel-rod", "fishing-reel-wake", "fishing-reel-spool"]) assert.ok(held.includes(part));
    assert.ok(held.includes('d="M 28 18 Q 139 14 250 58"'));
    assert.ok(render(false, false).includes('d="M 28 18 Q 139 86 250 58"'));
    assert.ok(held.includes(translate("id", "Reeling"))); assert.ok(render(false, false).includes(translate("id", "Line released")));
    assert.ok(render(true).includes('data-reeling="false"')); assert.ok(render(true).includes('data-active="false"'));
    assert.equal(JSON.stringify(state), original, "all visual effects are cosmetic, never edits to the catch simulation");
    for (const label of ["Reeling", "Line released"]) assert.ok(hasTranslation(label));
    const css = readFileSync("src/app/globals.css", "utf8");
    assert.ok(css.includes("background-size: 192px 48px")); assert.ok(css.includes("background-size: 128px 32px"));
    assert.ok(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.fishing-reel-spool[\s\S]*?animation: none !important/.test(css));
});
