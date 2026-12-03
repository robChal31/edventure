import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CricketChase, CRICKET_CHASE_RULES as rules } from "../src/game/activities/catching-bugs/cricket-chase";
import { cricketFlipX } from "../src/game/activities/catching-bugs/cricket-motion";
import { CatchingBugsSession } from "../src/game/activities/catching-bugs/catching-bugs-session";
import { sanitizeCricketCatchSummary } from "../src/quiz/cricket-progress";
import { sanitizeProgress } from "../src/quiz/progress";
import { sanitizeCheckpoint } from "../src/lms/repositories/checkpoint-repository";
import { equipmentState } from "../src/game/equipment/equipment";
import CricketChasePanel from "../src/components/student/cricket-chase-panel";
import ResultsScreen from "../src/components/student/results-screen";
import { hasTranslation, translate } from "../src/i18n/translate";
import { getActivity } from "../src/quiz/activities";
import type { PlayableQuiz } from "../src/quiz/types";
import { cricketHarness, cricketQuiz, cricketCorrect, cricketWrong } from "./helpers/cricket-harness";

const field = { x: 180, y: 80, width: 248, height: 224 }, origin = { x: 300, y: 180 }, player = { x: 280, y: 180 };
const correct = { type: "true_false" as const, value: true }, wrong = { type: "true_false" as const, value: false };
const quiz = (count = 1, mode: PlayableQuiz["mode"] = "assessment"): PlayableQuiz => ({ id: "chase-test", name: "Any subject", activityId: "catching_bugs", mode,
    questions: Array.from({ length: count }, (_, i) => ({ id: `q${i}`, text: `Question ${i}`, type: "true_false", correctAnswer: true })) });
function toTime(model: CricketChase, ms: number, feet = player, frame = 20): void {
    for (let i = 0; model.snapshot().elapsedMs < ms - 1e-6; i++) {
        assert.ok(i < 10000, "bounded advancement"); model.update(Math.min(frame, ms - model.snapshot().elapsedMs), feet);
    }
}
function make() { return new CricketChase("test", 0, field, origin, () => true, "quiz:0"); }

test("cricket chase: untimed explicit start, harmless ready sweeps and defensive snapshots", () => {
    const model = make();
    for (let i = 0; i < 1000; i++) model.update(100, player);
    model.input({ type: "sweep" }, player);
    assert.equal(model.snapshot().stage, "ready"); assert.equal(model.snapshot().elapsedMs, 0); assert.equal(model.snapshot().attempts, 0);
    const snapshot = model.snapshot(); snapshot.position.x = 0; assert.equal(model.snapshot().position.x, origin.x);
    model.input({ type: "start" }, player); const started = model.snapshot();
    assert.equal(started.stage, "count-in"); assert.equal(started.pose, "crouching"); assert.ok(started.destination);
    started.destination.x = 0; assert.notEqual(model.snapshot().destination!.x, 0);
    model.input({ type: "sweep" }, player); assert.equal(model.snapshot().attempts, 0);
});

for (const fps of [10, 30, 60, 120]) test(`cricket chase: three announced short jumps and a bounded seven-second round at ${fps}fps`, () => {
    const model = make(), twin = make(); model.input({ type: "start" }, player); twin.input({ type: "start" }, player);
    assert.deepEqual(model.snapshot().destination, twin.snapshot().destination);
    for (let i = 0; i < rules.hopAt.length; i++) {
        toTime(model, rules.hopAt[i] + 10, player, 1000 / fps); assert.equal(model.snapshot().pose, "hopping");
        toTime(model, rules.hopAt[i] + rules.hopMs + 1, player, 1000 / fps); assert.equal(model.snapshot().pose, "resting");
        const p = model.snapshot().position; assert.ok(p.x >= field.x + 12 && p.x <= field.x + field.width - 12); assert.ok(p.y >= field.y + 12 && p.y <= field.y + field.height - 12);
    }
    toTime(model, rules.durationMs, player, 1000 / fps);
    assert.equal(model.snapshot().stage, "complete"); assert.equal(model.snapshot().result, "escaped"); assert.equal(model.snapshot().elapsedMs, 7000);
    const events = model.drainEvents(); for (const type of ["warning", "hop", "land"]) assert.equal(events.filter(event => event.type === type).length, 3);
    assert.equal(events.filter(event => event.type === "finish").length, 1);
    model.input({ type: "skip" }, player); model.input({ type: "sweep" }, player); model.update(100, player); assert.deepEqual(model.drainEvents(), []);
});

test("cricket chase: no airborne catch or auto-repeat; a missed sweep recovers and a landed cricket can be caught once", () => {
    const model = make(); model.input({ type: "start" }, player); toTime(model, rules.hopAt[0] + 50);
    const airborne = model.snapshot().position; model.input({ type: "sweep" }, airborne);
    assert.equal(model.snapshot().result, null); assert.equal(model.snapshot().feedback?.kind, "airborne"); assert.equal(model.snapshot().attempts, 1);
    for (let i = 0; i < 50; i++) model.input({ type: "sweep" }, airborne);
    assert.equal(model.snapshot().attempts, 1);
    toTime(model, 1500); const landed = model.snapshot().position;
    model.update(1, landed); assert.equal(model.snapshot().canCatch, true);
    model.input({ type: "sweep" }, landed); assert.equal(model.snapshot().result, "caught"); assert.equal(model.snapshot().attempts, 2);
    const snapshot = model.snapshot(); snapshot.feedback!.kind = "miss"; assert.equal(model.snapshot().feedback!.kind, "caught");
    model.input({ type: "sweep" }, landed); assert.equal(model.snapshot().attempts, 2);
});

test("cricket chase: distance and ground pose, not a DOM click or a near miss, decide a capture", () => {
    const model = make(); model.input({ type: "start" }, player); toTime(model, 1500);
    const p = model.snapshot().position;
    model.input({ type: "sweep" }, { x: p.x + rules.reach + 0.1, y: p.y });
    assert.equal(model.snapshot().feedback?.kind, "closer"); assert.equal(model.snapshot().result, null);
    toTime(model, 1500 + rules.cooldownMs, p); model.input({ type: "sweep" }, { x: p.x + rules.reach, y: p.y });
    assert.equal(model.snapshot().result, "caught", "inclusive reach boundary");
});

test("cricket chase: easy catch shortens jumps and widens reach without changing duration", () => {
    const model = make(), easy = make(); easy.input({ type: "easy", enabled: true }, player);
    model.input({ type: "start" }, player); easy.input({ type: "start" }, player);
    assert.ok(Math.hypot(easy.snapshot().destination!.x - origin.x, easy.snapshot().destination!.y - origin.y) < Math.hypot(model.snapshot().destination!.x - origin.x, model.snapshot().destination!.y - origin.y));
    toTime(easy, 1500); const p = easy.snapshot().position;
    easy.input({ type: "sweep" }, { x: p.x + rules.easyReach, y: p.y }); assert.equal(easy.snapshot().result, "caught");
});

test("cricket chase: a telegraphed destination never changes when the player moves mid-jump", () => {
    const model = make(); model.input({ type: "start" }, player); const landing = model.snapshot().destination;
    for (let i = 0; i < 10; i++) model.update(100, { x: i % 2 ? 100 : 500, y: i % 2 ? 300 : 80 });
    assert.deepEqual(model.snapshot().destination, landing);
    toTime(model, 1300, { x: 500, y: 300 }); assert.deepEqual(model.snapshot().position, landing);
});

test("cricket chase: path samples reject obstacles and field edges; a trapped cricket never teleports", () => {
    const safe = (p: { x: number; y: number }) => p.x < 325 && !(p.x > 250 && p.x < 270 && p.y > 140 && p.y < 220);
    const model = new CricketChase("safe", 0, field, origin, safe); model.input({ type: "start" }, player);
    for (let i = 0; i < 70; i++) { const s = model.update(100, player); assert.ok(safe(s.position)); }
    const trapped = new CricketChase("trapped", 0, field, origin, () => false); trapped.input({ type: "start" }, player);
    toTime(trapped, 7000); assert.deepEqual(trapped.snapshot().position, origin); assert.equal(trapped.snapshot().result, "escaped");
});

test("cricket chase: pause freezes input, positions, cooldown and events; invalid/huge deltas cannot catch up", () => {
    const model = make(); model.input({ type: "start" }, player); toTime(model, 900); model.drainEvents();
    model.input({ type: "pause", paused: true }, player); const frozen = model.snapshot();
    for (let i = 0; i < 100; i++) { model.update(100, origin); model.input({ type: "sweep" }, origin); }
    model.input({ type: "easy", enabled: true }, origin); model.input({ type: "skip" }, origin);
    assert.deepEqual(model.snapshot(), frozen); assert.deepEqual(model.drainEvents(), []);
    model.input({ type: "pause", paused: false }, player);
    for (const delta of [0, -1, NaN, Infinity]) model.update(delta, player); assert.equal(model.snapshot().elapsedMs, 900);
    model.update(60000, player); assert.equal(model.snapshot().elapsedMs, 1000);
});

for (const started of [false, true]) test(`cricket chase: skip ${started ? "mid-round" : "before starting"} is final and input-scoped`, () => {
    const model = make(); if (started) { model.input({ type: "start" }, player); toTime(model, 1700); }
    model.input({ type: "skip" }, player); const final = model.snapshot();
    assert.equal(final.stage, "complete"); assert.equal(final.result, "skipped");
    model.input({ type: "start" }, player); model.input({ type: "sweep" }, player); model.update(100, player); assert.deepEqual(model.snapshot(), final);
});

test("cricket session: physical escape/skip is not an academic miss, retry or score gate", () => {
    const session = new CatchingBugsSession(quiz(3, "practice"));
    assert.equal(session.answer(2, wrong)?.retryable, true); assert.equal(session.misses, 1);
    assert.equal(session.answer(2, correct)?.correct, true); const academic = session.snapshot().quiz;
    assert.equal(session.pendingQuestionIndex, 2); assert.equal(session.answer(0, correct), null);
    assert.equal(session.resolveCatch(false), true); assert.equal(session.resolveCatch(true), false);
    assert.deepEqual(session.snapshot().quiz, academic); assert.equal(session.misses, 1);
    for (const index of [0, 1]) { session.answer(index, correct); session.resolveCatch(index === 0); }
    assert.equal(session.isComplete, true); assert.equal(session.summary().correct, 3); assert.equal(session.summary().misses, 1);
    assert.deepEqual(session.summary().bugs, { caught: 1, escaped: 2 });
});

test("cricket checkpoint: a final correct pending chase resumes ready without losing the grade or completing early", () => {
    const source = new CatchingBugsSession(quiz()); source.answer(0, correct);
    const progress = source.snapshot(); assert.equal(source.quiz.isComplete, true); assert.equal(source.isComplete, false);
    assert.equal(JSON.stringify(progress).includes("elapsedMs"), false);
    const saved = sanitizeCheckpoint({ version: 1, studentId: "test", runId: "pending", startedAt: "2026-10-23T00:00:00Z", savedAt: "2026-10-23T00:00:01Z", quiz: quiz(), progress }); assert.ok(saved);
    const restored = new CatchingBugsSession(saved.quiz, 5, saved.progress);
    assert.equal(restored.pendingQuestionIndex, 0); assert.deepEqual(restored.questionIndices, [0]); assert.equal(restored.isComplete, false);
    assert.equal(restored.answer(0, wrong), null); restored.resolveCatch(false); assert.equal(restored.isComplete, true);
    assert.equal(restored.summary().correct, 1); assert.deepEqual(restored.summary().bugs, { caught: 0, escaped: 1 });
});

test("cricket checkpoints: legacy catches survive; malformed, duplicate and forged catch ledgers are rejected", () => {
    const source = new CatchingBugsSession(quiz(2)); source.answer(0, wrong); source.answer(1, correct); source.resolveCatch(false);
    const legacy = new CatchingBugsSession(quiz(2), 5, { quiz: source.snapshot().quiz, misses: 1 });
    assert.deepEqual(legacy.summary().bugs, { caught: 1, escaped: 1 });
    const base = new CatchingBugsSession(quiz()); base.answer(0, wrong); const progress = base.snapshot();
    for (const bugs of [
        { version: 2, outcomes: [], pendingQuestionIndex: null }, { version: 1, outcomes: [], pendingQuestionIndex: null },
        { version: 1, outcomes: [{ questionIndex: 0, caught: true }], pendingQuestionIndex: null },
        { version: 1, outcomes: [], pendingQuestionIndex: 0 },
        { version: 1, outcomes: [{ questionIndex: 0, caught: false }, { questionIndex: 0, caught: false }], pendingQuestionIndex: null },
        { version: 1, outcomes: [{ questionIndex: 7, caught: false }], pendingQuestionIndex: null },
    ]) assert.equal(sanitizeProgress({ ...progress, bugs }, quiz().questions), null);
    assert.deepEqual(sanitizeCricketCatchSummary({ caught: 1, escaped: 2 }, 3, 2), { caught: 1, escaped: 2 });
    for (const bugs of [{ caught: 3, escaped: 0 }, { caught: -1, escaped: 4 }, { caught: 0.5, escaped: 2.5 }, { caught: 1, escaped: 1 }]) assert.equal(sanitizeCricketCatchSummary(bugs, 3, 2), null);
});

test("cricket equipment: only the net can act during a chase; movement does not unlock tool switching", () => {
    const context = { phase: "chasing", overlayOpen: false, travelling: false, playerBusy: false, playerLocked: false };
    assert.deepEqual(equipmentState("net", context), { equipped: "net", locked: true, actionEnabled: true });
    for (const patch of [{ overlayOpen: true }, { travelling: true }, { playerLocked: true }, { playerBusy: true }]) assert.equal(equipmentState("net", { ...context, ...patch }).actionEnabled, false);
    assert.equal(equipmentState("axe", context).actionEnabled, false); assert.equal(equipmentState("rod", context).actionEnabled, false);
    const scene = readFileSync("src/game/scenes/game-scene.ts", "utf8"); assert.ok(scene.includes('if (this.#phase !== "chasing") this.#controls.reset()'));
});

test("cricket HUD: localized ready instructions, easy/skip and suspended accessibility without a fake arena", () => {
    const state = make().snapshot(), props = { state, controller: null, suspended: false, onPause() {} };
    const html = renderToStaticMarkup(createElement(CricketChasePanel, props));
    for (const copy of ["CRICKET CHASE", "START CHASE", "Easy catch", "Skip chase", "Just for fun. Your correct answer is already saved."]) {
        assert.ok(hasTranslation(copy), copy); assert.ok(html.includes(translate("id", copy)), copy);
    }
    assert.ok(html.includes('role="status"')); assert.ok(html.includes('data-chase-action="start"')); assert.ok(html.includes('aria-pressed="false"'));
    const paused = renderToStaticMarkup(createElement(CricketChasePanel, { ...props, suspended: true })); assert.ok(paused.includes('inert=""')); assert.ok(paused.includes('aria-hidden="true"'));
    const activity = getActivity("catching_bugs");
    for (const copy of [activity.quickInstruction, activity.tagline, ...activity.guide.steps, ...activity.guide.controls.flat(), ...Object.values(activity.copy.status)]) if (/[A-Za-z]{2}/.test(copy)) assert.ok(hasTranslation(copy), copy);
    const src = readFileSync("src/components/student/cricket-chase-panel.tsx", "utf8");
    for (const guard of ["event.repeat", "event.isComposing", "document.hidden", "document.hasFocus()", "removeEventListener"]) assert.ok(src.includes(guard), guard);
});

test("cricket results: a 100% academic score can honestly have zero physical catches and no extra misses", () => {
    const session = new CatchingBugsSession(quiz(2));
    for (const index of [0, 1]) { session.answer(index, correct); session.resolveCatch(false); }
    const html = renderToStaticMarkup(createElement(ResultsScreen, { summary: session.summary(), primary: { label: "Play", onClick() {} }, secondary: { label: "Continue", onClick() {} } }));
    assert.ok(html.includes('100%')); assert.ok(html.includes(translate("id", "Crickets let go: {count}. Chases never change your academic score or add practice misses.", { count: 2 })));
    assert.equal(session.misses, 0); assert.equal(session.summary().records.length, 2); assert.equal(session.summary().correct, 2);
});

test("cricket audio: one initial net whoosh starts with the accepted animation, before the question (never on repeated/invalid actions)", () => {
    const h = cricketHarness(), target = h.bug();
    h.feet(0, 0); h.activity.handlePrimaryAction(); assert.equal(h.sounds.length, 0);
    h.feet(target.x - 20, target.y); h.activity.setSuspended(true); h.activity.handlePrimaryAction(); assert.equal(h.sounds.length, 0);
    h.activity.setSuspended(false); h.activity.handlePrimaryAction();
    assert.equal(h.phase(), "netting"); assert.deepEqual(h.sounds.map(s => s.kind), ["netSweep"]);
    assert.equal(h.events.some(e => e.type === "question"), false);
    for (let i = 0; i < 10; i++) h.activity.handlePrimaryAction();
    assert.equal(h.sounds.length, 1); h.advance(700); assert.equal(h.phase(), "answering");
    assert.equal(h.sounds.length, 1); assert.equal(h.activity.snapshot().quiz.answers.length, 0);
    h.activity.handlePrimaryAction(); assert.equal(h.sounds.length, 1);
    const stale = cricketHarness(); stale.feet(stale.bug().x - 20, stale.bug().y);
    const prepared = stale.activity.preparePrimaryAction(); stale.bug().destroy(); prepared.execute(); assert.equal(stale.sounds.length, 0);
    stale.activity.destroy(); prepared.execute(); assert.equal(stale.sounds.length, 0);
});

test("cricket audio: pausing the first swing cancels the voice; resume continues animation without replaying old sound", () => {
    const h = cricketHarness(); h.feet(h.bug().x - 20, h.bug().y); h.activity.handlePrimaryAction(); h.advance(40);
    h.activity.setSuspended(true); assert.ok(h.sounds.every(s => s.stopped)); h.advance(30000); assert.equal(h.phase(), "netting");
    h.activity.setSuspended(false); h.advance(700); assert.equal(h.phase(), "answering"); assert.equal(h.sounds.length, 1);
});

for (const end of ["restart", "destroy"] as const) test(`cricket audio: ${end} during the initial swing stops its sound and cancels the old question`, () => {
    const h = cricketHarness(); h.feet(h.bug().x - 20, h.bug().y); h.activity.handlePrimaryAction(); h.advance(40);
    h.activity[end](); assert.ok(h.sounds.every(s => s.stopped)); h.advance(3000);
    assert.equal(h.events.some(e => e.type === "question"), false); assert.equal(h.sounds.length, 1);
});

test("cricket audio: chase misses use one extra sweep; capture keeps its own whoosh without doubling", () => {
    const h = cricketHarness(); h.begin(); h.submit(); h.close(); h.send({ type: "start" }); h.advance(900);
    h.feet(190, 290); h.activity.handlePrimaryAction(); h.activity.handlePrimaryAction();
    assert.equal(h.sounds.filter(s => s.kind === "netSweep").length, 2, "initial swing plus one accepted chase sweep");
    h.advance(650); const p = h.chase()!.position; h.feet(p.x - 15, p.y); h.advance(20); h.activity.handlePrimaryAction();
    assert.equal(h.chase()?.result, "caught"); assert.equal(h.sounds.filter(s => s.kind === "capture").length, 1);
    assert.equal(h.sounds.filter(s => s.kind === "netSweep").length, 2, "capture already includes a whoosh");
});

test("cricket activity: reading and ready have no timer; the exact DOM-close receipt unlocks a chase", () => {
    const h = cricketHarness(), original = h.bug(); h.begin(); h.advance(60000);
    assert.equal(h.phase(), "answering"); assert.equal(h.chase(), null); h.submit(); h.advance(60000);
    assert.equal(h.phase(), "closing-question"); assert.equal(h.chase(), null);
    h.activity.questionClosed(-1); assert.equal(h.chase(), null); h.close(); assert.equal(h.chase()?.stage, "ready");
    assert.equal(h.bug(), original); h.advance(30000); assert.equal(h.chase()?.elapsedMs, 0); assert.equal(h.player.locked, true);
});

test("cricket activity: one original target moves, a real net capture awards one popup, and no second answer is recorded", () => {
    const h = cricketHarness({ quiz: cricketQuiz(2) }); h.begin(); h.submit(); h.close(); const target = h.bug(), other = h.bug(1), still = { x: other.x, y: other.y };
    h.send({ type: "start" }); h.advance(1500); const p = h.chase()!.position; h.feet(p.x - 20, p.y); h.advance(20);
    assert.equal(h.chase()?.canCatch, true); assert.equal(h.player.locked, false); assert.notEqual(target.getData("chaseHops"), undefined);
    assert.deepEqual({ x: other.x, y: other.y }, still); h.activity.handlePrimaryAction();
    assert.equal(h.chase()?.result, "caught"); assert.equal(h.phase(), "catching"); assert.equal(target.active, true, "the same sprite flies into the net");
    assert.equal(h.objects.filter(o => o.name === "capture-plus-one").length, 1);
    h.send({ type: "skip" }); h.activity.handlePrimaryAction(); h.advance(2000);
    assert.equal(target.active, false); assert.equal(h.phase(), "idle"); assert.equal(h.activity.snapshot().quiz.answers.length, 1);
    assert.deepEqual(h.activity.snapshot().bugs?.outcomes, [{ questionIndex: 0, caught: true }]); assert.equal(h.activity.snapshot().misses, 0);
});

for (const skip of [false, true]) test(`cricket activity: ${skip ? "skipping" : "timing out"} never adds a practice miss or traps a final correct answer`, () => {
    const h = cricketHarness({ quiz: cricketQuiz(1, "practice") }); h.begin(); h.submit(); h.close(); const academic = h.activity.snapshot().quiz;
    if (skip) h.send({ type: "skip" }); else { h.send({ type: "start" }); h.advance(7200); }
    assert.equal(h.objects.some(o => o.name === "capture-plus-one"), false); h.advance(2000);
    assert.deepEqual(h.activity.snapshot().quiz, academic); assert.equal(h.activity.snapshot().misses, 0); assert.equal(h.phase(), "complete");
    const final = h.events.filter(e => e.type === "complete"); assert.equal(final.length, 1); assert.ok(final[0].type === "complete");
    assert.equal(final[0].summary.correct, 1); assert.deepEqual(final[0].summary.bugs, { caught: 0, escaped: 1 });
});

test("cricket activity: menu/blur pause freezes a missed net sweep, owned clocks/tweens/voices and player animation", () => {
    const h = cricketHarness(); h.begin(); h.submit(); h.close(); h.send({ type: "start" }); h.advance(900);
    h.feet(190, 290); h.activity.handlePrimaryAction(); h.advance(100);
    const net = h.objects.findLast(o => o.name === "cricket-catching-net" && o.active); assert.ok(net); assert.equal(h.player.visible, false);
    h.activity.setSuspended(true); const frozen = h.chase(), p = { x: h.bug().x, y: h.bug().y }, netDuration = net.duration;
    h.send({ type: "skip" }); h.advance(20000);
    assert.deepEqual(h.chase(), frozen); assert.deepEqual({ x: h.bug().x, y: h.bug().y }, p); assert.equal(net.duration, netDuration);
    assert.equal(net.paused, true); assert.equal(h.player.paused, true); assert.ok(h.sounds.every(s => s.stopped));
    h.activity.setSuspended(false); h.advance(700); assert.equal(net.active, false); assert.equal(h.player.visible, true); assert.equal(h.player.locked, false);
    h.send({ type: "skip" }); h.advance(3000); assert.equal(h.phase(), "complete");
});

test("cricket activity: pause also freezes feedback and capture flight/popup; one completion after resume", () => {
    const h = cricketHarness(); h.begin(); h.activity.answer(cricketCorrect); h.advance(100); h.activity.setSuspended(true); h.advance(20000);
    assert.equal(h.phase(), "answering"); assert.equal(h.chase(), null); h.activity.setSuspended(false); h.advance(3000); h.close();
    h.send({ type: "start" }); h.advance(1500); const p = h.chase()!.position; h.feet(p.x - 15, p.y); h.advance(20); h.activity.handlePrimaryAction(); h.advance(100);
    const original = h.bug(), position = { x: original.x, y: original.y };
    h.activity.setSuspended(true); h.advance(20000); assert.equal(h.phase(), "catching"); assert.deepEqual({ x: original.x, y: original.y }, position);
    assert.ok(h.objects.some(o => o.name === "capture-plus-one" && o.active)); h.activity.setSuspended(false); h.advance(2500);
    assert.equal(h.phase(), "complete"); assert.equal(h.events.filter(e => e.type === "complete").length, 1);
});

test("cricket facing: original art faces left; vertical / invalid travel preserves the previous facing", () => {
    for (const previous of [false, true]) {
        for (const dx of [-43.2, -1, -0.01]) assert.equal(cricketFlipX(dx, previous), false);
        for (const dx of [43.2, 1, 0.01]) assert.equal(cricketFlipX(dx, previous), true);
        for (const dx of [0, 1e-12, -1e-12, NaN, Infinity, -Infinity]) assert.equal(cricketFlipX(dx, previous), previous);
    }
});

for (const right of [false, true]) test(`cricket facing: wrong-answer escape turns ${right ? "right" : "left"} before the first movement and keeps that facing when stopped`, () => {
    const h = cricketHarness({ quiz: cricketQuiz(1, "practice"), random: () => 0.5 }), original = h.bug();
    h.begin(); h.submit(cricketWrong);
    h.feet(original.x + (right ? -20 : 20), original.y); original.setFlipX(!right);
    const start = { x: original.x, y: original.y }; h.close();
    assert.equal(original.flipX, right, "turn happens in the release callback, before the next render/update");
    assert.deepEqual({ x: original.x, y: original.y }, start, "turning never teleports the cricket");
    h.advance(100); assert.equal(original.x > start.x, right); assert.equal(original.flipX, right);
    h.advance(1500); assert.equal(h.bug(), original); assert.equal(original.flipX, right); assert.equal(h.phase(), "idle");
    assert.equal(h.activity.snapshot().misses, 1); assert.equal(h.activity.snapshot().quiz.answers.length, 0);
});

for (const right of [false, true]) test(`cricket facing: telegraphed chase turns ${right ? "right" : "left"} during crouch, before its first hop`, () => {
    const h = cricketHarness({ random: () => 0.5 }); h.begin(); h.submit(); h.close(); const original = h.bug(), start = { x: original.x, y: original.y };
    h.feet(original.x + (right ? -20 : 20), original.y); original.setFlipX(!right); h.send({ type: "start" }); h.advance(20);
    assert.equal(h.chase()?.pose, "crouching"); assert.equal(h.chase()!.destination!.x > start.x, right);
    assert.equal(original.flipX, right); assert.deepEqual({ x: original.x, y: original.y }, start);
    h.advance(1400); assert.equal(original.x > start.x, right); assert.equal(original.flipX, right);
});

test("cricket activity: wrong practice retry preserves identity; wrong assessment completes at zero without a chase", () => {
    const h = cricketHarness({ quiz: cricketQuiz(1, "practice") }), original = h.bug();
    for (let i = 0; i < 2; i++) { h.begin(); h.submit(cricketWrong); h.close(); h.advance(1500); assert.equal(h.phase(), "idle"); assert.equal(h.bug(), original); assert.equal(h.chase(), null); }
    h.begin(); h.submit(); h.close(); h.send({ type: "skip" }); h.advance(3000);
    assert.equal(h.activity.snapshot().misses, 2); assert.equal(h.activity.snapshot().quiz.answers.length, 1);
    const zero = cricketHarness(); zero.begin(); zero.submit(cricketWrong); zero.close(); zero.advance(2000); assert.equal(zero.chase(), null);
    assert.equal(zero.phase(), "complete"); const completed = zero.events.find(e => e.type === "complete"); assert.ok(completed?.type === "complete"); assert.equal(completed.summary.correct, 0);
});

test("cricket activity: replay under a menu, stale receipts/IDs and travel destroy cannot revive old rewards", () => {
    const h = cricketHarness(); h.begin(); h.submit(); const receipt = h.close(), old = h.chase()!.id;
    h.send({ type: "start" }); h.advance(1000); h.activity.setSuspended(true); h.activity.restart();
    assert.equal(h.chase(), null); assert.equal(h.bug().paused, true); assert.equal(h.player.locked, true);
    h.activity.questionClosed(receipt); h.activity.cricketChaseInput(old, { type: "skip" }); h.activity.handlePrimaryAction(); h.advance(2000); assert.equal(h.phase(), "idle");
    h.activity.setSuspended(false); h.begin(); h.submit(); h.close(); assert.notEqual(h.chase()?.id, old);
    h.activity.cricketChaseInput(old, { type: "skip" }); assert.equal(h.chase()?.stage, "ready"); h.send({ type: "start" }); h.advance(1100);
    h.activity.destroy(); h.activity.destroy(); h.advance(15000); assert.equal(h.chase(), null); assert.ok(h.sounds.every(s => s.stopped));
    assert.ok(h.objects.filter(o => o.name.startsWith("cricket-") || o.name === "capture-plus-one").every(o => !o.active));
    assert.equal(h.events.some(e => e.type === "complete"), false);
});

test("cricket activity: a saved final pending chase restores ready on its original question, without a second question dialog", () => {
    const source = cricketHarness(); source.begin(); source.submit(); source.close(); source.send({ type: "start" }); source.advance(1600);
    const saved = source.activity.snapshot(), restored = cricketHarness({ progress: JSON.parse(JSON.stringify(saved)) });
    assert.equal(restored.chase()?.stage, "ready"); assert.equal(restored.chase()?.questionIndex, 0); assert.equal(restored.events.some(e => e.type === "question"), false);
    assert.deepEqual(restored.activity.snapshot(), saved); restored.send({ type: "skip" }); restored.advance(3000); assert.equal(restored.phase(), "complete");
});
