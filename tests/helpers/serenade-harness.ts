import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type { GameEvent } from "../../src/game/game-options";
import type { PlayableQuiz, AnswerValue } from "../../src/quiz/types";
import type { ActivityProgress } from "../../src/quiz/progress";
import * as area from "../../src/game/activities/forest-serenade/serenade-area";
import * as assets from "../../src/game/activities/forest-serenade/serenade-assets";
import * as layout from "../../src/game/activities/forest-serenade/frog-layout";
import * as music from "../../src/game/common/audio/serenade-music";
import { DEPTH_CONFIG } from "../../src/game/config/depth-config";
import { WORLD_CONFIG } from "../../src/game/config/world-config";
import { describeCorrectAnswer } from "../../src/quiz/grading";
import { CORRECT_REVEAL_MS } from "../../src/quiz/reward-feedback";
import { SerenadeRhythm, type SerenadeRhythmState } from "../../src/game/activities/forest-serenade/serenade-rhythm";
import { SerenadeSession } from "../../src/game/activities/forest-serenade/serenade-session";
import { SerenadeNotes } from "../../src/game/activities/forest-serenade/serenade-notes";
import { SerenadeResonanceEffects } from "../../src/game/activities/forest-serenade/serenade-resonance-effects";
import { CapturePopups } from "../../src/game/activities/capture-popup";
import { QuestionCloseGate } from "../../src/game/activities/catching-bugs/question-close-gate";

export const forestQuiz = (count = 1, mode: PlayableQuiz["mode"] = "assessment"): PlayableQuiz => ({ id: "resonance-test", name: "Any subject",
    activityId: "forest_serenade", mode, questions: Array.from({ length: count }, (_, index) => ({ id: `q-${index}`, type: "true_false", text: `Question ${index + 1}`, correctAnswer: true })) });
export const correct: AnswerValue = { type: "true_false", value: true }, wrong: AnswerValue = { type: "true_false", value: false };

/** Small Phaser surface; the actual activity, routes, rhythms, FX, notes and popups run unchanged. */
export class ForestVisual {
    active = true; visible = true; x = 0; y = 0; alpha = 1; name = ""; depth = 0; color = "";
    displayWidth = 48; displayHeight = 64; locked = false; paused = false; flute = false;
    data: Record<string, unknown> = {}; plays: string[] = []; frames: unknown[] = [];
    anims = { pause: () => { this.paused = true; }, resume: () => { this.paused = false; } };
    constructor(x = 0, y = 0) { this.x = x; this.y = y; }
    setName(name: string) { this.name = name; return this; }
    setDepth(depth: number) { this.depth = depth; return this; }
    setScale() { return this; } setOrigin() { return this; } setTint() { return this; } setTintMode() { return this; } setFlipX() { return this; }
    setColor(color: string) { this.color = color; return this; }
    setVisible(visible: boolean) { this.visible = visible; return this; }
    setPosition(x: number, y: number) { this.x = x; this.y = y; return this; }
    setData(key: string | Record<string, unknown>, value?: unknown) { if (typeof key === "string") this.data[key] = value; else Object.assign(this.data, key); return this; }
    getData(key: string) { return this.data[key]; }
    play(config: { key: string }) { this.plays.push(config.key); return this; }
    playFlute() { this.flute = true; } stopFlute() { this.flute = false; } setInputLocked(locked: boolean) { this.locked = locked; }
    destroy() { this.active = false; }
}
export class ForestGraphics extends ForestVisual {
    rings: { x: number; y: number; width: number; height: number }[] = [];
    clear() { this.rings = []; return this; } lineStyle() { return this; }
    strokeEllipse(x: number, y: number, width: number, height: number) { this.rings.push({ x, y, width, height }); return this; }
}
export function serenadeHarness({ quiz = forestQuiz(), progress, routeDuration }: {
    quiz?: PlayableQuiz; progress?: ActivityProgress; routeDuration?: number;
} = {}) {
    let now = 0;
    type Timer = { elapsed: number; delay: number; paused: boolean; removed: boolean; callback: () => void;
        getElapsed: () => number; remove: () => void; pause: () => void; resume: () => void };
    const timers: Timer[] = [], events: GameEvent[] = [], objects: ForestVisual[] = [];
    const audio: { kind: string; tone?: number; ensemble?: number; offset?: number; stopped: boolean }[] = [];
    const delayedCall = (delay: number, callback: () => void) => {
        const timer: Timer = { elapsed: 0, delay, paused: false, removed: false, callback, getElapsed() { return this.elapsed; },
            remove() { this.removed = true; }, pause() { this.paused = true; }, resume() { this.paused = false; } };
        timers.push(timer); return timer;
    };
    const sprite = (x: number, y: number) => { const value = new ForestVisual(x, y); objects.push(value); return value; };
    const player = sprite(488, 136).setName("player"), altar = sprite(466, 135).setName("altar");
    const body = { center: { x: 488, y: 144 } };
    Object.assign(player, { body });
    const map = JSON.parse(readFileSync("public/assets/images/levels/deep_forest/deep_forest.tmj", "utf8"));
    type MapLayer = { name: string; data: number[]; objects?: unknown[] };
    const getLayer = (name: string) => {
        const layer: MapLayer | undefined = map.layers.find((item: MapLayer) => item.name === name);
        if (!layer?.data) return undefined;
        return {
            getTileAtWorldXY: (x: number, y: number) => ({ index: (layer.data[Math.floor(y / 16) * map.width + Math.floor(x / 16)] || 0) - 1 }),
            forEachTile: (fn: (tile: { index: number; x: number; y: number }) => void) => layer.data.forEach((index, i) => fn({ index: index - 1, x: i % map.width, y: Math.floor(i / map.width) })),
        };
    };
    const scene = {
        add: { sprite, text: sprite, graphics: () => { const value = new ForestGraphics(); objects.push(value); return value; } },
        time: { delayedCall }, physics: { world: { staticBodies: [] } },
        tweens: { add: (config: { delay: number; duration: number; onComplete: () => void }) => delayedCall(config.delay + config.duration, config.onComplete) },
        cameras: { main: { worldView: { contains: (x: number, y: number) => x >= 0 && x <= 640 && y >= 0 && y <= 320 } } },
    };
    const worldMap = { tileWidth: 16, widthInPixels: 640, heightInPixels: 320, collisionLayerNames: ["deep_forest_cliff", "deep_forest_hill"], getLayer,
        map: { getObjectLayer: (name: string) => map.layers.find((item: MapLayer) => item.name === name) } };
    const stop = (record: typeof audio[number]) => { audio.push(record); return () => { record.stopped = true; }; };
    const dependencies: Record<string, unknown> = {
        phaser: { GameObjects: { Sprite: ForestVisual } },
        "@/quiz/reward-feedback": { CORRECT_REVEAL_MS }, "@/quiz/grading": { describeCorrectAnswer },
        "@/game/common/audio/sfx": { sfx: { serenadeTone: (tone: number, kind: string, ensemble: number) => stop({ tone, kind, ensemble, stopped: false }),
            serenadeFinale: (offset = 0) => stop({ kind: "finale", offset, stopped: false }) } },
        "@/game/common/audio/serenade-music": music,
        "@/game/config/depth-config": { DEPTH_CONFIG }, "@/game/config/world-config": { WORLD_CONFIG },
        "../catching-bugs/question-close-gate": { QuestionCloseGate }, "../capture-popup": { CapturePopups },
        "./serenade-session": { SerenadeSession }, "./serenade-area": area, "./serenade-assets": assets,
        "./frog-layout": { ...layout, ...(routeDuration === undefined ? {} : { frogTravelDuration: () => routeDuration }) },
        "./serenade-notes": { SerenadeNotes }, "./serenade-rhythm": { SerenadeRhythm }, "./serenade-resonance-effects": { SerenadeResonanceEffects },
    };
    const sandboxModule = { exports: {} };
    const compiled = ts.transpileModule(readFileSync("src/game/activities/forest-serenade/serenade-activity.ts", "utf8"), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    }).outputText;
    // Visual modules use their safe no-window defaults. Reduced motion is exercised directly.
    runInNewContext(compiled, { module: sandboxModule, exports: sandboxModule.exports, require: (name: string) => {
        assert.ok(Object.hasOwn(dependencies, name), `Unexpected forest dependency: ${name}`); return dependencies[name];
    } });
    const { SerenadeActivity } = sandboxModule.exports as typeof import("../../src/game/activities/forest-serenade/serenade-activity");
    const activity = new SerenadeActivity({ quiz, progress, scene: scene as never, player: player as never, worldMap: worldMap as never, mapObjects: [altar as never], emit: event => events.push(event) });
    const advance = (ms: number, frame = 20) => {
        const end = now + ms;
        for (let safety = 0; now < end - 1e-6; safety++) {
            assert.ok(safety < 20000, "bounded activity advancement");
            const delta = Math.min(frame, end - now); now += delta;
            timers.slice().forEach(timer => {
                if (timer.removed || timer.paused) return;
                timer.elapsed = Math.min(timer.delay, timer.elapsed + delta);
                if (timer.elapsed >= timer.delay - 1e-6) { timer.removed = true; timer.callback(); }
            });
            activity.update(now, delta);
        }
    };
    const latestRhythm = (): SerenadeRhythmState | null => {
        const event = events.findLast(event => event.type === "serenade:rhythm");
        return event?.type === "serenade:rhythm" ? event.state : null;
    };
    const phase = () => { const event = events.findLast(event => event.type === "phase"); return event?.type === "phase" ? event.phase : null; };
    const begin = () => { activity.handlePrimaryAction(); advance(660); assert.equal(phase(), "answering"); };
    const submit = (answer: AnswerValue = correct) => {
        activity.answer(answer); advance(answer === correct ? CORRECT_REVEAL_MS + 20 : 2420);
        assert.equal(phase(), "closing-question");
    };
    const close = () => {
        const event = events.findLast(event => event.type === "question:close"); assert.ok(event?.type === "question:close");
        activity.questionClosed(event.requestId); return event.requestId;
    };
    const send = (input: Parameters<typeof activity.serenadeRhythmInput>[1]) => { const state = latestRhythm(); assert.ok(state); activity.serenadeRhythmInput(state.id, input); };
    const frog = (index = 0) => { const found = objects.findLast(object => object.name === `serenade-frog-${index}` && object.active); assert.ok(found); return found; };
    activity.create();
    return { activity, objects, player, body, altar, events, audio, timers, advance, latestRhythm, phase, begin, submit, close, send, frog };
}
