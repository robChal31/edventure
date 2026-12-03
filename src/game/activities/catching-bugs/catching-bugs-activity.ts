import Phaser from "phaser";
import { CORRECT_REVEAL_MS } from "@/quiz/reward-feedback";
import { describeCorrectAnswer } from "@/quiz/grading";
import type { AnswerValue } from "@/quiz/types";
import { ASSET_KEYS } from "@/game/common/assets";
import { sfx } from "@/game/common/audio/sfx";
import { DEPTH_CONFIG } from "@/game/config/depth-config";
import { WORLD_CONFIG } from "@/game/config/world-config";
import type { CatchingBugsPhase } from "@/game/game-options";
import type { PreparedAction } from "@/game/equipment/targeting";
import type { Activity, ActivityContext } from "../activity";
import { CRICKET_MOVE } from "./catching-bugs-assets";
import { CatchingBugsSession, type BugAnswerOutcome } from "./catching-bugs-session";
import { CapturePopups } from "../capture-popup";
import { CatchingNet } from "./catching-net";
import { QuestionCloseGate } from "./question-close-gate";
import { CricketChase, type CricketChaseInput } from "./cricket-chase";
import { CricketChaseEffects } from "./cricket-chase-effects";
import {
    CRICKET_RADIUS, CATCH_RANGE, cricketFlipX, moveCricket, nearestCricket, readCricketField, releaseCricket, spawnCrickets,
    type CricketField, type CricketMotion, type Point,
} from "./cricket-motion";

type Cricket = {
    questionIndex: number; motion: CricketMotion; sprite: Phaser.GameObjects.Sprite; label: Phaser.GameObjects.Text;
    footprint: Phaser.GameObjects.Rectangle; shadow: Phaser.GameObjects.Ellipse;
    state: "idle" | "question" | "chasing" | "released" | "captured";
};
let nextChaseId = 0;

/** Stationary questions become one short, optional world-space chase after a correct answer. */
export class CatchingBugsActivity implements Activity {
    #session: CatchingBugsSession;
    #field: CricketField;
    #net: CatchingNet;
    #popups: CapturePopups;
    #effects: CricketChaseEffects;
    #bodies: Phaser.Physics.Arcade.StaticGroup;
    #collider: Phaser.Physics.Arcade.Collider;
    #crickets: Cricket[] = [];
    #resolving = new Set<Cricket>();
    #target: Cricket | null = null;
    #phase: CatchingBugsPhase = "idle";
    #chase: CricketChase | null = null;
    #chaseTarget: { target: Cricket; outcome: BugAnswerOutcome | null } | null = null;
    #publishMs = 0;
    #swinging = false;
    #suspended = false;
    #clock = 0;
    #sounds = new Set<() => void>();
    #revealPending = false;
    #timers = new Set<Phaser.Time.TimerEvent>();
    #tweens = new Set<Phaser.Tweens.Tween>();
    #closeGate = new QuestionCloseGate();
    #generation = 0;
    #destroyed = false;
    #spawn: Point;

    constructor(private ctx: ActivityContext) {
        this.#session = new CatchingBugsSession(ctx.quiz, undefined, ctx.progress);
        this.#field = readCricketField(ctx.worldMap.map.getObjectLayer("catching_bugs")?.objects ?? [], WORLD_CONFIG.scale);
        this.#net = new CatchingNet(ctx.scene); this.#popups = new CapturePopups(ctx.scene);
        this.#effects = new CricketChaseEffects(ctx.scene);
        this.#bodies = ctx.scene.physics.add.staticGroup();
        this.#collider = ctx.scene.physics.add.collider(ctx.player, this.#bodies);
        this.#spawn = { x: ctx.player.x, y: ctx.player.y };
    }
    create(): void {
        if (this.#session.isComplete) { this.#emitHud(); this.#complete(); }
        else this.#spawnRound();
        if (this.#suspended) this.#pauseVisuals(true);
    }
    snapshot() { return this.#session.snapshot(); }

    preparePrimaryAction(): PreparedAction {
        if (this.#chase && this.#phase === "chasing" && this.#chaseTarget) {
            const state = this.#chase.snapshot();
            return { target: { id: this.#chaseTarget.target.sprite.name, kind: "object", status: state.canCatch ? "valid" : "candidate",
                bounds: { x: state.position.x - 8, y: state.position.y - 6, width: 16, height: 12 } },
                execute: () => this.cricketChaseInput(state.id, { type: "sweep" }) };
        }
        const cricket = this.#phase === "idle" && !this.#suspended
            ? nearestCricket(this.#playerFeet(), this.#crickets.filter(bug => bug.state === "idle"), CATCH_RANGE * 1.6) : null;
        const feet = this.#playerFeet(), inReach = cricket !== null && Math.hypot(feet.x - cricket.motion.x, feet.y - cricket.motion.y) <= CATCH_RANGE;
        return { target: cricket ? { id: cricket.sprite.name, kind: "object", status: inReach ? "valid" : "candidate",
            bounds: { x: cricket.motion.x - 8, y: cricket.motion.y - 6, width: 16, height: 12 } } : null,
            execute: () => this.#catch(inReach ? cricket : null) };
    }
    handlePrimaryAction(): void { this.preparePrimaryAction().execute(); }
    #catch(target: Cricket | null): void {
        if (this.#destroyed || this.#suspended || this.#phase !== "idle") return;
        if (!target || target.state !== "idle" || !target.sprite.active || !this.#crickets.includes(target)) {
            this.#prompt("Equip the net, approach a cricket marked ?, then press F / Space or CATCH."); return;
        }
        this.#target = target; target.state = "question"; target.label.setVisible(false); this.#revealPending = false;
        this.ctx.player.setInputLocked(true); this.#setPhase("netting"); this.#prompt(null);
        const generation = this.#generation;
        this.#sound(sfx.netSweep());
        this.#net.swing(this.ctx.player, target.motion, () => {
            if (generation !== this.#generation || this.#destroyed) return;
            this.#setPhase("answering"); this.#emitHud(target.questionIndex + 1);
            this.ctx.emit({ type: "question", question: this.ctx.quiz.questions[target.questionIndex], questionNumber: target.questionIndex + 1, total: this.#session.quiz.total });
        });
    }
    answer(answer: AnswerValue): void {
        if (this.#destroyed || this.#suspended || this.#phase !== "answering" || this.#revealPending || !this.#target) return;
        const target = this.#target, outcome = this.#session.answer(target.questionIndex, answer);
        if (!outcome) return;
        this.#revealPending = true;
        this.ctx.emit({ type: "answer", correct: outcome.correct, question: outcome.question, answer: outcome.answer,
            correctAnswer: describeCorrectAnswer(outcome.question), caught: this.#session.caughtCount,
            answered: this.#session.quiz.answeredCount, total: this.#session.quiz.total, retryable: outcome.retryable,
            feedback: outcome.correct ? "Correct! Get ready for a cricket chase." : outcome.retryable ? "Cricket escaped — try again!" : "Cricket escaped and counts as a miss." });
        this.#emitHud(target.questionIndex + 1);
        this.#later(outcome.correct ? CORRECT_REVEAL_MS : 2800, () => {
            const requestId = this.#closeGate.request(() => this.#resolve(target, outcome));
            this.#setPhase("closing-question"); this.ctx.emit({ type: "question:close", requestId });
        });
    }
    questionClosed(requestId: number): void {
        if (!this.#destroyed && this.#phase === "closing-question") this.#closeGate.acknowledge(requestId);
    }
    #resolve(target: Cricket, outcome: BugAnswerOutcome): void {
        this.#target = null;
        if (outcome.correct) this.#beginChase(target, outcome);
        else { this.#setPhase("escaped"); sfx.wrong(); this.#release(target, outcome); }
    }
    #beginChase(target: Cricket, outcome: BugAnswerOutcome | null): void {
        this.#chaseTarget = { target, outcome }; target.state = "chasing"; target.label.setVisible(false);
        // The chase target must not physically pin the player's feet. Other cricket
        // colliders stay unchanged and the path planner keeps clear of them.
        (target.footprint.body as Phaser.Physics.Arcade.StaticBody).enable = false;
        const safe = this.#safeGround(target);
        this.#chase = new CricketChase(`cricket-chase-${++nextChaseId}`, target.questionIndex, this.#field, target.motion, safe, `${this.ctx.quiz.id}:${target.questionIndex}`);
        this.#chase.input({ type: "pause", paused: this.#suspended }, this.#playerFeet());
        this.#swinging = false; this.#setPhase("chasing"); this.#prompt(null); this.#syncPlayerLock(); this.#publishChase();
        this.#effects.draw(this.#chase.snapshot());
    }
    cricketChaseInput(id: string, input: CricketChaseInput): void {
        if (this.#destroyed || this.#suspended || this.#phase !== "chasing" || input.type === "pause" || this.#chase?.snapshot().id !== id || (this.#swinging && input.type === "sweep")) return;
        this.#chase.input(input, this.#playerFeet()); this.#chaseEvents(); this.#syncPlayerLock(); this.#publishChase();
    }
    #publishChase(): void { this.#publishMs = 0; this.ctx.emit({ type: "cricket:chase", state: this.#chase?.snapshot() ?? null }); }
    #chaseEvents(): boolean {
        const state = this.#chase?.snapshot(), pair = this.#chaseTarget, events = this.#chase?.drainEvents() ?? [];
        if (!state || !pair) return false;
        for (const event of events) {
            if (event.type === "hop") this.#sound(sfx.cricketHop(state.hops === 3));
            if (event.type === "sweep" && !event.caught) {
                this.#sound(sfx.netSweep()); this.#swinging = true; this.#syncPlayerLock();
                const generation = this.#generation;
                this.#net.swing(this.ctx.player, state.position, () => {
                    if (this.#destroyed || generation !== this.#generation) return;
                    this.#swinging = false; this.#syncPlayerLock();
                }, 1.8);
            }
            if (event.type === "finish") {
                const caught = state.result === "caught";
                if (!this.#session.resolveCatch(caught)) continue;
                this.#emitHud(pair.target.questionIndex + 1); this.ctx.player.setInputLocked(true); this.#effects.clear();
                this.#setPhase(caught ? "catching" : "escaped");
                if (caught) this.#capture(pair.target, pair.outcome);
                else {
                    this.#sound(sfx.escape()); this.#net.cancel(); this.#swinging = false;
                    this.#prompt(state.result === "skipped" ? "Chase skipped. Your correct answer is saved." : "So close! The cricket got away. Your answer stays correct.");
                    this.#release(pair.target, pair.outcome);
                }
            }
        }
        return events.length > 0;
    }
    #capture(target: Cricket, outcome: BugAnswerOutcome | null): void {
        this.#sound(sfx.capture()); this.#prompt("Got it! The cricket is in the net!");
        target.state = "captured";
        (target.footprint.body as Phaser.Physics.Arcade.StaticBody).enable = false;
        target.footprint.destroy(); target.shadow.destroy();
        this.#popups.show(this.ctx.player.x, this.ctx.player.y - 25);
        this.#crickets = this.#crickets.filter(cricket => cricket !== target); this.#resolving.add(target);
        target.sprite.setDepth(DEPTH_CONFIG.AIRBORNE);
        const start = { x: target.sprite.x, y: target.sprite.y }, end = { x: this.ctx.player.x, y: this.ctx.player.y - 10 }, flight = { progress: 0 };
        this.#net.swing(this.ctx.player, start, () => {}, 1.3);
        this.#animate({ targets: flight, progress: 1, duration: 850, ease: "Sine.easeInOut", onUpdate: () => {
            const t = flight.progress;
            target.sprite.setPosition(Phaser.Math.Linear(start.x, end.x, t), Phaser.Math.Linear(start.y, end.y, t) - Math.sin(t * Math.PI) * 16)
                .setScale(WORLD_CONFIG.scale * (1 + Math.sin(t * Math.PI) * 0.35)).setAlpha(1 - t * t * t);
        } });
        this.#later(920, () => this.#finishTarget(target, outcome));
    }
    #release(target: Cricket, outcome: BugAnswerOutcome | null): void {
        target.state = "released"; target.sprite.setScale(WORLD_CONFIG.scale); target.label.setVisible(false);
        releaseCricket(target.motion, this.#field, this.#playerFeet());
        target.sprite.setFlipX(cricketFlipX(target.motion.vx, target.sprite.flipX));
        if (!outcome?.retryable) this.#animate({ targets: target.sprite, alpha: 0, delay: 200, duration: 950, ease: "Sine.easeIn" });
        this.#later(1200, () => this.#finishTarget(target, outcome));
    }
    #finishTarget(target: Cricket, outcome: BugAnswerOutcome | null): void {
        if (this.#chaseTarget?.target === target) {
            this.#chase = null; this.#chaseTarget = null; this.#swinging = false; this.#effects.clear(); this.#publishChase(); this.#stopSounds();
        }
        if (outcome?.retryable) {
            target.motion.cooldown = target.motion.vx = target.motion.vy = 0; target.state = "idle"; target.label.setVisible(true);
            this.#toIdle("Miss +1. The cricket stopped — catch the same cricket to retry its question."); return;
        }
        this.#crickets = this.#crickets.filter(cricket => cricket !== target); this.#destroyCricket(target); this.#resolving.delete(target);
        if (this.#session.isComplete) this.#complete();
        else if (this.#session.advanceRound()) {
            this.#setPhase("round-transition"); this.#prompt("Round complete! The next crickets appear in the same field.");
            this.#later(700, () => this.#spawnRound());
        } else this.#toIdle("Find the next ? and try another catch.");
    }
    #safeGround(target?: Cricket): (point: Point) => boolean {
        const { scene, worldMap } = this.ctx, f = this.#field;
        const bodies = [...scene.physics.world.staticBodies].filter(body => body.enable && !this.#crickets.some(bug => bug.footprint.body === body));
        const tiles = ["water", "fence", "hay", ...worldMap.collisionLayerNames].map(name => worldMap.getLayer(name)).filter(layer => Boolean(layer));
        return point => {
            if (point.x < f.x + 14 || point.x > f.x + f.width - 14 || point.y < f.y + 14 || point.y > f.y + f.height - 14) return false;
            if (bodies.some(body => point.x >= body.left - 10 && point.x <= body.right + 10 && point.y >= body.top - 8 && point.y <= body.bottom + 8)) return false;
            if (this.#crickets.some(bug => bug !== target && bug.state !== "captured" && Math.hypot(point.x - bug.motion.x, point.y - bug.motion.y) < 23)) return false;
            return !tiles.some(layer => [-8, 8].some(dx => [-6, 6].some(dy => (layer?.getTileAtWorldXY(point.x + dx, point.y + dy)?.index ?? -1) >= 0)));
        };
    }
    #spawnRound(): void {
        const indices = this.#session.questionIndices, motions = spawnCrickets(this.#field, indices.length, Math.random, this.#safeGround());
        this.#crickets = indices.map((questionIndex, index): Cricket => {
            const motion = motions[index], sprite = this.ctx.scene.add.sprite(motion.x, motion.y, ASSET_KEYS.CRICKET, "0")
                .setName(`cricket-${questionIndex}`).setScale(WORLD_CONFIG.scale).setDepth(motion.y + CRICKET_RADIUS).play(CRICKET_MOVE);
            sprite.anims.timeScale = 0.85 + Math.random() * 0.3;
            const label = this.ctx.scene.add.text(motion.x, motion.y - 13, "?", {
                fontFamily: '"Press Start 2P"', fontSize: "8px", color: "#fff3b0", stroke: "#173b25", strokeThickness: 3,
            }).setName("cricket-question-mark").setOrigin(0.5).setDepth(DEPTH_CONFIG.WORLD_UI);
            const footprint = this.ctx.scene.add.rectangle(motion.x - 6, motion.y, 12, 7).setOrigin(0, 0).setName(`cricket-feet-${questionIndex}`).setVisible(false);
            this.#bodies.add(footprint);
            const shadow = this.ctx.scene.add.ellipse(motion.x, motion.y + 3, 14, 5, 0x304b45, 0.2).setName("cricket-contact-shadow").setDepth(DEPTH_CONFIG.SHADOW);
            return { questionIndex, motion, sprite, label, footprint, shadow, state: "idle" };
        });
        const pending = this.#crickets.find(bug => bug.questionIndex === this.#session.pendingQuestionIndex);
        this.#emitHud();
        if (pending) this.#beginChase(pending, null);
        else this.#toIdle(`Round ${this.#session.roundNumber}/${this.#session.roundCount} · ${indices.length} crickets. Find ? and use the net!`);
    }
    update(_time: number, delta: number): void {
        if (this.#destroyed || this.#suspended || this.#phase === "complete") return;
        this.#clock += Number.isFinite(delta) ? Math.max(0, Math.min(100, delta)) : 0;
        if (this.#chase && this.#phase === "chasing") {
            const previous = this.#chase.snapshot(), state = this.#chase.update(delta, this.#playerFeet()), target = this.#chaseTarget?.target;
            if (target) {
                // Face the committed landing while crouching, not a frame after takeoff.
                const dx = (state.destination ?? state.position).x - target.motion.x;
                target.sprite.setFlipX(cricketFlipX(dx, target.sprite.flipX));
                target.motion.x = state.position.x; target.motion.y = state.position.y;
                target.sprite.setData({ chasePose: state.pose, chaseCanCatch: state.canCatch, chaseHops: state.hops });
                const crouch = !this.#effects.reducedMotion && state.pose === "crouching";
                target.sprite.setScale(WORLD_CONFIG.scale * (crouch ? 1.12 : 1), WORLD_CONFIG.scale * (crouch ? 0.8 : 1));
            }
            this.#effects.draw(state); const changed = this.#chaseEvents(); this.#syncPlayerLock();
            this.#publishMs += Number.isFinite(delta) ? Math.max(0, Math.min(100, delta)) : 0;
            if (changed || state.stage !== previous.stage || state.canCatch !== previous.canCatch || this.#publishMs >= 1000 / 30) this.#publishChase();
        }
        for (const cricket of this.#crickets) {
            if (cricket.state !== "chasing") moveCricket(cricket.motion, this.#field, delta);
            const { x, y, vx } = cricket.motion;
            const height = cricket.state === "chasing" && !this.#effects.reducedMotion ? this.#chase?.snapshot().height ?? 0 : 0;
            cricket.sprite.setPosition(x, y - height).setDepth(y + CRICKET_RADIUS);
            cricket.footprint.setPosition(x - 6, y); (cricket.footprint.body as Phaser.Physics.Arcade.StaticBody).updateFromGameObject();
            cricket.shadow.setPosition(x, y + 3).setAlpha(height > 0 ? 0.12 : 0.2);
            if (cricket.state !== "chasing") cricket.sprite.setFlipX(cricketFlipX(vx, cricket.sprite.flipX));
            cricket.label.setPosition(x, y - 13 + (this.#effects.reducedMotion ? 0 : Math.sin(this.#clock / 260 + cricket.questionIndex) * 1.5));
        }
    }
    setSuspended(paused: boolean): void {
        if (this.#destroyed || paused === this.#suspended) return;
        this.#suspended = paused; this.#chase?.input({ type: "pause", paused }, this.#playerFeet());
        this.#timers.forEach(timer => { timer.paused = paused; });
        this.#tweens.forEach(tween => { if (paused) tween.pause(); else tween.resume(); });
        this.ctx.player.setPerformancePaused(paused);
        this.#net.setPaused(paused); this.#popups.setPaused(paused); this.#pauseVisuals(paused); this.#syncPlayerLock();
        if (paused) this.#stopSounds();
        if (this.#chase) this.#publishChase();
    }
    #pauseVisuals(paused: boolean): void {
        [this.ctx.player, ...this.#crickets.map(bug => bug.sprite), ...[...this.#resolving].map(bug => bug.sprite)]
            .forEach(sprite => { if (!sprite.active) return; if (paused) sprite.anims.pause(); else sprite.anims.resume(); });
    }
    #syncPlayerLock(): void {
        const moving = this.#phase === "idle" || (this.#phase === "chasing" && this.#chase?.snapshot().stage === "chasing" && !this.#swinging);
        this.ctx.player.setInputLocked(this.#suspended || !moving);
    }
    #sound(stop: (() => void) | void): void {
        if (!stop) return;
        if (this.#sounds.size >= 12) { const old = this.#sounds.values().next().value!; old(); this.#sounds.delete(old); }
        this.#sounds.add(stop);
    }
    #stopSounds(): void { this.#sounds.forEach(stop => stop()); this.#sounds.clear(); }
    #complete(): void {
        this.#setPhase("complete"); this.#prompt(null); this.ctx.player.setInputLocked(true); sfx.complete();
        this.ctx.emit({ type: "complete", summary: this.#session.summary() });
    }
    #toIdle(message: string): void {
        this.#revealPending = false; this.#setPhase("idle"); this.#syncPlayerLock(); this.#emitHud(); this.#prompt(message);
    }
    #playerFeet(): Point { const body = this.ctx.player.body as Phaser.Physics.Arcade.Body; return { x: body.center.x, y: body.center.y }; }
    #emitHud(questionNumber = this.#session.quiz.currentNumber): void {
        this.ctx.emit({ type: "progress", progress: this.snapshot() });
        this.ctx.emit({ type: "hud", caught: this.#session.caughtCount, answered: this.#session.quiz.answeredCount, total: this.#session.quiz.total,
            questionNumber, misses: this.#session.misses, round: this.#session.roundNumber, rounds: this.#session.roundCount, mode: this.#session.mode });
    }
    #setPhase(phase: CatchingBugsPhase): void { this.#phase = phase; this.ctx.emit({ type: "phase", phase }); }
    #prompt(message: string | null): void { this.ctx.emit({ type: "prompt", message }); }
    restart(): void {
        this.#clearRun(); this.#destroyed = false; this.#session = new CatchingBugsSession(this.ctx.quiz);
        (this.ctx.player.body as Phaser.Physics.Arcade.Body).reset(this.#spawn.x, this.#spawn.y); this.create();
    }
    destroy(): void {
        if (this.#destroyed) return;
        this.#destroyed = true; this.#clearRun(); this.#effects.destroy(); this.#collider.destroy(); this.#bodies.destroy(true);
    }
    #animate(config: Phaser.Types.Tweens.TweenBuilderConfig): void {
        const generation = this.#generation;
        const tween = this.ctx.scene.tweens.add({ ...config, onComplete: () => {
            this.#tweens.delete(tween); if (generation !== this.#generation) tween.remove();
        } });
        if (this.#suspended) tween.pause(); this.#tweens.add(tween);
    }
    #later(delay: number, callback: () => void): void {
        const generation = this.#generation;
        const timer = this.ctx.scene.time.delayedCall(delay, () => {
            this.#timers.delete(timer); if (!this.#destroyed && generation === this.#generation) callback();
        });
        timer.paused = this.#suspended; this.#timers.add(timer);
    }
    #destroyCricket(cricket: Cricket): void { cricket.sprite.destroy(); cricket.label.destroy(); cricket.footprint.destroy(); cricket.shadow.destroy(); }
    #clearRun(): void {
        this.#generation++; this.#closeGate.cancel(); this.#timers.forEach(timer => timer.remove(false)); this.#timers.clear();
        this.#tweens.forEach(tween => tween.remove()); this.#tweens.clear(); this.#net.cancel(); this.#popups.clear(); this.#stopSounds(); this.#effects.clear();
        this.#crickets.forEach(cricket => this.#destroyCricket(cricket)); this.#resolving.forEach(cricket => this.#destroyCricket(cricket));
        this.#crickets = []; this.#resolving.clear(); this.#target = null; this.#chase = null; this.#chaseTarget = null; this.#swinging = false;
        this.#revealPending = false; this.#clock = 0; this.#publishChase();
    }
}
