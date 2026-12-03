import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type { GameEvent } from "../../src/game/game-options";
import type { ActivityProgress } from "../../src/quiz/progress";
import type { PlayableQuiz, AnswerValue } from "../../src/quiz/types";
import { CORRECT_REVEAL_MS } from "../../src/quiz/reward-feedback";
import { describeCorrectAnswer } from "../../src/quiz/grading";
import { DEPTH_CONFIG } from "../../src/game/config/depth-config";
import { WORLD_CONFIG } from "../../src/game/config/world-config";
import { CapturePopups } from "../../src/game/activities/capture-popup";
import { CatchingBugsSession } from "../../src/game/activities/catching-bugs/catching-bugs-session";
import { CricketChase } from "../../src/game/activities/catching-bugs/cricket-chase";
import { CricketChaseEffects } from "../../src/game/activities/catching-bugs/cricket-chase-effects";
import * as motion from "../../src/game/activities/catching-bugs/cricket-motion";
import { QuestionCloseGate } from "../../src/game/activities/catching-bugs/question-close-gate";

export const cricketQuiz = (count = 1, mode: PlayableQuiz["mode"] = "assessment"): PlayableQuiz => ({ id: "cricket-harness", name: "Any subject", activityId: "catching_bugs", mode,
    questions: Array.from({ length: count }, (_, i) => ({ id: `q${i}`, text: `Question ${i}`, type: "true_false", correctAnswer: true })) });
export const cricketCorrect: AnswerValue = { type: "true_false", value: true }, cricketWrong: AnswerValue = { type: "true_false", value: false };

/** The real activity, session, net, effects and popups, with a tiny pausable Phaser surface. */
export function cricketHarness({ quiz = cricketQuiz(), progress, random = Math.random }: { quiz?: PlayableQuiz; progress?: ActivityProgress; random?: () => number } = {}) {
    let now = 0;
    type Body = { enable: boolean; center: { x: number; y: number }; left: number; right: number; top: number; bottom: number; updateFromGameObject(): void; reset(x: number, y: number): void };
    const statics = new Set<Body>();
    class Visual {
        active = true; visible = true; x: number; y: number; alpha = 1; scaleX = 1; scaleY = 1; flipX = false; name = ""; depth = 0; paused = false; locked = false;
        data: Record<string, unknown> = {}; body?: Body; duration = Infinity; callbacks: (() => void)[] = []; key = "";
        anims = { timeScale: 1, pause: () => { this.paused = true; }, resume: () => { this.paused = false; } };
        constructor(x = 0, y = 0) { this.x = x; this.y = y; }
        setName(v: string) { this.name = v; return this; } setDepth(v: number) { this.depth = v; return this; }
        setScale(x: number, y = x) { this.scaleX = x; this.scaleY = y; return this; }
        setOrigin() { return this; } setFlipX(v: boolean) { this.flipX = v; return this; } setVisible(v: boolean) { this.visible = v; return this; }
        setPosition(x: number, y: number) { this.x = x; this.y = y; return this; }
        setAlpha(v: number) { this.alpha = v; return this; }
        setData(key: string | Record<string, unknown>, value?: unknown) { if (typeof key === "string") this.data[key] = value; else Object.assign(this.data, key); return this; }
        getData(key: string) { return this.data[key]; }
        once(_key: string, callback: () => void) { this.callbacks.push(callback); return this; }
        play(key: string) { this.key = key; this.duration = key.includes("net_catch") ? 650 : Infinity; return this; }
        setInputLocked(v: boolean) { this.locked = v; }
        setPerformancePaused(v: boolean) { if (v) this.anims.pause(); else this.anims.resume(); }
        destroy() { this.active = false; if (this.body) { this.body.enable = false; statics.delete(this.body); } }
        clear() { return this; } lineStyle() { return this; } strokeEllipse() { return this; } lineBetween() { return this; }
    }
    const objects: Visual[] = [], events: GameEvent[] = [], sounds: { kind: string; stopped: boolean }[] = [];
    const visual = (x = 0, y = 0) => { const value = new Visual(x, y); objects.push(value); return value; };
    const player = visual(264, 88).setName("player");
    const makeBody = (object: Visual): Body => ({ enable: true, center: { x: object.x, y: object.y + 4 },
        get left() { return object.x; }, get right() { return object.x + 12; }, get top() { return object.y; }, get bottom() { return object.y + 7; }, updateFromGameObject() {},
        reset(x, y) { object.x = x; object.y = y; this.center.x = x; this.center.y = y + 4; } });
    player.body = makeBody(player);
    type Timer = { elapsed: number; delay: number; paused: boolean; removed: boolean; callback: () => void; remove(): void };
    const timers: Timer[] = [];
    const delayedCall = (delay: number, callback: () => void) => {
        const timer: Timer = { delay, callback, elapsed: 0, paused: false, removed: false, remove() { this.removed = true; } };
        timers.push(timer); return timer;
    };
    type TweenConfig = { targets: Record<string, number>; delay?: number; duration: number; onUpdate?: () => void; onComplete?: () => void } & Record<string, unknown>;
    const tweens: { config: TweenConfig; elapsed: number; paused: boolean; removed: boolean; from: Record<string, number>; pause(): void; resume(): void; remove(): void }[] = [];
    const tween = (config: TweenConfig) => {
        const from = Object.fromEntries(["progress", "y", "alpha"].filter(key => typeof config[key] === "number").map(key => [key, config.targets[key]]));
        const value = { config, elapsed: 0, paused: false, removed: false, from, pause() { this.paused = true; }, resume() { this.paused = false; }, remove() { this.removed = true; } };
        tweens.push(value); return value;
    };
    const scene = {
        add: { sprite: visual, text: visual, rectangle: visual, ellipse: visual, graphics: () => visual() },
        anims: { exists: () => true }, time: { delayedCall }, tweens: { add: tween },
        physics: { world: { staticBodies: statics }, add: {
            staticGroup: () => ({ add: (object: Visual) => { object.body = makeBody(object); statics.add(object.body); }, destroy() {} }), collider: () => ({ destroy() {} }),
        } },
    };
    const map = JSON.parse(readFileSync("public/assets/images/levels/farm/barn.json", "utf8"));
    const worldMap = { collisionLayerNames: [], getLayer: () => undefined, map: { getObjectLayer: (name: string) => map.layers.find((layer: { name: string }) => layer.name === name) } };
    const sound = (kind: string) => { const record = { kind, stopped: false }; sounds.push(record); return () => { record.stopped = true; }; };
    const phaser = { Animations: { Events: { ANIMATION_COMPLETE: "done" } }, Math: { Linear: (a: number, b: number, t: number) => a + (b - a) * t } };
    const deps: Record<string, unknown> = {
        phaser, "@/quiz/reward-feedback": { CORRECT_REVEAL_MS }, "@/quiz/grading": { describeCorrectAnswer },
        "@/game/common/assets": { ASSET_KEYS: { CRICKET: "CRICKET", PLAYER_CATCHING_NET: "NET" } },
        "@/game/common/audio/sfx": { sfx: Object.fromEntries(["capture", "escape", "wrong", "complete", "cricketHop", "netSweep"].map(key => [key, () => sound(key)])) },
        "@/game/config/depth-config": { DEPTH_CONFIG }, "@/game/config/world-config": { WORLD_CONFIG },
        "./catching-bugs-assets": { CRICKET_MOVE: "cricket_move" }, "./catching-bugs-session": { CatchingBugsSession }, "../capture-popup": { CapturePopups },
        "./question-close-gate": { QuestionCloseGate }, "./cricket-chase": { CricketChase }, "./cricket-chase-effects": { CricketChaseEffects }, "./cricket-motion": motion,
    };
    function load(path: string): Record<string, unknown> {
        const sandboxModule = { exports: {} };
        const compiled = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
        runInNewContext(compiled, { Math: Object.assign(Object.create(Math) as Math, { random }), module: sandboxModule, exports: sandboxModule.exports,
            require: (key: string) => { assert.ok(Object.hasOwn(deps, key), key); return deps[key]; } });
        return sandboxModule.exports;
    }
    deps["./catching-net"] = load("src/game/activities/catching-bugs/catching-net.ts");
    const { CatchingBugsActivity } = load("src/game/activities/catching-bugs/catching-bugs-activity.ts") as typeof import("../../src/game/activities/catching-bugs/catching-bugs-activity");
    const activity = new CatchingBugsActivity({ quiz, progress, scene: scene as never, player: player as never, worldMap: worldMap as never, mapObjects: [], emit: event => events.push(event) });
    const advance = (ms: number) => {
        const end = now + ms;
        for (let guard = 0; now < end - 1e-6; guard++) {
            assert.ok(guard < 20000); const delta = Math.min(20, end - now); now += delta;
            for (const timer of timers.slice()) if (!timer.removed && !timer.paused) { timer.elapsed += delta; if (timer.elapsed >= timer.delay) { timer.removed = true; timer.callback(); } }
            for (const value of tweens.slice()) if (!value.removed && !value.paused) {
                value.elapsed += delta; const t = Math.max(0, Math.min(1, (value.elapsed - (value.config.delay ?? 0)) / value.config.duration));
                for (const [key, from] of Object.entries(value.from)) value.config.targets[key] = from + ((value.config[key] as number) - from) * t;
                value.config.onUpdate?.(); if (t >= 1) { value.removed = true; value.config.onComplete?.(); }
            }
            for (const v of objects) if (v.active && !v.paused && Number.isFinite(v.duration)) { v.duration -= delta * v.anims.timeScale; if (v.duration <= 0) { v.duration = Infinity; v.callbacks.splice(0).forEach(fn => fn()); } }
            activity.update(now, delta);
        }
    };
    const phase = () => { const e = events.findLast(e => e.type === "phase"); return e?.type === "phase" ? e.phase : null; };
    const chase = () => { const e = events.findLast(e => e.type === "cricket:chase"); return e?.type === "cricket:chase" ? e.state : null; };
    const bug = (index = 0) => { const v = objects.findLast(o => o.name === `cricket-${index}` && o.active); assert.ok(v); return v; };
    const feet = (x: number, y: number) => { player.x = x; player.y = y - 4; player.body!.center.x = x; player.body!.center.y = y; };
    const begin = (index = 0) => { const target = bug(index); feet(target.x - 20, target.y); activity.handlePrimaryAction(); advance(700); assert.equal(phase(), "answering"); };
    const submit = (answer = cricketCorrect) => { activity.answer(answer); advance(answer === cricketCorrect ? CORRECT_REVEAL_MS + 20 : 2820); assert.equal(phase(), "closing-question"); };
    const close = () => { const e = events.findLast(e => e.type === "question:close"); assert.ok(e?.type === "question:close"); activity.questionClosed(e.requestId); return e.requestId; };
    const send = (input: Parameters<typeof activity.cricketChaseInput>[1]) => { const s = chase(); assert.ok(s); activity.cricketChaseInput(s.id, input); };
    activity.create();
    return { activity, objects, player, events, sounds, advance, phase, chase, bug, feet, begin, submit, close, send };
}
