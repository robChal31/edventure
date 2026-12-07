import { test } from "node:test";
import assert from "node:assert/strict";
import { Footsteps, FOOTSTEP_RULES, FOOTSTEPS_PREFERENCE, preferredFootsteps, rememberFootsteps } from "../src/game/common/audio/footsteps";
import { PLAYER_ANIMATION_KEYS } from "../src/game/common/assets";
import { playFootstep, FOOTSTEP_SOUND } from "../src/game/common/audio/footstep-sound";
import { playerAudioHarness } from "./helpers/player-audio-harness";

function cadence() {
    let time = 0, x = 0, active = 0, peak = 0;
    const voices: { at: number; foot: number; stopped: boolean }[] = [];
    const steps = new Footsteps(foot => {
        const voice = { at: time, foot, stopped: false }; voices.push(voice); peak = Math.max(peak, ++active);
        return () => { if (!voice.stopped) { voice.stopped = true; active--; } };
    });
    const frame = (delta = 20, distance = delta / 10, allowed = true) => { time += delta; x += distance; steps.update(delta, { x, y: 0 }, allowed); };
    const walk = (frames = 30) => { for (let i = 0; i < frames; i++) frame(); };
    return { steps, voices, frame, walk, peak: () => peak };
}

for (const fps of [10, 30, 60, 120]) test(`footsteps: quiet distance-based cadence stays bounded at ${fps}fps without changing movement`, () => {
    const h = cadence(), delta = 1000 / fps;
    for (let i = 0; i < fps * 3; i++) h.frame(delta, 100 * delta / 1000);
    assert.ok(h.voices.length >= 7 && h.voices.length <= 10, `100px/s: ${h.voices.length} steps in 3 seconds (coarse frames round strides up)`);
    assert.ok(h.voices[0].at >= FOOTSTEP_RULES.firstDelayMs);
    assert.deepEqual(h.voices.map(voice => voice.foot), h.voices.map((_, i) => i % 2));
    for (let i = 1; i < h.voices.length; i++) assert.ok(h.voices[i].at - h.voices[i - 1].at >= FOOTSTEP_RULES.minimumIntervalMs - 1e-6);
    assert.equal(h.peak(), 1, "a new step stops its predecessor, never a stack of voices");
    h.steps.destroy(); assert.ok(h.voices.every(voice => voice.stopped));
});

for (const fps of [120, 240]) test(`footsteps: ${fps}Hz rendering with 60Hz physics does not reset each stationary in-between frame`, () => {
    const h = cadence(), framesPerStep = fps / 60;
    for (let i = 0; i < fps * 3; i++) h.frame(1000 / fps, i % framesPerStep === 0 ? 100 / 60 : 0);
    assert.ok(h.voices.length >= 8 && h.voices.length <= 10, `${h.voices.length} real-displacement steps`);
    assert.equal(h.peak(), 1);
});

test("footsteps: faster/diagonal displacement is a little brisker, never a rapid-fire loop", () => {
    for (const speed of [Math.SQRT2 * 100, 200, 300]) {
        const h = cadence();
        for (let i = 0; i < 300; i++) h.frame(10, speed / 100);
        assert.ok(h.voices.length >= 9 && h.voices.length <= 10, `${speed}px/s: ${h.voices.length} steps`);
        for (let i = 1; i < h.voices.length; i++) assert.ok(h.voices[i].at - h.voices[i - 1].at >= 300);
    }
});

test("footsteps: idle, a held key at a wall, tiny jitter and brief taps do not keep sounding", () => {
    const h = cadence();
    for (let i = 0; i < 200; i++) h.frame(20, 0);
    assert.equal(h.voices.length, 0); h.walk(10); assert.equal(h.voices.length, 1);
    for (let i = 0; i < 4; i++) h.frame(20, 0);
    assert.equal(h.voices[0].stopped, true, "a wall stops the old voice within 80ms, with no new step");
    for (let i = 0; i < 200; i++) h.frame(20, i % 2 ? 0.01 : -0.01);
    assert.equal(h.voices.length, 1);
    for (let i = 0; i < 20; i++) { h.frame(20, 2); h.frame(20, 0, false); }
    assert.equal(h.voices.length, 1, "short taps cannot accumulate into delayed steps");
    h.walk(9); assert.equal(h.voices.length, 2);
});

test("footsteps: pause/overlays/mute immediately cancel, then require fresh real movement", () => {
    const h = cadence(); h.walk(); const before = h.voices.length;
    h.frame(20, 2, false); assert.ok(h.voices.every(voice => voice.stopped));
    for (let i = 0; i < 100; i++) h.frame(20, 10, false);
    assert.equal(h.voices.length, before); h.frame(); assert.equal(h.voices.length, before);
    h.walk(7); assert.equal(h.voices.length, before);
    h.walk(2); assert.equal(h.voices.length, before + 1);
    h.steps.setEnabled(false); assert.ok(h.voices.every(voice => voice.stopped)); h.walk(100);
    assert.equal(h.voices.length, before + 1); h.steps.setEnabled(true); h.walk(10);
    assert.equal(h.voices.length, before + 2);
});

test("footsteps: teleports, invalid values and long/background frames never create catch-up bursts", () => {
    const h = cadence(); h.walk();
    for (const delta of [0, -1, NaN, Infinity, 60000]) {
        const before = h.voices.length; h.frame(delta, 5000); h.walk(7);
        assert.equal(h.voices.length, before); assert.ok(h.voices.every(voice => voice.stopped));
    }
    h.steps.update(20, { x: NaN, y: 0 }); h.steps.update(20, { x: 0, y: Infinity });
    const before = h.voices.length; h.walk(10); assert.equal(h.voices.length, before + 1);
    h.frame(20, 9999); assert.ok(h.voices.every(voice => voice.stopped)); h.walk(7); assert.equal(h.voices.length, before + 1);
    h.walk(3); assert.equal(h.voices.length, before + 2);
});

test("footsteps: playback failure and idempotent shutdown stay optional, never resurrect a voice", () => {
    const steps = new Footsteps(() => { throw new Error("Audio unavailable"); });
    assert.doesNotThrow(() => { for (let x = 0; x < 100; x += 2) steps.update(20, { x, y: 0 }); steps.destroy(); steps.destroy(); });
    const h = cadence(); h.walk(); const before = h.voices.length; h.steps.destroy(); h.steps.destroy();
    h.steps.setEnabled(true); h.walk(200); assert.equal(h.voices.length, before); assert.ok(h.voices.every(voice => voice.stopped));
});

test("footstep preference: independent, persistent and safe without browser storage", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    try {
        Reflect.deleteProperty(globalThis, "localStorage"); assert.equal(preferredFootsteps(), true); assert.doesNotThrow(() => rememberFootsteps(false));
        const store = new Map<string, string>();
        Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
            getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value),
        } });
        assert.equal(preferredFootsteps(), true); rememberFootsteps(false); assert.equal(preferredFootsteps(), false);
        assert.deepEqual([...store], [[FOOTSTEPS_PREFERENCE, "off"]]); rememberFootsteps(true); assert.equal(preferredFootsteps(), true);
        Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("Storage denied"); } });
        assert.equal(preferredFootsteps(), true); assert.doesNotThrow(() => rememberFootsteps(false));
    } finally {
        if (original) Object.defineProperty(globalThis, "localStorage", original); else Reflect.deleteProperty(globalThis, "localStorage");
    }
});

class Node {
    disconnects = 0;
    connect(node: unknown) { return node as Node; }
    disconnect() { this.disconnects++; }
}
class Source extends Node {
    buffer: { data: Float32Array } | null = null; loop = false; onended: (() => void) | null = null;
    starts: number[] = []; stops = 0;
    start(at: number) { this.starts.push(at); }
    stop() { this.stops++; }
}
class Audio {
    state = "running"; currentTime = 10; sampleRate = 10000; destination = new Node();
    sources: Source[] = []; gains: (Node & { values: number[]; gain: Record<string, (value: number) => void> })[] = [];
    buffers: { data: Float32Array }[] = [];
    createBuffer(_channels: number, length: number) {
        const buffer = { data: new Float32Array(length), getChannelData() { return this.data; } }; this.buffers.push(buffer); return buffer;
    }
    createBufferSource() { const source = new Source(); this.sources.push(source); return source; }
    createGain() {
        const values: number[] = [], gain = Object.assign(new Node(), { values, gain: Object.fromEntries(
            ["setValueAtTime", "linearRampToValueAtTime", "exponentialRampToValueAtTime"].map(key => [key, (n: number) => values.push(n)])) });
        this.gains.push(gain); return gain;
    }
    get context() { return this as unknown as AudioContext; }
}

test("footstep sound: cached alternating soft 90ms samples, restrained gains, no loop or delayed scheduling", () => {
    const audio = new Audio(), stops = [0, 1, 0, 1].map(foot => playFootstep(audio.context, foot));
    assert.equal(audio.buffers.length, 2); assert.notDeepEqual(audio.buffers[0], audio.buffers[1]);
    assert.equal(FOOTSTEP_SOUND.duration, 0.09); assert.ok(FOOTSTEP_SOUND.gain <= 0.025);
    for (const source of audio.sources) {
        assert.equal(source.loop, false); assert.deepEqual(source.starts, [10]); assert.equal(source.buffer!.data.length, 900);
        assert.ok(source.buffer!.data.every(n => Number.isFinite(n) && Math.abs(n) < 0.8));
    }
    assert.ok(audio.gains.every(node => node.values.every(n => n > 0 && n <= FOOTSTEP_SOUND.gain)));
    stops.forEach(stop => { stop(); stop(); });
    assert.ok(audio.sources.every(source => source.stops === 1 && source.disconnects === 1 && source.onended === null));
    assert.ok(audio.gains.every(node => node.disconnects === 1));
});

test("footstep sound: natural completion disconnects once, old cleanup cannot stop a newer step", () => {
    const audio = new Audio(), old = playFootstep(audio.context);
    const end = audio.sources[0].onended!; end(); end(); old(); old();
    assert.equal(audio.sources[0].stops, 0); assert.equal(audio.sources[0].disconnects, 1);
    const fresh = playFootstep(audio.context, 1); old(); assert.equal(audio.sources[1].stops, 0); fresh();
    assert.ok(audio.gains.every(node => node.disconnects === 1));
});

test("footstep sound: suspended/closed/no audio drops steps entirely, not a backlog for the next unlock", () => {
    const audio = new Audio();
    for (const state of ["suspended", "closed", "interrupted"]) { audio.state = state; playFootstep(audio.context)(); }
    playFootstep(null)(); assert.equal(audio.sources.length, 0); assert.equal(audio.buffers.length, 0);
    audio.state = "running"; playFootstep(audio.context)(); assert.equal(audio.sources.length, 1);
});

test("footstep sound: partial node creation, failed start and lost devices still clean up safely", () => {
    for (const method of ["createBufferSource", "createGain", "createBuffer"] as const) {
        const audio = new Audio(); audio[method] = () => { throw new Error("Audio device unavailable"); };
        assert.doesNotThrow(() => playFootstep(audio.context)());
        assert.ok(audio.sources.every(node => node.disconnects === 1)); assert.ok(audio.gains.every(node => node.disconnects === 1));
    }
    const audio = new Audio(), create = audio.createBufferSource.bind(audio);
    audio.createBufferSource = () => { const source = create(); source.start = () => { throw new Error("Cannot start"); }; return source; };
    assert.doesNotThrow(() => playFootstep(audio.context)()); assert.equal(audio.sources[0].disconnects, 1);
    const lost = new Audio(), stop = playFootstep(lost.context);
    lost.sources[0].stop = () => { throw new Error("Device lost"); }; lost.sources[0].disconnect = () => { throw new Error("Disconnected"); };
    assert.doesNotThrow(() => { stop(); stop(); }); assert.equal(lost.gains[0].disconnects, 1);
});

test("native player footsteps: actual displacement, not held keys; original cardinal/diagonal speeds are untouched", () => {
    const h = playerAudioHarness(); h.walk(); assert.ok(h.sounds.length > 0); assert.equal(h.body.velocity.x, 100); assert.equal(h.body.velocity.y, 0);
    const before = h.sounds.length;
    for (let i = 0; i < 4; i++) h.frame(0); assert.ok(h.sounds.every(sound => sound.stopped));
    for (let i = 0; i < 100; i++) h.frame(0); assert.equal(h.sounds.length, before);
    h.controls.isDownDown = true; h.frame(2, 2); assert.deepEqual(h.body.velocity, { x: 100, y: 100 });
    h.controls.isDownDown = h.controls.isRightDown = false; h.walk(50); assert.equal(h.sounds.length, before, "external/tween movement is not walking");
});

test("click-to-walk: continuous vectors preserve their heading, normalized speed, and dominant facing", () => {
    const h = playerAudioHarness();
    h.controls.pointerVector = { x: 0.25, y: -1 };
    h.controls.isUpDown = true; h.controls.isRightDown = true;
    h.frame(0, 0, 16);
    const magnitude = Math.hypot(0.25, 1);
    assert.ok(Math.abs(h.body.velocity.x - (0.25 * 100 / magnitude)) < 1e-9);
    assert.ok(Math.abs(h.body.velocity.y - (-100 / magnitude)) < 1e-9);
    assert.equal(Math.hypot(h.body.velocity.x, h.body.velocity.y), 100);
    assert.equal(h.plays.at(-1), PLAYER_ANIMATION_KEYS.WALK_UP);

    h.controls.pointerVector = { x: 1, y: 0.1 };
    h.controls.isUpDown = false; h.controls.isDownDown = true;
    h.frame(0, 0, 16);
    assert.ok(Math.abs(h.body.velocity.x - (100 / Math.hypot(1, 0.1))) < 1e-9);
    assert.ok(Math.abs(h.body.velocity.y - (10 / Math.hypot(1, 0.1))) < 1e-9);
    assert.equal(h.plays.at(-1), PLAYER_ANIMATION_KEYS.WALK_SIDE);
    assert.equal(h.player.flipX, false);
});

for (const pause of ["setInputLocked", "setControlsPaused", "setPerformancePaused"] as const) test(`native player footsteps: ${pause} immediately stops current sound and never accumulates movement`, () => {
    const h = playerAudioHarness(); h.walk(); const before = h.sounds.length;
    h.player[pause](true); assert.ok(h.sounds.every(sound => sound.stopped)); assert.deepEqual(h.body.velocity, { x: 0, y: 0 });
    h.walk(100); assert.equal(h.sounds.length, before); h.player[pause](false); h.walk(8); assert.equal(h.sounds.length, before);
    h.walk(2); assert.equal(h.sounds.length, before + 1);
});

for (const action of ["net", "axe", "flute", "fishing"] as const) test(`native player footsteps: ${action} action stops steps before its own feedback`, () => {
    const h = playerAudioHarness(); h.walk(); const before = h.sounds.length;
    const start = () => {
        if (action === "net") h.player.setInputLocked(true);
        if (action === "axe") h.player.swingAxe(() => assert.ok(h.sounds.every(sound => sound.stopped)));
        if (action === "flute") h.player.playFlute();
        if (action === "fishing") h.player.castLine(true);
        assert.ok(h.sounds.every(sound => sound.stopped));
    };
    h.press(start); h.walk(100); assert.equal(h.sounds.length, before);
});

test("native player footsteps: blur/hidden, menu mute and invisible sprites stay silent until fresh movement", () => {
    const h = playerAudioHarness(); h.walk(); let before = h.sounds.length;
    h.window.emit("blur"); assert.ok(h.sounds.every(sound => sound.stopped)); h.walk(100); assert.equal(h.sounds.length, before);
    h.window.emit("focus"); h.walk(); assert.ok(h.sounds.length > before); before = h.sounds.length;
    h.document.hidden = true; h.document.emit("visibilitychange"); assert.ok(h.sounds.every(sound => sound.stopped)); h.walk(100); assert.equal(h.sounds.length, before);
    h.document.hidden = false; h.document.emit("visibilitychange"); h.walk(); assert.ok(h.sounds.length > before);
    h.player.setFootstepsEnabled(false); assert.ok(h.sounds.every(sound => sound.stopped)); before = h.sounds.length; h.walk(100); assert.equal(h.sounds.length, before);
    h.player.setFootstepsEnabled(true); h.player.visible = false; h.walk(100); assert.equal(h.sounds.length, before);
    h.player.visible = true; h.walk(); assert.ok(h.sounds.length > before);
    const disabled = playerAudioHarness(false); disabled.walk(100); assert.equal(disabled.sounds.length, 0);
});

for (const end of ["shutdown", "destroy"] as const) test(`native player footsteps: ${end} releases scene/browser listeners and all audio idempotently`, () => {
    const h = playerAudioHarness(); h.walk(); assert.equal(h.scene.events.listenerCount("update"), 1);
    for (const event of ["pause", "sleep"]) { h.scene.events.emit(event); assert.ok(h.sounds.every(sound => sound.stopped)); h.walk(); }
    const before = h.sounds.length;
    if (end === "shutdown") h.scene.events.emit("shutdown"); else h.player.emit("destroy");
    assert.ok(h.sounds.every(sound => sound.stopped));
    for (const event of ["update", "pause", "sleep", "shutdown"]) assert.equal(h.scene.events.listenerCount(event), 0, event);
    for (const event of ["blur", "focus"]) assert.equal(h.window.listenerCount(event), 0);
    assert.equal(h.document.listenerCount("visibilitychange"), 0); assert.equal(h.player.listenerCount("destroy"), 0);
    h.scene.events.emit("shutdown"); h.player.emit("destroy"); h.window.emit("focus"); h.walk(100); assert.equal(h.sounds.length, before);
});
