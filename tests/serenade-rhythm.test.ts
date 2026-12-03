import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type Phaser from "phaser";
import { SerenadeRhythm, SERENADE_RHYTHM_RULES as rules, SERENADE_RHYTHM_KEYS, rhythmNotePosition } from "../src/game/activities/forest-serenade/serenade-rhythm";
import { SerenadeResonanceEffects } from "../src/game/activities/forest-serenade/serenade-resonance-effects";
import { SerenadeNotes } from "../src/game/activities/forest-serenade/serenade-notes";
import { SerenadeSession } from "../src/game/activities/forest-serenade/serenade-session";
import { playSerenadeTone, playSerenadeFinale, SERENADE_FINALE_DURATION_MS } from "../src/game/common/audio/serenade-music";
import SerenadeRhythmPanel from "../src/components/student/serenade-rhythm-panel";
import { hasTranslation, translate } from "../src/i18n/translate";
import { getActivity } from "../src/quiz/activities";
import { forestQuiz, correct, wrong, ForestGraphics, ForestVisual, serenadeHarness } from "./helpers/serenade-harness";

function toTime(model: SerenadeRhythm, ms: number, frame = 20): void {
    while (model.snapshot().elapsedMs < ms - 1e-6) model.update(Math.min(frame, ms - model.snapshot().elapsedMs));
}

test("forest rhythm: explicit untimed start, ten deterministic single notes over four lanes and defensive snapshots", () => {
    const a = new SerenadeRhythm("one", 2, "quiz:2"), b = new SerenadeRhythm("two", 2, "quiz:2");
    assert.deepEqual(SERENADE_RHYTHM_KEYS, ["D", "F", "J", "K"]);
    assert.deepEqual(a.snapshot().notes, b.snapshot().notes);
    assert.equal(a.snapshot().notes.length, 10); assert.equal(new Set(a.snapshot().notes.map(note => note.lane)).size, 4);
    assert.ok(new Set(Array.from({ length: 20 }, (_, i) => new SerenadeRhythm(String(i), i, `quiz:${i}`).snapshot().notes.map(note => note.lane).join())).size >= 3);
    assert.deepEqual(a.snapshot().notes.map(note => note.atMs), rules.noteAt);
    const snapshot = a.snapshot(); snapshot.notes[0].lane = 99; (snapshot.responses as string[])[0] = "perfect";
    assert.notEqual(a.snapshot().notes[0].lane, 99); assert.equal(a.snapshot().responses[0], "waiting");
    for (let i = 0; i < 100; i++) a.update(100);
    for (const lane of [-1, 4, NaN, 0.5]) a.input({ type: "tap", lane });
    assert.equal(a.snapshot().stage, "ready"); assert.equal(a.snapshot().elapsedMs, 0);
    a.input({ type: "start" }); assert.equal(a.snapshot().stage, "count-in");
    toTime(a, rules.countInMs - 20); a.input({ type: "tap", lane: 0 });
    assert.equal(a.snapshot().offbeats, 0, "playing along with the lead-in is harmless");
    toTime(a, rules.countInMs); assert.equal(a.snapshot().stage, "playing");
    assert.deepEqual(a.drainEvents(), [{ type: "start" }]);
    const tapped = new SerenadeRhythm("pad-start", 0); tapped.input({ type: "tap", lane: 3 });
    assert.equal(tapped.snapshot().stage, "count-in"); assert.equal(tapped.snapshot().hits, 0);
});

for (const fps of [10, 30, 60, 120]) test(`forest rhythm: all ten falling notes align with their lane's hit line at ${fps}fps`, () => {
    const model = new SerenadeRhythm("all", 0); model.input({ type: "start" });
    for (const [i, note] of model.snapshot().notes.entries()) {
        toTime(model, note.atMs, 1000 / fps);
        const pose = rhythmNotePosition(model.snapshot(), i); assert.equal(pose.visible, true); assert.equal(pose.open, true); assert.ok(Math.abs(pose.progress - 1) < 1e-9);
        model.input({ type: "tap", lane: note.lane }); assert.equal(model.snapshot().hits, i + 1); assert.equal(model.snapshot().combo, i + 1);
        assert.equal(rhythmNotePosition(model.snapshot(), i).visible, false);
    }
    toTime(model, rules.durationMs, 1000 / fps);
    assert.equal(model.snapshot().elapsedMs, 7000); assert.equal(model.snapshot().stage, "complete");
    assert.equal(model.snapshot().perfects, 10); assert.equal(model.snapshot().bestCombo, 10); assert.ok(model.snapshot().responses.every(response => response === "perfect"));
    const events = model.drainEvents();
    for (const type of ["cue", "hit"]) assert.equal(events.filter(event => event.type === type).length, 10);
    assert.equal(events.filter(event => event.type === "finish").length, 1);
    model.input({ type: "skip" }); model.input({ type: "tap", lane: 0 }); model.update(100);
    assert.deepEqual(model.drainEvents(), []);
});

test("forest rhythm: exact Perfect/Good boundaries, optional gentle timing and per-lane debounce", () => {
    for (const gentle of [false, true]) for (const side of [-1, 1]) for (const perfect of [false, true]) {
        const model = new SerenadeRhythm("edge", 0); model.input({ type: "gentle", enabled: gentle }); model.input({ type: "start" });
        const window = perfect ? rules.perfectWindowMs : gentle ? rules.gentleWindowMs : rules.hitWindowMs, note = model.snapshot().notes[0];
        toTime(model, note.atMs + window * side); model.input({ type: "tap", lane: note.lane });
        assert.equal(model.snapshot().hits, 1, `${gentle ? "gentle" : "normal"} boundary ${side}`);
        assert.equal(model.snapshot().responses[0], perfect ? "perfect" : "good");
        model.input({ type: "tap", lane: note.lane }); assert.equal(model.snapshot().hits, 1); assert.equal(model.snapshot().offbeats, 0);
        const feedback = model.snapshot().feedback!; feedback.lane = 99; assert.notEqual(model.snapshot().feedback!.lane, 99);
    }
    const model = new SerenadeRhythm("outside", 0); model.input({ type: "start" });
    const note = model.snapshot().notes[0]; toTime(model, note.atMs - rules.hitWindowMs - 1);
    model.input({ type: "tap", lane: note.lane }); assert.equal(model.snapshot().hits, 0); assert.equal(model.snapshot().offbeats, 1);
    toTime(model, note.atMs); model.input({ type: "tap", lane: note.lane }); assert.equal(model.snapshot().hits, 1);
});

test("forest rhythm: wrong lanes never hit; misses and offbeats reset combo but recovery never requires a retry", () => {
    const model = new SerenadeRhythm("recover", 0); model.input({ type: "start" });
    const notes = model.snapshot().notes;
    toTime(model, notes[0].atMs); model.input({ type: "tap", lane: (notes[0].lane + 1) % 4 });
    assert.equal(model.snapshot().hits, 0); assert.equal(model.snapshot().offbeats, 1); assert.equal(model.snapshot().responses[0], "waiting");
    model.input({ type: "tap", lane: notes[0].lane }); assert.equal(model.snapshot().combo, 1);
    toTime(model, notes[1].atMs + rules.hitWindowMs + 1);
    assert.equal(model.snapshot().responses[1], "missed"); assert.equal(model.snapshot().combo, 0);
    for (const note of notes.slice(2)) { toTime(model, note.atMs); model.input({ type: "tap", lane: note.lane }); }
    toTime(model, rules.durationMs);
    assert.equal(model.snapshot().hits, 9); assert.equal(model.snapshot().bestCombo, 8); assert.equal(model.snapshot().stage, "complete");
    assert.equal(model.drainEvents().filter(event => event.type === "miss").length, 1);
});

test("forest rhythm: pause freezes clock, inputs and event queues; invalid/huge deltas never skip the phrase", () => {
    const model = new SerenadeRhythm("pause", 0); model.input({ type: "start" }); toTime(model, rules.noteAt[0]); model.drainEvents();
    model.input({ type: "pause", paused: true }); const paused = model.snapshot();
    for (let i = 0; i < 500; i++) { model.update(100); model.input({ type: "tap", lane: paused.notes[0].lane }); }
    model.input({ type: "start" }); model.input({ type: "gentle", enabled: true });
    model.input({ type: "skip" }); assert.deepEqual(model.snapshot(), paused); assert.deepEqual(model.drainEvents(), []);
    model.input({ type: "pause", paused: false });
    for (const delta of [NaN, Infinity, -1, 0]) model.update(delta);
    assert.equal(model.snapshot().elapsedMs, rules.noteAt[0]);
    model.input({ type: "tap", lane: paused.notes[0].lane }); assert.equal(model.snapshot().hits, 1);
    model.update(60000); assert.equal(model.snapshot().elapsedMs, rules.noteAt[0] + 100, "no background catch-up burst");
});

for (const skip of [false, true]) test(`forest activity: ${skip ? "skipping" : "missing every beat"} preserves the correct answer and original frog`, () => {
    const h = serenadeHarness(), original = h.frog(); h.begin();
    h.advance(60000); assert.equal(h.phase(), "answering"); assert.equal(h.player.flute, true, "reading has no timer and keeps the flute loop");
    h.submit(); const academic = JSON.stringify(h.activity.snapshot());
    assert.equal(h.latestRhythm(), null); assert.equal(original.getData("state"), "waiting");
    h.advance(10000); assert.equal(h.phase(), "closing-question"); assert.equal(h.latestRhythm(), null, "wait for actual DOM-unmount receipt");
    h.close(); assert.equal(h.latestRhythm()?.stage, "ready"); assert.equal(h.frog(), original);
    h.advance(10000); assert.equal(h.latestRhythm()?.elapsedMs, 0);
    h.send({ type: skip ? "skip" : "start" }); h.advance(15000);
    assert.equal(h.latestRhythm(), null); assert.equal(h.frog(), original); assert.equal(original.getData("state"), "puffing");
    assert.equal(JSON.stringify(h.activity.snapshot()), academic, "rhythm cannot write quiz state or practice misses");
    const completed = h.events.filter(event => event.type === "complete"); assert.equal(completed.length, 1);
    assert.ok(completed[0]?.type === "complete"); assert.equal(completed[0].summary.correct, 1);
    assert.equal(h.objects.filter(object => object.name === "capture-plus-one").length, 1);
});

test("forest activity: correct-lane hits move the exact frog along its reserved safe route, not replacement art", () => {
    const h = serenadeHarness({ quiz: forestQuiz(2) }); h.begin(); h.submit(); h.close();
    const original = h.frog(), home = { x: original.x, y: original.y };
    h.send({ type: "start" }); h.advance(rules.noteAt[0]); h.send({ type: "tap", lane: h.latestRhythm()!.notes[0].lane }); h.advance(400);
    assert.equal(h.latestRhythm()?.hits, 1); assert.notDeepEqual({ x: original.x, y: original.y }, home);
    assert.equal(original.getData("state"), "approaching"); assert.ok(Number(original.getData("rhythmProgress")) > 0);
    assert.ok(Array.isArray(original.getData("route"))); assert.equal(h.frog(1).getData("state"), "waiting");
    assert.ok(h.audio.some(voice => voice.kind === "call")); assert.ok(h.audio.some(voice => voice.kind === "echo"));
    assert.ok(h.objects.some(object => object.name === "serenade-resonance" && Number(object.getData("pulses")) > 0));
    h.advance(12000); assert.equal(h.phase(), "idle"); assert.equal(h.frog(), original);
});

test("forest activity: each new friend enriches the chorus without replacing frogs or shortening beat timing", () => {
    const h = serenadeHarness({ quiz: forestQuiz(3) }), first = h.frog();
    h.begin(); h.submit(); h.close(); h.send({ type: "skip" }); h.advance(5000);
    assert.equal(first.getData("state"), "puffing");
    h.begin(); h.submit(); h.close(); h.send({ type: "start" }); h.advance(rules.noteAt[0]); h.send({ type: "tap", lane: h.latestRhythm()!.notes[0].lane });
    assert.equal(first.getData("chorusBeat"), 0); assert.equal(h.frog(), first);
    assert.equal(h.audio.findLast(voice => voice.kind === "echo")?.ensemble, 1);
    assert.equal(h.latestRhythm()?.hits, 1); assert.equal(h.latestRhythm()?.elapsedMs, rules.noteAt[0]);
    h.send({ type: "skip" }); h.advance(5000); h.begin(); h.submit(); h.close();
    h.send({ type: "skip" }); h.advance(2500); assert.equal(h.phase(), "finale");
    assert.equal(h.objects.filter(object => object.name.startsWith("serenade-frog-")).length, 3);
    h.advance(1500); assert.ok(h.frog(2).getData("chorusBeat") !== undefined);
    h.advance(5000); assert.equal(h.events.filter(event => event.type === "complete").length, 1);
});

test("forest activity: even an unusually long safe route finishes before the puff and finale, not on a fixed deadline", () => {
    const h = serenadeHarness({ routeDuration: 12000 }); h.begin(); h.submit(); h.close(); h.send({ type: "skip" });
    h.advance(7000); assert.equal(h.frog().getData("state"), "approaching");
    assert.equal(h.events.some(event => event.type === "complete"), false); assert.notEqual(h.phase(), "finale");
    h.advance(8000); assert.equal(h.frog().getData("state"), "puffing"); assert.equal(h.phase(), "finale");
    h.advance(5000); assert.equal(h.phase(), "complete");
});

test("forest activity: menu/blur suspension freezes rhythm, routes, voices, note animations and pending timers", () => {
    const h = serenadeHarness(); h.begin(); h.submit(); h.close(); h.send({ type: "start" }); h.advance(rules.noteAt[0]); h.send({ type: "tap", lane: h.latestRhythm()!.notes[0].lane }); h.advance(120);
    h.activity.setSuspended(true); const rhythm = h.latestRhythm(), position = { x: h.frog().x, y: h.frog().y };
    h.send({ type: "skip" }); h.advance(20000);
    assert.deepEqual(h.latestRhythm(), rhythm); assert.deepEqual({ x: h.frog().x, y: h.frog().y }, position);
    assert.ok(h.objects.filter(object => object.active && (object.name.startsWith("serenade-notes-") || object.name.startsWith("serenade-frog-"))).every(object => object.paused));
    assert.ok(h.audio.every(voice => voice.stopped)); assert.equal(h.events.some(event => event.type === "complete"), false);
    h.activity.setSuspended(false); h.advance(400); assert.notDeepEqual({ x: h.frog().x, y: h.frog().y }, position);
    h.send({ type: "skip" }); h.advance(5000); assert.equal(h.phase(), "finale");
    h.activity.setSuspended(true); const lastFinale = h.audio.findLast(voice => voice.kind === "finale"); assert.ok(lastFinale?.stopped);
    h.advance(20000); assert.equal(h.phase(), "finale");
    h.activity.setSuspended(false); assert.ok(h.audio.findLast(voice => voice.kind === "finale")!.offset! > 0);
    h.advance(5000); assert.equal(h.events.filter(event => event.type === "complete").length, 1);
});

test("forest activity: suspension also protects reveal/closing timers and the landing popup", () => {
    const h = serenadeHarness(); h.begin(); h.activity.answer(correct); h.advance(200); h.activity.setSuspended(true); h.advance(20000);
    assert.equal(h.phase(), "answering"); assert.equal(h.latestRhythm(), null);
    h.activity.setSuspended(false); h.advance(3000); h.close(); h.send({ type: "skip" });
    for (let i = 0; i < 100 && !h.objects.some(object => object.name === "capture-plus-one"); i++) h.advance(20);
    const popup = h.objects.find(object => object.name === "capture-plus-one"); assert.ok(popup?.active);
    h.activity.setSuspended(true); h.advance(10000); assert.equal(popup.active, true);
    h.activity.setSuspended(false); h.advance(2000); assert.equal(popup.active, false);
});

test("forest activity: wrong assessment completes at zero; practice retries the same frog and tracks every miss", () => {
    const zero = serenadeHarness(); zero.begin(); zero.submit(wrong); zero.close(); zero.advance(7000);
    assert.equal(zero.latestRhythm(), null); assert.equal(zero.frog().getData("state"), "waiting");
    const completed = zero.events.find(event => event.type === "complete"); assert.ok(completed?.type === "complete"); assert.equal(completed.summary.correct, 0);
    const h = serenadeHarness({ quiz: forestQuiz(1, "practice") }), original = h.frog();
    for (let i = 0; i < 2; i++) { h.begin(); h.submit(wrong); h.close(); h.advance(1600); assert.equal(h.phase(), "idle"); assert.equal(h.frog(), original); }
    h.begin(); h.submit(); h.close(); h.send({ type: "skip" }); h.advance(10000);
    assert.equal(h.activity.snapshot().misses, 2); assert.equal(h.activity.snapshot().quiz.answers.length, 1); assert.equal(h.frog(), original);
});

test("forest activity: replay under an open pause overlay keeps recreated frogs and timers suspended", () => {
    const h = serenadeHarness(); h.begin(); h.submit(); h.close(); h.send({ type: "start" }); h.advance(500);
    h.activity.setSuspended(true); h.activity.restart();
    assert.equal(h.frog().paused, true); assert.equal(h.altar.paused, true); assert.equal(h.latestRhythm(), null);
    h.activity.handlePrimaryAction(); h.advance(3000); assert.equal(h.phase(), "idle");
    h.activity.setSuspended(false); assert.equal(h.frog().paused, false); h.begin(); assert.equal(h.phase(), "answering");
});

test("forest activity: stale IDs/receipts cannot restart a rhythm after replay or travel/destroy", () => {
    const h = serenadeHarness(); h.begin(); h.submit(); const receipt = h.close(), stale = h.latestRhythm()!;
    h.send({ type: "start" }); h.advance(700); h.activity.restart();
    assert.equal(h.latestRhythm(), null); assert.equal(h.activity.snapshot().quiz.answers.length, 0); assert.equal(h.frog().getData("state"), "waiting");
    h.activity.questionClosed(receipt); h.activity.serenadeRhythmInput(stale.id, { type: "skip" }); h.advance(12000); assert.equal(h.phase(), "idle");
    h.begin(); h.submit(); h.close(); assert.notEqual(h.latestRhythm()?.id, stale.id);
    h.activity.serenadeRhythmInput(stale.id, { type: "skip" }); assert.equal(h.latestRhythm()?.stage, "ready");
    h.send({ type: "start" }); h.advance(1000); h.activity.destroy(); h.activity.destroy(); h.advance(15000);
    assert.equal(h.latestRhythm(), null); assert.ok(h.audio.every(voice => voice.stopped));
    assert.ok(h.objects.filter(object => object.name.startsWith("serenade-") || object.name === "capture-plus-one").every(object => !object.active));
    assert.equal(h.events.some(event => event.type === "complete"), false);
});

test("forest activity: saving during an optional rhythm restores earned frogs without replaying or regrading the answer", () => {
    const h = serenadeHarness({ quiz: forestQuiz(2) }); h.begin(); h.submit(); h.close(); h.send({ type: "start" }); h.advance(1000);
    const progress = JSON.parse(JSON.stringify(h.activity.snapshot())), restored = serenadeHarness({ quiz: forestQuiz(2), progress });
    assert.equal(restored.phase(), "idle"); assert.equal(restored.latestRhythm(), null); assert.equal(restored.frog().getData("state"), "puffing");
    assert.equal(restored.frog(1).getData("state"), "waiting"); assert.deepEqual(restored.activity.snapshot(), progress);
    const session = new SerenadeSession(forestQuiz()); session.answer(correct);
    const last = serenadeHarness({ progress: session.snapshot() }); assert.equal(last.phase(), "finale"); last.advance(5000);
    assert.equal(last.events.filter(event => event.type === "complete").length, 1);
});

test("forest visuals: bounded local pulses, no motion while paused, and static geometry for reduced motion", () => {
    for (const reduced of [false, true]) {
        const graphics = new ForestGraphics(), sprites: ForestVisual[] = [];
        const scene = { add: { graphics: () => graphics, sprite: (x: number, y: number) => { const value = new ForestVisual(x, y); sprites.push(value); return value; } },
            cameras: { main: { worldView: { contains: (x: number) => x >= 0 && x <= 640 } } } } as unknown as Phaser.Scene;
        const fx = new SerenadeResonanceEffects(scene, reduced), source = new ForestVisual(488, 136), notes = new SerenadeNotes(scene, reduced);
        for (let i = 0; i < 40; i++) fx.pulse(source, "echo", i);
        assert.equal(graphics.getData("pulses"), 8); const radius = graphics.rings[0].width; fx.update(100);
        if (reduced) assert.equal(graphics.rings[0].width, radius); else assert.ok(graphics.rings[0].width > radius);
        fx.setPaused(true); const frozen = JSON.stringify(graphics.rings); fx.update(100); assert.equal(JSON.stringify(graphics.rings), frozen);
        notes.follow("player", source as unknown as Phaser.GameObjects.Sprite, "player"); notes.setPaused(true); notes.update(); assert.ok(sprites.every(sprite => sprite.paused));
        if (reduced) assert.ok(sprites.every(sprite => sprite.plays.length === 0));
        fx.setPaused(false); for (let i = 0; i < 8; i++) fx.update(100); assert.equal(graphics.getData("pulses"), 0);
        fx.destroy(); notes.clear(); assert.equal(graphics.active, false); assert.ok(sprites.every(sprite => !sprite.active));
    }
});

test("forest panel: localized status, numbered non-color cues, optional timing and skip with an inert suspended state", () => {
    const state = new SerenadeRhythm("panel", 0).snapshot();
    const html = renderToStaticMarkup(createElement(SerenadeRhythmPanel, { state, controller: null, suspended: false, onPause: () => {} }));
    for (const message of ["FOREST RESONANCE", "D F J K — or tap the four pads", "Gentle timing", "Skip rhythm", "Rhythm is optional. Your frog always joins."]) {
        assert.ok(hasTranslation(message), message); assert.ok(html.includes(translate("id", message)), message);
    }
    assert.equal((html.match(/data-rhythm-lane=/g) ?? []).length, 4); assert.equal((html.match(/data-rhythm-pad=/g) ?? []).length, 4); assert.ok(html.includes('role="status"')); assert.ok(html.includes('aria-pressed="false"'));
    for (const key of SERENADE_RHYTHM_KEYS) assert.ok(html.includes(`<kbd>${key}</kbd>`), "visible letters identify lanes without color or symbol fonts");
    assert.equal(html.includes("<input"), false); assert.ok(html.includes('data-rhythm-action="start"')); assert.ok(html.includes('data-stage="ready"'));
    const suspended = renderToStaticMarkup(createElement(SerenadeRhythmPanel, { state, controller: null, suspended: true, onPause: () => {} }));
    assert.ok(suspended.includes('inert=""')); assert.ok(suspended.includes('aria-hidden="true"'));
    const activity = getActivity("forest_serenade");
    for (const message of [activity.quickInstruction, activity.tagline, ...activity.guide.steps, ...activity.guide.controls.flat()]) {
        if (/[A-Za-z]{2}/.test(message)) assert.ok(hasTranslation(message), message);
    }
    const source = readFileSync("src/components/student/serenade-rhythm-panel.tsx", "utf8");
    for (const guard of ["event.repeat", "event.isComposing", "document.hidden", "document.hasFocus()", "visibilitychange", "removeEventListener", "event.detail === 0"]) assert.ok(source.includes(guard), guard);
});

test("forest sound: calls/replies are bounded and cancel safely; resuming finale schedules only remaining notes", () => {
    const voices: { pitch: number; stopAt: number[]; startAt: number[]; disconnected: boolean }[] = [];
    const audio = { state: "running", currentTime: 10, destination: {},
        createOscillator: () => {
            const voice = { pitch: 0, stopAt: [] as number[], startAt: [] as number[], disconnected: false }; voices.push(voice);
            return { type: "sine", onended: null, frequency: { setValueAtTime: (value: number) => { voice.pitch = value; } }, connect: (node: unknown) => node,
                start: (at: number) => voice.startAt.push(at), stop: (at: number) => voice.stopAt.push(at), disconnect: () => { voice.disconnected = true; } };
        }, createGain: () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (node: unknown) => node, disconnect() {} }) } as unknown as AudioContext;
    const cancel = playSerenadeTone(audio, 2, "echo", 2000); assert.equal(voices.length, 3); assert.ok(voices.every(voice => voice.stopAt[0] < 10.5)); cancel(); cancel();
    assert.ok(voices.every(voice => voice.disconnected && voice.stopAt.length === 2));
    voices.length = 0; playSerenadeFinale(audio, 1600)(); assert.ok(voices.length > 0 && voices.length < 20);
    assert.ok(voices.every(voice => voice.startAt[0] >= 10.025));
    voices.length = 0; playSerenadeFinale(audio, SERENADE_FINALE_DURATION_MS)(); assert.equal(voices.length, 0);
    assert.doesNotThrow(() => playSerenadeTone(null, 0, "call")()); assert.doesNotThrow(() => playSerenadeTone({ state: "closed" } as AudioContext, 0, "call")());
});
