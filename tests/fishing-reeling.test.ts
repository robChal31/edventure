import { hybridInput } from "./helpers/fishing-input";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FishingSession } from "../src/game/activities/fishing/fishing-session";
import { ReelingChallenge, REELING_RULES, type FishingReelState } from "../src/game/activities/fishing/reeling-challenge";
import { sanitizeFishingCatchSummary } from "../src/quiz/fishing-progress";
import { sanitizeProgress, type ActivityProgress } from "../src/quiz/progress";
import { FISHING_CONFIG } from "../src/game/activities/fishing/fishing-config";
import { FISHING_TEXT } from "../src/game/activities/fishing/fishing-messages";
import { QuestionCloseGate } from "../src/game/activities/catching-bugs/question-close-gate";
import { sanitizeCheckpoint, saveCheckpoint } from "../src/lms/repositories/checkpoint-repository";
import { attemptStore, recordAttempt } from "../src/lms/repositories/attempt-repository";
import { attemptStats } from "../src/lms/services/reports";
import { hasTranslation, translate } from "../src/i18n/translate";
import FishingReelPanel, { REEL_FISH_ICON } from "../src/components/student/fishing-reel-panel";
import ResultsScreen from "../src/components/student/results-screen";
import type { AnswerValue, PlayableQuiz } from "../src/quiz/types";
import type { GameEvent } from "../src/game/game-options";

const quiz: PlayableQuiz = { id: "reeling-qa", name: "An authored fishing title", activityId: "fishing",
    questions: [0, 1, 2].map(index => ({ id: `fish-${index}`, type: "short_answer", text: `Authored question ${index}`, acceptedAnswers: ["12"] })) };
const correct: AnswerValue = { type: "short_answer", text: "12" }, wrong: AnswerValue = { type: "short_answer", text: "wrong" };
const single = { ...quiz, questions: quiz.questions.slice(0, 1) };
const data = new Map<string, string>();
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
before(() => Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value),
} } }));
after(() => { if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow); else Reflect.deleteProperty(globalThis, "window"); });

function follow(reel: ReelingChallenge, step = 1000 / 60) {
    let state = reel.snapshot();
    if (state.stage === "ready") { reel.input({ type: "hold", held: true }); state = reel.snapshot(); }
    for (let frame = 0; frame < 2000 && state.stage === "reeling"; frame += 1) {
        hybridInput(state, input => reel.input(input));
        state = reel.update(step);
    }
    return state;
}

test("reeling: reading/preparation has no countdown; only a fresh intentional hold starts", () => {
    const reel = new ReelingChallenge("ready");
    const initial = reel.snapshot();
    for (let i = 0; i < 1000; i++) reel.update(60000);
    reel.input({ type: "hold", held: false });
    assert.deepEqual(reel.snapshot(), initial);
    reel.input({ type: "hold", held: true });
    assert.equal(reel.snapshot().stage, "reeling");
    assert.equal(reel.snapshot().elapsedMs, 0);
});

test("reeling: hold moves right, release moves left; visible fish/zone stay bounded and move smoothly", () => {
    const reel = new ReelingChallenge("movement");
    reel.input({ type: "hold", held: true });
    const right = reel.update(100);
    assert.ok(right.zone > 0.5);
    reel.input({ type: "hold", held: false });
    assert.ok(reel.update(100).zone < right.zone);
    let previous = reel.snapshot();
    for (let i = 0; i < 600; i += 1) {
        reel.input({ type: "hold", held: previous.fish >= previous.zone });
        const current = reel.update(1000 / 60);
        assert.ok(current.zone >= current.zoneWidth / 2 && current.zone <= 1 - current.zoneWidth / 2);
        assert.ok(current.fish >= 0 && current.fish <= 1);
        assert.ok(Math.abs(current.fish - previous.fish) < 0.02, "no teleports/unreadable darts");
        assert.ok(current.progress >= 0 && current.progress <= 1);
        previous = current;
    }
});

test("reeling: following the fish fills the meter in a short, winnable challenge at 10/30/60/120 FPS", () => {
    for (const fps of [10, 30, 60, 120]) {
        const state = follow(new ReelingChallenge(`fps-${fps}`), 1000 / fps);
        assert.equal(state.stage, "caught", `${fps} FPS`);
        assert.equal(state.progress, 1);
        assert.ok(state.elapsedMs >= 3000 && state.elapsedMs < 6000, `${state.elapsedMs}ms`);
        assert.equal(state.holding, false);
    }
});

test("reeling: blindly holding or releasing can genuinely lose the fish, but not from one small mistake", () => {
    for (const held of [true, false]) {
        const reel = new ReelingChallenge(`lose-${held}`);
        reel.input({ type: "hold", held: true }); reel.input({ type: "hold", held });
        assert.notEqual(reel.update(100).stage, "escaped");
        let state = reel.snapshot();
        for (let i = 0; i < 1600 && state.stage === "reeling"; i++) {
            if (state.clash.phase === "tracking") reel.input({ type: "hold", held });
            else hybridInput(state, input => reel.input(input), { winClash: false });
            state = reel.update(1000 / 60);
        }
        assert.equal(state.stage, "escaped"); assert.equal(state.progress, 0);
        assert.ok(state.elapsedMs > REELING_RULES.graceMs);
    }
});

test("reeling: active-time limit also ends a stalemate; it never runs during reading", () => {
    const reel = new ReelingChallenge("deadline");
    reel.input({ type: "hold", held: true });
    let state = reel.snapshot();
    for (let i = 0; i < 2000 && state.stage === "reeling"; i++) {
        const track = state.progress < 0.56;
        hybridInput(state, input => reel.input(input), { track });
        state = reel.update(1000 / 60);
    }
    assert.equal(state.stage, "escaped");
    assert.equal(state.elapsedMs, REELING_RULES.limitMs);
});

test("reeling: menu/blur suspension freezes positions, meter and active time and clears held input", () => {
    const reel = new ReelingChallenge("pause");
    reel.input({ type: "hold", held: true }); reel.update(100);
    reel.input({ type: "pause", paused: true });
    const paused = reel.snapshot();
    assert.equal(paused.holding, false);
    reel.input({ type: "hold", held: true });
    for (let i = 0; i < 300; i++) reel.update(60000);
    assert.deepEqual(reel.snapshot(), paused);
    reel.input({ type: "pause", paused: false });
    assert.equal(reel.snapshot().holding, false, "closing a menu never replays a stale hold");
    assert.equal(reel.snapshot().elapsedMs, paused.elapsedMs);
});

test("reeling: invalid deltas are harmless; a background/slow frame cannot instantly exhaust the meter", () => {
    const reel = new ReelingChallenge("jitter"); reel.input({ type: "hold", held: true });
    const initial = reel.snapshot();
    for (const delta of [NaN, Infinity, -100, 0]) assert.deepEqual(reel.update(delta), initial);
    assert.ok(reel.update(60000).elapsedMs <= 100.001);
    const snapshot = reel.snapshot(); snapshot.progress = 0;
    assert.notEqual(reel.snapshot().progress, 0, "callers cannot mutate the engine through a published snapshot");
});

test("reeling: Let fish go is an immediate skill-free escape; finished outcomes are immutable", () => {
    const reel = new ReelingChallenge("skip"); reel.input({ type: "let-go" });
    const escaped = reel.snapshot();
    assert.equal(escaped.stage, "escaped");
    assert.equal(escaped.elapsedMs, 0);
    reel.input({ type: "hold", held: true }); reel.input({ type: "pause", paused: true }); reel.update(100);
    assert.deepEqual(reel.snapshot(), escaped);
    const won = new ReelingChallenge("done"); follow(won); const complete = won.snapshot();
    won.input({ type: "let-go" }); assert.deepEqual(won.update(100), complete);
});

test("fishing session: correct answers unlock one catch; actual success/failure never rewrites grading", () => {
    const session = new FishingSession(quiz);
    assert.equal(session.answer(correct)?.correct, true);
    assert.equal(session.pendingQuestionIndex, 0); assert.equal(session.caughtCount, 0);
    assert.equal(session.answer(wrong), null, "cannot answer a new question while a fish is pending");
    assert.equal(session.resolveCatch(false), true);
    assert.equal(session.resolveCatch(true), false, "no double awards");
    assert.equal(session.answer(wrong)?.correct, false);
    assert.equal(session.pendingQuestionIndex, null);
    assert.equal(session.answer(correct)?.correct, true);
    session.resolveCatch(true);
    const summary = session.summary();
    assert.equal(session.isComplete, true);
    assert.equal(summary.correct, 2); assert.equal(summary.incorrect, 1);
    assert.deepEqual(summary.fishing, { caught: 1, escaped: 2 });
    assert.deepEqual(summary.records.map(r => r.correct), [true, false, true]);
});

test("fishing session: 100% correct with zero catches and 0% with zero catches both complete", () => {
    for (const answer of [correct, wrong]) {
        const session = new FishingSession(quiz);
        for (let i = 0; i < quiz.questions.length; i++) { session.answer(answer); if (answer === correct) session.resolveCatch(false); }
        assert.equal(session.isComplete, true);
        assert.deepEqual(session.summary().fishing, { caught: 0, escaped: 3 });
        assert.equal(session.summary().correct, answer === correct ? 3 : 0);
        assert.equal(session.summary().records.length, 3);
    }
});

test("fishing checkpoints: final correct answer remains pending across reload, never prematurely completes or regrades", () => {
    const first = new FishingSession(single); first.answer(correct);
    assert.equal(first.quiz.isComplete, true); assert.equal(first.isComplete, false);
    const stored = saveCheckpoint({ studentId: "reel-student", runId: "pending-final", startedAt: "2026-10-23T08:00:00.000Z", quiz: single, progress: first.snapshot() });
    const restored = sanitizeCheckpoint(JSON.parse(JSON.stringify(stored)))!;
    assert.ok(restored);
    const resumed = new FishingSession(restored.quiz, restored.progress);
    assert.equal(resumed.quiz.correctCount, 1); assert.equal(resumed.pendingQuestionIndex, 0);
    assert.equal(resumed.answer(correct), null);
    assert.equal(resumed.isComplete, false);
    resumed.resolveCatch(false);
    assert.equal(resumed.isComplete, true); assert.equal(resumed.summary().correct, 1);
    assert.deepEqual(resumed.summary().fishing, { caught: 0, escaped: 1 });
});

test("fishing checkpoints: resolved outcomes round-trip without duplication; legacy saves retain their original catches", () => {
    const first = new FishingSession(quiz); first.answer(correct); first.resolveCatch(true); first.answer(wrong);
    const resumed = new FishingSession(quiz, JSON.parse(JSON.stringify(first.snapshot())));
    assert.deepEqual(resumed.snapshot(), first.snapshot()); assert.equal(resumed.quiz.currentNumber, 3);
    assert.equal(resumed.caughtCount, 1); assert.equal(resumed.escapedCount, 1);
    const legacy = new FishingSession(quiz, { quiz: first.snapshot().quiz });
    assert.equal(legacy.pendingQuestionIndex, null); assert.equal(legacy.caughtCount, 1); assert.equal(legacy.escapedCount, 1);
});

test("fishing checkpoints: incomplete, duplicate, forged-catch and wrong-answer pending ledgers are rejected", () => {
    const first = new FishingSession(quiz); first.answer(wrong);
    const base = first.snapshot();
    assert.ok(sanitizeProgress(base, quiz.questions));
    for (const fishing of [
        { version: 2, outcomes: [], pendingQuestionIndex: null },
        { version: 1, outcomes: [], pendingQuestionIndex: null },
        { version: 1, outcomes: [{ questionIndex: 0, caught: true }], pendingQuestionIndex: null },
        { version: 1, outcomes: [{ questionIndex: 0, caught: false }, { questionIndex: 0, caught: false }], pendingQuestionIndex: null },
        { version: 1, outcomes: [{ questionIndex: 3, caught: false }], pendingQuestionIndex: null },
        { version: 1, outcomes: [], pendingQuestionIndex: 0 },
        { version: 1, outcomes: [{ questionIndex: 0, caught: false }], pendingQuestionIndex: 0 },
        { version: 1, outcomes: [{ questionIndex: 0, caught: "false" }], pendingQuestionIndex: null },
    ]) assert.equal(sanitizeProgress({ ...base, fishing }, quiz.questions), null, JSON.stringify(fishing));
});

test("fishing result persistence: captures survive storage while teacher accuracy/score remain answer-based", () => {
    // Seed before the attempt collection is read to exercise its actual storage sanitizer.
    const source = new FishingSession(single); source.answer(correct); source.resolveCatch(false);
    data.set("learning-world.lms.attempts.v1", JSON.stringify([{ id: "stored-reel", quizId: single.id, quizName: single.name,
        studentId: "stored", studentName: "Stored", activityId: "fishing", total: 1, records: source.summary().records,
        fishing: { caught: 0, escaped: 1 }, correct: 0, score: 0 }]));
    const hydrated = attemptStore.get("stored-reel")!;
    assert.equal(hydrated.correct, 1); assert.equal(hydrated.score, 100);
    assert.deepEqual(hydrated.fishing, { caught: 0, escaped: 1 });
    const saved = recordAttempt({ student: { id: "reel-student", name: "Reel student" }, summary: source.summary(),
        startedAt: "2026-10-23T08:00:00.000Z", runId: "caught-zero" });
    assert.equal(saved.correct, 1); assert.equal(saved.score, 100); assert.deepEqual(saved.fishing, { caught: 0, escaped: 1 });
    assert.equal(attemptStats([saved]).averageScore, 100);
    assert.ok(data.get("learning-world.lms.attempts.v1")?.includes('"caught":0'));
});

test("fishing summary validation never credits a catch to a wrong answer or changes the academic grade", () => {
    assert.deepEqual(sanitizeFishingCatchSummary({ caught: 1, escaped: 2 }, 3, 2), { caught: 1, escaped: 2 });
    for (const invalid of [null, { caught: 3, escaped: 0 }, { caught: -1, escaped: 4 }, { caught: 1, escaped: 1 }, { caught: 0.5, escaped: 2.5 }]) {
        assert.equal(sanitizeFishingCatchSummary(invalid, 3, 2), null);
    }
});

test("reeling UI: original 16px icon frame, hold/release controls, no-rush preparation and skill-free escape are localized", () => {
    const png = readFileSync(`public${REEL_FISH_ICON}`);
    assert.equal(png.readUInt32BE(16), 64); assert.equal(png.readUInt32BE(20), 16);
    const html = renderToStaticMarkup(createElement(FishingReelPanel, { state: new ReelingChallenge("markup").snapshot(), controller: null, suspended: false, onPause: () => {} }));
    assert.ok(html.includes('role="region"')); assert.ok(html.includes('data-stage="ready"'));
    assert.ok(html.includes('aria-label="Progres menarik ikan"'));
    assert.ok(html.includes('aria-valuenow="40"'));
    assert.ok(html.includes(translate("id", "Let fish go")));
    assert.ok(html.includes(translate("id", "Hold to start")));
    assert.equal(html.includes('role="dialog"'), false, "menu remains independently reachable");
    for (const message of ["REEL IT IN!", "Paused", "Ready when you are", "Fish on!", "Keep the fish in the glow below the float. Hold: right. Release: left.",
        "In the zone!", "Follow the fish!", "Hold to start", "{seconds}s left", "Reeling progress", "HOLD →", "REELING →", "Let fish go",
        "Your answer stays correct, even if the fish escapes.", "Correct! Now reel in the fish!",
        "Catches are separate from your academic score. A correct answer stays correct even if its fish escapes."]) assert.ok(hasTranslation(message), message);
    const suspended = renderToStaticMarkup(createElement(FishingReelPanel, { state: new ReelingChallenge("hidden").snapshot(), controller: null, suspended: true, onPause: () => {} }));
    assert.ok(suspended.includes('inert=""')); assert.ok(suspended.includes('aria-hidden="true"'));
});

test("fishing results UI: 100% academic score can honestly coexist with zero caught and all escaped", () => {
    const session = new FishingSession(quiz);
    for (let i = 0; i < 3; i++) { session.answer(correct); session.resolveCatch(false); }
    const props = { summary: session.summary(), primary: { label: "Play", onClick: () => {} }, secondary: { label: "Continue", onClick: () => {} } };
    const html = renderToStaticMarkup(createElement(ResultsScreen, props));
    assert.ok(html.includes("100%"));
    assert.ok(html.includes('text-emerald-300">0</div>'));
    assert.ok(html.includes('text-rose-300">3</div>'));
    assert.ok(html.includes(translate("id", "Catches are separate from your academic score. A correct answer stays correct even if its fish escapes.")));
    const legacy = { ...props.summary, fishing: undefined };
    assert.ok(renderToStaticMarkup(createElement(ResultsScreen, { ...props, summary: legacy })).includes('text-emerald-300">3</div>'));
});

/** Exercise the actual Phaser activity state machine with fake visuals/time, not copied logic. */
function activityHarness(progress?: ActivityProgress, reducedMotion = false) {
    let now = 0;
    type Timer = { at: number; removed: boolean; callback: () => void; loop?: number; remove: () => void };
    const timers: Timer[] = [], events: GameEvent[] = [], effects: string[] = [], sounds: string[] = [], poses: string[] = [];
    const later = (delay: number, callback: () => void, loop?: number) => {
        const timer: Timer = { at: now + delay, removed: false, callback, loop, remove() { this.removed = true; } };
        timers.push(timer); return timer;
    };
    const advance = (ms: number) => {
        const end = now + ms;
        for (let safety = 0; safety < 20000; safety++) {
            const next = timers.filter(t => !t.removed && t.at <= end).sort((a, b) => a.at - b.at)[0];
            if (!next) break;
            now = next.at; if (next.loop) next.at += next.loop; else next.removed = true; next.callback();
        }
        now = end;
    };
    class Visual {
        active = true; x: number; y: number;
        constructor(_scene: unknown, x = 360, y = 375) { this.x = x; this.y = y; }
        setAlpha() { return this; } playSwim() {} fadeTo() {}
        destroy() { this.active = false; }
        leapTo(_target: unknown, duration: number, callback: () => void) { later(duration, callback); }
        dartAway(_target: unknown, duration: number, callback: () => void) { later(duration, callback); }
        dive(duration: number, callback: () => void) { later(duration, callback); }
    }
    class Surface { hasOpenWater = true; randomReachablePoint() { return null; } }
    const water: { kind: string; args: number[] }[] = [];
    class Water {
        ripple(...args: number[]) { water.push({ kind: "ripple", args }); }
        splash(...args: number[]) { water.push({ kind: "splash", args }); }
        bubbles() {} dust() {}
    }
    class Feedback { clear() {} exclaim() {} sparkles() { effects.push("sparkles"); } popup(text: string) { effects.push(text); } }
    class School { destroy() {} }
    const sandboxModule = { exports: {} };
    const compiled = ts.transpileModule(readFileSync("src/game/activities/fishing/fishing-activity.ts", "utf8"), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    }).outputText;
    runInNewContext(compiled, { module: sandboxModule, exports: sandboxModule.exports,
        window: { matchMedia: () => ({ matches: reducedMotion }) }, require: (path: string) => {
        if (path === "phaser") return { Math: { Between: (min: number) => min } };
        if (path.endsWith("/grading")) return { describeCorrectAnswer: () => "12" };
        if (path.endsWith("/sfx")) return { sfx: new Proxy({}, { get: (_target, key: string) => {
            if (key !== "reelingLoop") return () => sounds.push(key);
            return (tense: boolean) => { sounds.push("reeling:start", tense ? "reeling:tense" : "reeling:smooth"); let stopped = false, current = tense;
                return { stop() { if (!stopped) sounds.push("reeling:stop"); stopped = true; },
                    setTense(value: boolean) { if (!stopped && value !== current) sounds.push(value ? "reeling:tense" : "reeling:smooth"); current = value; } }; };
        } }) };
        if (path.endsWith("/debug-config")) return { DEBUG_CONFIG: {} };
        if (path.endsWith("/water-debug")) return {};
        if (path.endsWith("/water-surface")) return { WaterSurface: Surface };
        if (path.endsWith("/fishing-textures")) return { createFishingTextures: () => {} };
        if (path.endsWith("/cast-resolver")) return { resolveCast: () => ({ point: { x: 360, y: 375 }, inWater: true }) };
        if (path.endsWith("/feedback-effects")) return { FeedbackEffects: Feedback };
        if (path.endsWith("/water-effects")) return { WaterEffects: Water };
        if (path.endsWith("/ambient-fish-school")) return { AmbientFishSchool: School };
        if (path.endsWith("/fish/fish")) return { Fish: Visual, fishFootprint: () => ({}), randomFishVariant: () => 0 };
        if (path.endsWith("/fish-approach")) return { planFishApproach: () => null };
        if (path.endsWith("/fishing-config")) return { FISHING_CONFIG };
        if (path.endsWith("/fishing-messages")) return { FISHING_TEXT, missMessage: () => "Miss" };
        if (path.endsWith("/fishing-session")) return { FishingSession };
        if (path.endsWith("/reeling-challenge")) return { ReelingChallenge };
        if (path.endsWith("/question-close-gate")) return { QuestionCloseGate };
        throw new Error(`Unexpected activity dependency: ${path}`);
    } });
    const { FishingActivity } = sandboxModule.exports as typeof import("../src/game/activities/fishing/fishing-activity");
    const activity = new FishingActivity({ quiz: single, progress, emit: e => events.push(e), mapObjects: [], worldMap: {} as never,
        scene: { time: { delayedCall: later, addEvent: (config: { delay: number; loop: boolean; callback: () => void }) => later(config.delay, config.callback, config.loop ? config.delay : undefined) } } as never,
        player: { x: 376, y: 360, active: true, castLine: (_water: boolean, landed: () => void, done: () => void) => { landed(); done(); },
            playFishingIdle() {}, playFishingBite() { poses.push("hooked"); }, playFishingReel() { poses.push("roll"); },
            stopFishing() {}, setInputLocked() {}, showCatch: (_success: boolean, done: () => void) => done(),
            reelIn: (done?: () => void) => done?.() } as never });
    const latestReel = (): FishingReelState | null => {
        const event = [...events].reverse().find(e => e.type === "fishing:reel");
        return event?.type === "fishing:reel" ? event.state : null;
    };
    const castAndAnswer = (answer: AnswerValue) => { activity.create(); activity.handlePrimaryAction(); advance(3000); assert.equal(activity.phase, "answering"); activity.answer(answer); advance(2200); };
    const closeQuestion = () => {
        const event = [...events].reverse().find(e => e.type === "question:close");
        assert.ok(event?.type === "question:close"); activity.questionClosed(event.requestId); return event.requestId;
    };
    const win = () => {
        let state = latestReel(); assert.ok(state);
        activity.fishingReelInput(state.id, { type: "hold", held: true });
        for (let i = 0; i < 1000 && (state = latestReel()); i++) {
            const current = state;
            hybridInput(current, input => activity.fishingReelInput(current.id, input));
            activity.update(now, 1000 / 60); advance(1000 / 60);
        }
    };
    return { activity, events, effects, sounds, poses, water, advance, latestReel, castAndAnswer, closeQuestion, win };
}

test("fishing activity: feedback and actual question-unmount receipt precede reeling; only winning triggers original +1/leap", () => {
    const h = activityHarness(); h.castAndAnswer(correct);
    assert.equal(h.activity.phase, "closing-question"); assert.equal(h.latestReel(), null);
    assert.equal(h.activity.snapshot().quiz.answers.length, 1); assert.equal(h.effects.includes("+1"), false);
    h.closeQuestion(); assert.equal(h.latestReel()?.stage, "ready");
    assert.equal(h.events.some(e => e.type === "complete"), false);
    h.win(); h.advance(3000);
    assert.equal(h.effects.filter(x => x === "+1").length, 1);
    assert.ok(h.effects.includes("sparkles")); assert.equal(h.sounds.filter(s => s === "fishLeap").length, 1);
    const complete = h.events.find(e => e.type === "complete"); assert.ok(complete?.type === "complete");
    assert.equal(complete.summary.correct, 1); assert.deepEqual(complete.summary.fishing, { caught: 1, escaped: 0 });
});

test("fishing activity: failed reel loses the fish, not the correct answer; wrong answers skip the challenge entirely", () => {
    for (const answer of [correct, wrong]) {
        const h = activityHarness(); h.castAndAnswer(answer); h.closeQuestion();
        if (answer === correct) { const reel = h.latestReel()!; h.activity.fishingReelInput(reel.id, { type: "let-go" }); }
        else assert.equal(h.latestReel(), null);
        h.advance(6000);
        const complete = h.events.find(e => e.type === "complete"); assert.ok(complete?.type === "complete");
        assert.equal(complete.summary.correct, answer === correct ? 1 : 0);
        assert.deepEqual(complete.summary.fishing, { caught: 0, escaped: 1 });
        assert.equal(h.effects.includes("+1"), false); assert.equal(h.sounds.includes("fishLeap"), false);
    }
});

test("fishing activity: resumed final reel works without saved world-space fish/animations and cannot complete early", () => {
    const first = new FishingSession(single); first.answer(correct);
    const h = activityHarness(first.snapshot()); h.activity.create();
    assert.equal(h.latestReel()?.stage, "ready"); assert.equal(h.events.some(e => e.type === "question" || e.type === "complete"), false);
    h.win(); h.advance(2000);
    assert.equal(h.effects.filter(x => x === "+1").length, 1);
    const complete = h.events.find(e => e.type === "complete"); assert.ok(complete?.type === "complete");
    assert.equal(complete.summary.correct, 1); assert.deepEqual(complete.summary.fishing, { caught: 1, escaped: 0 });
});

test("fishing activity: restart/destroy invalidate question receipts, challenge IDs, held input and delayed rewards", () => {
    const h = activityHarness(); h.castAndAnswer(correct);
    const oldReceipt = h.closeQuestion(), oldReel = h.latestReel()!;
    h.activity.restart();
    h.activity.questionClosed(oldReceipt); h.activity.fishingReelInput(oldReel.id, { type: "hold", held: true });
    h.activity.update(0, 60000); h.advance(10000);
    assert.equal(h.latestReel(), null); assert.equal(h.activity.snapshot().quiz.answers.length, 0);
    assert.equal(h.effects.includes("+1"), false); assert.equal(h.events.some(e => e.type === "complete"), false);
    h.activity.handlePrimaryAction(); h.advance(3000); h.activity.answer(correct); h.advance(2200); h.closeQuestion();
    const newReel = h.latestReel()!; assert.notEqual(newReel.id, oldReel.id);
    h.activity.fishingReelInput(oldReel.id, { type: "let-go" }); assert.equal(h.latestReel()?.id, newReel.id);
    h.activity.destroy(); h.activity.fishingReelInput(newReel.id, { type: "hold", held: true }); h.activity.update(0, 60000); h.advance(10000);
    assert.equal(h.latestReel(), null); assert.equal(h.effects.includes("+1"), false);
    assert.equal(h.events.some(e => e.type === "complete"), false);
});

test("fishing session: variable question counts finish independently of catches, including 7/7 correct and 4/7 caught", () => {
    for (const total of [1, 7, 13, 23]) {
        const session = new FishingSession({ ...single,
            questions: Array.from({ length: total }, (_, i) => ({ ...single.questions[0], id: `variable-fish-${i}` })) });
        for (let i = 0; i < total; i += 1) { session.answer(correct); session.resolveCatch(i < 4); }
        const summary = session.summary();
        assert.equal(session.isComplete, true);
        assert.equal(summary.correct, total); assert.equal(summary.incorrect, 0);
        assert.deepEqual(summary.fishing, { caught: Math.min(4, total), escaped: Math.max(0, total - 4) });
        assert.equal(summary.records.length, total);
    }
});

test("fishing activity: ready/paused reels do not publish continuous React updates while the player is reading", () => {
    const first = new FishingSession(single); first.answer(correct);
    const h = activityHarness(first.snapshot()); h.activity.create();
    const readyEvents = h.events.length;
    for (let i = 0; i < 600; i += 1) h.activity.update(i * 16, 16);
    assert.equal(h.events.length, readyEvents);
    const id = h.latestReel()!.id;
    h.activity.fishingReelInput(id, { type: "hold", held: true });
    h.activity.fishingReelInput(id, { type: "pause", paused: true });
    const pausedEvents = h.events.length;
    for (let i = 0; i < 600; i += 1) h.activity.update(i * 16, 16);
    assert.equal(h.events.length, pausedEvents);
    assert.equal(h.latestReel()?.progress, REELING_RULES.initialProgress);
});

test("fishing feedback: only deliberate holds run one recorded reel/roll loop; release, pause and let-go stop it immediately", () => {
    const h = activityHarness(); h.castAndAnswer(correct);
    assert.equal(h.sounds.includes("reeling:start"), false, "no reel noise during answer feedback or DOM exit");
    h.closeQuestion(); const id = h.latestReel()!.id;
    assert.equal(h.sounds.includes("reeling:start"), false, "preparation is silent");
    for (let i = 0; i < 30; i += 1) { h.activity.fishingReelInput(id, { type: "hold", held: true }); h.activity.update(i * 16, 16); }
    assert.equal(h.sounds.filter(s => s === "reeling:start").length, 1);
    assert.equal(h.poses.filter(s => s === "roll").length, 1, "do not restart native frames every update/input");
    h.activity.fishingReelInput(id, { type: "hold", held: false });
    assert.equal(h.sounds.filter(s => s === "reeling:stop").length, 1); assert.equal(h.poses.at(-1), "hooked");
    h.activity.fishingReelInput(id, { type: "hold", held: true });
    h.activity.fishingReelInput(id, { type: "pause", paused: true });
    assert.equal(h.sounds.filter(s => s === "reeling:stop").length, 2);
    h.activity.fishingReelInput(id, { type: "hold", held: true });
    h.activity.fishingReelInput("stale-id", { type: "hold", held: true });
    h.activity.fishingReelInput(id, { type: "pause", paused: false });
    assert.equal(h.sounds.filter(s => s === "reeling:start").length, 2, "unpausing never restarts a stale hold");
    h.activity.fishingReelInput(id, { type: "hold", held: true });
    h.activity.fishingReelInput(id, { type: "let-go" });
    assert.equal(h.sounds.filter(s => s === "reeling:start").length, 3);
    assert.equal(h.sounds.filter(s => s === "reeling:stop").length, 3);
    h.advance(4000);
    const event = h.events.find(e => e.type === "complete"); assert.ok(event?.type === "complete");
    assert.equal(event.summary.correct, 1); assert.deepEqual(event.summary.fishing, { caught: 0, escaped: 1 });
});

test("fishing feedback: the held recording follows actual zone tracking without restarting the voice or native pose", () => {
    const h = activityHarness(); h.castAndAnswer(correct); h.closeQuestion(); const id = h.latestReel()!.id;
    assert.ok(h.sounds.includes("prepareReeling"));
    h.activity.fishingReelInput(id, { type: "hold", held: true });
    assert.equal(h.sounds.at(-1), "reeling:smooth");
    for (let i = 0; i < 40 && h.latestReel()?.tracking; i++) h.activity.update(i * 100, 100);
    assert.equal(h.latestReel()?.tracking, false); assert.equal(h.sounds.at(-1), "reeling:tense");
    assert.equal(h.sounds.filter(sound => sound === "reeling:start").length, 1);
    assert.equal(h.poses.filter(pose => pose === "roll").length, 1);
    h.activity.fishingReelInput(id, { type: "pause", paused: true });
    const stopped = h.sounds.length; h.activity.update(0, 1000);
    assert.equal(h.sounds.length, stopped); assert.equal(h.sounds.at(-1), "reeling:stop");
});

test("fishing feedback: success and natural failure stop all reeling audio before outcome cues, with no overlapping holds", () => {
    for (const win of [true, false]) {
        const h = activityHarness(); h.castAndAnswer(correct); h.closeQuestion();
        if (win) h.win();
        else {
            h.activity.fishingReelInput(h.latestReel()!.id, { type: "hold", held: true });
            for (let i = 0; i < 250 && h.latestReel(); i += 1) {
                const state = h.latestReel()!;
                hybridInput(state, input => h.activity.fishingReelInput(state.id, input), { track: false, winClash: false });
                h.activity.update(i * 100, 100);
            }
        }
        h.advance(4000);
        let active = 0;
        for (const sound of h.sounds) {
            if (sound === "reeling:start") active += 1;
            if (sound === "reeling:stop") active -= 1;
            assert.ok(active === 0 || active === 1, "never stack a voice per frame/duplicate hold");
            if (sound === "fishLeap" || sound === "escape") assert.equal(active, 0);
        }
        assert.equal(active, 0);
        const event = h.events.find(e => e.type === "complete"); assert.ok(event?.type === "complete");
        assert.equal(event.summary.correct, 1); assert.equal(event.summary.fishing?.caught, Number(win));
    }
});

test("fishing feedback: restart and travel/destroy cancel owned sound, and stale releases cannot silence a new challenge", () => {
    const h = activityHarness(); h.castAndAnswer(correct); h.closeQuestion();
    const old = h.latestReel()!.id; h.activity.fishingReelInput(old, { type: "hold", held: true });
    h.activity.restart(); assert.equal(h.sounds.filter(s => s === "reeling:stop").length, 1);
    h.activity.handlePrimaryAction(); h.advance(3000); h.activity.answer(correct); h.advance(2200); h.closeQuestion();
    const current = h.latestReel()!.id; h.activity.fishingReelInput(current, { type: "hold", held: true });
    h.activity.fishingReelInput(old, { type: "hold", held: false });
    assert.equal(h.sounds.filter(s => s === "reeling:stop").length, 1);
    h.activity.destroy(); h.activity.destroy();
    assert.equal(h.sounds.filter(s => s === "reeling:start").length, 2);
    assert.equal(h.sounds.filter(s => s === "reeling:stop").length, 2);
    h.activity.fishingReelInput(current, { type: "hold", held: true }); h.advance(10000);
    assert.equal(h.sounds.filter(s => s === "reeling:start").length, 2);
});

test("fishing intensity feedback: one water response per surge, tense recordings even in-zone, no extra effects on re-hold or unpause", () => {
    const h = activityHarness(); h.castAndAnswer(correct); h.closeQuestion();
    let state = h.latestReel()!;
    for (let i = 0; i < 120 && state.fight !== "surge"; i++) {
        h.activity.fishingReelInput(state.id, { type: "hold", held: state.fish >= state.zone });
        h.activity.update(i * 16, 1000 / 60); state = h.latestReel()!;
    }
    assert.equal(state.fight, "surge"); assert.equal(state.tracking, true);
    const surgeRipples = () => h.water.filter(e => e.kind === "ripple" && e.args[2] === 10 && e.args[3] === 450).length;
    const surgeSplashes = () => h.water.filter(e => e.kind === "splash" && e.args[2] === 2 && e.args[3] === 6).length;
    assert.equal(surgeRipples(), 1); assert.equal(surgeSplashes(), 1);
    h.activity.fishingReelInput(state.id, { type: "hold", held: true });
    assert.equal(h.sounds.at(-1), "reeling:tense", "the original tense recording reinforces the surge, not just a missed zone");
    for (const held of [false, true, false, true]) h.activity.fishingReelInput(state.id, { type: "hold", held });
    h.activity.fishingReelInput(state.id, { type: "pause", paused: true });
    h.activity.update(0, 60000);
    h.activity.fishingReelInput(state.id, { type: "pause", paused: false });
    h.activity.fishingReelInput(state.id, { type: "hold", held: true });
    for (let i = 0; i < 10; i++) h.activity.update(i * 8, 1000 / 120);
    assert.equal(surgeRipples(), 1); assert.equal(surgeSplashes(), 1, "do not spawn effects per frame or restart the same surge");
    h.activity.destroy(); const count = h.water.length; h.activity.update(0, 100); h.advance(10000);
    assert.equal(h.water.length, count, "travel cancels old feedback");
});

test("fishing intensity feedback: a resumed pending fight has no made-up splash at the dry-land spawn", () => {
    const session = new FishingSession(single); session.answer(correct);
    const h = activityHarness(session.snapshot()); h.activity.create();
    let state = h.latestReel()!;
    for (let i = 0; i < 120 && state.fight !== "surge"; i++) {
        h.activity.fishingReelInput(state.id, { type: "hold", held: state.fish >= state.zone });
        h.activity.update(i * 16, 1000 / 60); state = h.latestReel()!;
    }
    assert.equal(state.fight, "surge"); assert.equal(h.water.length, 0);
    h.activity.destroy();
});

test("fishing intensity feedback: reduced motion suppresses extra surge splashes, not game state or real reel audio", () => {
    const h = activityHarness(undefined, true); h.castAndAnswer(correct); h.closeQuestion();
    let state = h.latestReel()!;
    for (let i = 0; i < 120 && state.fight !== "surge"; i++) {
        h.activity.fishingReelInput(state.id, { type: "hold", held: state.fish >= state.zone });
        h.activity.update(i * 16, 1000 / 60); state = h.latestReel()!;
    }
    assert.equal(state.fight, "surge");
    assert.equal(h.water.filter(e => e.kind === "splash" && e.args[2] === 2).length, 0);
    assert.equal(h.water.filter(e => e.kind === "ripple" && e.args[2] === 10).length, 0);
    h.activity.fishingReelInput(state.id, { type: "hold", held: true });
    assert.equal(h.sounds.at(-1), "reeling:tense");
    h.win(); h.advance(4000);
    const event = h.events.find(e => e.type === "complete"); assert.ok(event?.type === "complete");
    assert.equal(event.summary.correct, 1); assert.equal(event.summary.fishing?.caught, 1);
});


test("hybrid activity: clash preparation is untimed and silent; repeated taps own one original tense reel/pose", () => {
    const h = activityHarness(); h.castAndAnswer(correct); h.closeQuestion();
    for (let i = 0; i < 300 && h.latestReel()?.clash.phase !== "ready"; i++) {
        const state = h.latestReel()!;
        hybridInput(state, input => h.activity.fishingReelInput(state.id, input)); h.activity.update(i * 16, 1000 / 60);
    }
    const ready = h.latestReel()!; assert.equal(ready.clash.phase, "ready");
    assert.equal(h.sounds.filter(s => s === "reeling:start").length, h.sounds.filter(s => s === "reeling:stop").length);
    const published = h.events.length;
    for (let i = 0; i < 600; i++) h.activity.update(i * 100, 100);
    assert.equal(h.events.length, published, "don't publish 30 times/second while reading the new action");
    assert.deepEqual(h.latestReel(), ready);
    const starts = h.sounds.filter(s => s === "reeling:start").length, rolls = h.poses.filter(s => s === "roll").length;
    const ripples = () => h.water.filter(e => e.kind === "ripple" && e.args[2] === 10).length;
    const beforeWater = ripples();
    h.activity.fishingReelInput(ready.id, { type: "tap" });
    assert.equal(h.latestReel()?.clash.phase, "active"); assert.equal(h.sounds.at(-1), "reeling:tense");
    for (let i = 0; i < 30 && h.latestReel()?.clash.phase === "active"; i++) {
        h.activity.update(i * 100, 100);
        if (i % 3 === 2) h.activity.fishingReelInput(ready.id, { type: "tap" });
    }
    assert.equal(h.sounds.filter(s => s === "reeling:start").length, starts + 1);
    assert.equal(h.poses.filter(s => s === "roll").length, rolls + 1);
    assert.equal(ripples(), beforeWater + 1, "one water response per clash, never per mash");
    assert.equal(h.latestReel()?.clash.result, "won"); assert.equal(h.sounds.at(-1), "reeling:stop");
    assert.equal(h.activity.snapshot().quiz.answers.length, 1); assert.equal(h.activity.snapshot().fishing?.pendingQuestionIndex, 0);
});

test("hybrid activity: losing duels resolves one fish, not three academic misses or repeated questions", () => {
    const h = activityHarness(); h.castAndAnswer(correct); h.closeQuestion();
    for (let i = 0; i < 2000 && h.latestReel(); i++) {
        const state = h.latestReel()!;
        hybridInput(state, input => h.activity.fishingReelInput(state.id, input), { winClash: false });
        h.activity.update(i * 16, 1000 / 60); h.advance(1000 / 60);
    }
    h.advance(4000);
    const complete = h.events.find(e => e.type === "complete"); assert.ok(complete?.type === "complete");
    assert.equal(complete.summary.correct, 1); assert.equal(complete.summary.incorrect, 0);
    assert.deepEqual(complete.summary.fishing, { caught: 0, escaped: 1 });
    assert.equal(complete.summary.records.length, 1); assert.equal(h.effects.includes("+1"), false);
    assert.equal(h.events.filter(e => e.type === "question").length, 1);
    assert.equal(h.activity.snapshot().fishing?.outcomes.length, 1);
});

test("hybrid activity: saved pending clashes resume fresh without regrading or persisting transient power/time", () => {
    const h = activityHarness(); h.castAndAnswer(correct); h.closeQuestion();
    for (let i = 0; i < 300 && h.latestReel()?.clash.phase !== "ready"; i++) {
        const state = h.latestReel()!; hybridInput(state, input => h.activity.fishingReelInput(state.id, input)); h.activity.update(i * 16, 1000 / 60);
    }
    const old = h.latestReel()!.id; h.activity.fishingReelInput(old, { type: "tap" }); h.activity.update(0, 100);
    const saved = h.activity.snapshot(); assert.ok(!JSON.stringify(saved).includes("clash"));
    h.activity.destroy(); const soundCount = h.sounds.length;
    h.activity.fishingReelInput(old, { type: "tap" }); h.activity.fishingReelInput(old, { type: "clash-assist", enabled: true });
    h.activity.update(0, 60000); h.advance(10000); assert.equal(h.sounds.length, soundCount);
    const resumed = activityHarness(saved); resumed.activity.create();
    assert.equal(resumed.latestReel()?.stage, "ready"); assert.equal(resumed.latestReel()?.clash.round, 0);
    assert.equal(resumed.latestReel()?.clash.outcomes.length, 0); assert.equal(resumed.activity.snapshot().quiz.answers.length, 1);
    assert.equal(resumed.events.some(e => e.type === "question"), false);
    resumed.win(); resumed.advance(4000);
    const complete = resumed.events.find(e => e.type === "complete"); assert.ok(complete?.type === "complete");
    assert.equal(complete.summary.correct, 1); assert.deepEqual(complete.summary.fishing, { caught: 1, escaped: 0 });
    assert.equal(resumed.effects.filter(e => e === "+1").length, 1);
});
