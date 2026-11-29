import Phaser from "phaser";
import { describeCorrectAnswer } from "@/quiz/grading";
import type { AnswerValue } from "@/quiz/types";
import { sfx } from "@/game/common/audio/sfx";
import type { ReelingSound } from "@/game/common/audio/reeling-sound";
import { DEBUG_CONFIG } from "@/game/config/debug-config";
import type { FishingPhase, GameEvent } from "@/game/game-options";
import type { Player } from "@/game/game-objects/player/player";
import type { Point } from "@/game/world/water/water-grid";
import { WaterDebugOverlay } from "@/game/world/water/water-debug";
import { WaterSurface } from "@/game/world/water/water-surface";
import type { Activity, ActivityContext } from "../activity";
import type { PreparedAction } from "@/game/equipment/targeting";
import { createFishingTextures } from "./assets/fishing-textures";
import { resolveCast, type CastResult } from "./cast/cast-resolver";
import { FeedbackEffects } from "./effects/feedback-effects";
import { WaterEffects } from "./effects/water-effects";
import { AmbientFishSchool } from "./fish/ambient-fish-school";
import { Fish, fishFootprint, randomFishVariant } from "./fish/fish";
import { planFishApproach, planNibble, type FishApproach } from "./fish/fish-approach";
import { FISHING_CONFIG } from "./fishing-config";
import { FISHING_TEXT, missMessage } from "./fishing-messages";
import { FishingSession } from "./fishing-session";
import { ReelingChallenge, type FishingReelInput } from "./reeling-challenge";
import { QuestionCloseGate } from "../catching-bugs/question-close-gate";

const { timing } = FISHING_CONFIG;
let nextReelId = 0;

/**
 * The Fishing activity. One challenge per quiz question:
 *
 *   cast → wait → bite → answer → feedback + question DOM close
 *                                   ├─ wrong: escape
 *                                   └─ correct: hold/release reel → catch OR escape
 *   Either physical outcome advances; it never changes the academic answer.
 *
 * There are no fishing spots: wherever the student stands, the cast counts
 * if the float lands on a water layer. Fish only ever appear in open water.
 */
export class FishingActivity implements Activity {
    #ctx: ActivityContext;
    #session: FishingSession;
    #surface: WaterSurface;
    #water: WaterEffects;
    #feedback: FeedbackEffects;
    #school?: AmbientFishSchool;
    #debug?: WaterDebugOverlay;
    #footprint = fishFootprint();

    #phase: FishingPhase = "idle";
    #cast: CastResult | null = null;
    #fish: Fish | null = null;
    #timers = new Set<Phaser.Time.TimerEvent>();
    #rippleTimer: Phaser.Time.TimerEvent | null = null;
    #revealPending = false;
    #closeGate = new QuestionCloseGate();
    #reel: ReelingChallenge | null = null;
    #reelPublishMs = 0;
    #reelPulling = false;
    #reelSurging = false;
    #reducedMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    #reelSound: ReelingSound | null = null;
    /** Bumped whenever a round is cancelled so stale callbacks do nothing. */
    #round = 0;

    constructor(ctx: ActivityContext) {
        this.#ctx = ctx;
        this.#session = new FishingSession(ctx.quiz, ctx.progress);
        this.#surface = new WaterSurface(ctx.worldMap, ctx.mapObjects);
        this.#water = new WaterEffects(ctx.scene);
        this.#feedback = new FeedbackEffects(ctx.scene);
    }

    private get scene(): Phaser.Scene {
        return this.#ctx.scene;
    }

    private get player(): Player {
        return this.#ctx.player;
    }

    private emit(event: GameEvent): void {
        this.#ctx.emit(event);
    }

    public get phase(): FishingPhase {
        return this.#phase;
    }

    // ─────────────────────────────────────────
    // Activity lifecycle
    // ─────────────────────────────────────────

    public create(): void {
        sfx.prepareReeling();
        createFishingTextures(this.scene);

        if (DEBUG_CONFIG.water) {
            this.#debug = new WaterDebugOverlay(this.scene, this.#surface);
        }

        if (!this.#surface.hasOpenWater) {
            console.warn(
                "FishingActivity: no open water found — check the map's water layers."
            );
        }

        this.#school = new AmbientFishSchool(this.scene, this.#surface);

        if (this.#session.pendingQuestionIndex !== null) {
            this.#emitHud(this.#session.pendingQuestionIndex + 1); this.#beginReel();
        } else if (this.#session.isComplete) { this.#emitHud(); this.#complete(); }
        else this.#toIdle();
    }

    public snapshot() { return this.#session.snapshot(); }

    public handlePrimaryAction(): void {
        switch (this.#phase) {
            case "idle":
                this.#castLine();
                break;
            case "waiting":
                this.#reelInEarly();
                break;
            default:
                // Busy (casting, biting, answering, ...): ignore.
                break;
        }
    }

    /** One deterministic landing result is shared by the marker and the cast. */
    public preparePrimaryAction(): PreparedAction {
        if (this.#phase !== "idle") return { target: null, execute: () => this.handlePrimaryAction() };
        const cast = resolveCast(this.player, this.#surface);
        return {
            target: {
                kind: "point", status: cast.inWater ? "valid" : "invalid",
                bounds: { x: cast.point.x - 4, y: cast.point.y - 4, width: 8, height: 8 },
            },
            execute: () => { if (this.#phase === "idle") this.#castLine(cast); },
        };
    }

    public answer(answer: AnswerValue): void {
        if (this.#phase !== "answering" || this.#revealPending) {
            return;
        }

        const outcome = this.#session.answer(answer);
        if (!outcome) {
            return;
        }

        this.#revealPending = true;

        this.emit({
            type: "answer",
            correct: outcome.correct,
            question: outcome.question,
            answer: outcome.answer,
            correctAnswer: describeCorrectAnswer(outcome.question),
            caught: this.#session.caughtCount,
            answered: this.#session.quiz.answeredCount,
            total: this.#session.quiz.total,
            feedback: outcome.correct ? FISHING_TEXT.correct : FISHING_TEXT.incorrect,
        });
        // Academic completion advances now; a correct answer's fish is still pending.
        // Keep showing this question's number until its physical outcome resolves.
        this.#emitHud(this.#session.quiz.answeredCount);

        if (outcome.correct) {
            sfx.correct();
        } else {
            sfx.wrong();
        }

        // Let the student see the reveal on the question card first.
        this.#later(timing.revealDuration, () => {
            this.#revealPending = false;
            const requestId = this.#closeGate.request(() => {
                if (outcome.correct) this.#beginReel();
                else this.#loseFish();
            });
            this.#setPhase("closing-question");
            this.emit({ type: "question:close", requestId });
        });
    }

    public questionClosed(requestId: number): void {
        if (this.#phase === "closing-question") this.#closeGate.acknowledge(requestId);
    }

    public fishingReelInput(id: string, input: FishingReelInput): void {
        if (this.#phase !== "reel-challenge" || this.#reel?.snapshot().id !== id) return;
        this.#reel.input(input);
        this.#syncReelingFeedback();
        this.#publishReel();
        this.#resolveReel();
    }

    public restart(): void {
        this.#clearRound();

        if (this.player.active) {
            this.player.stopFishing();
            this.player.setInputLocked(false);
        }

        this.#session = new FishingSession(this.#ctx.quiz);
        this.#toIdle();
    }

    public update(_time: number, delta: number): void {
        if (!this.#reel || this.#phase !== "reel-challenge") return;
        const state = this.#reel.snapshot();
        if (state.stage !== "reeling" || state.paused || state.clash.phase === "ready") return;
        const updated = this.#reel.update(delta);
        this.#syncReelingFeedback();
        this.#reelPublishMs += Number.isFinite(delta) ? Math.max(0, delta) : 0;
        // The model runs every frame; React receives at most 30 visual updates/second.
        if (this.#reelPublishMs >= 1000 / 30 || updated.clash.phase !== state.clash.phase) this.#publishReel();
        this.#resolveReel();
    }

    /** Scene shutdown: the scene destroys game objects itself. */
    public destroy(): void {
        this.#clearRound();
        this.#school?.destroy();
        this.#school = undefined;
        this.#debug?.destroy();
        this.#debug = undefined;
    }

    // ─────────────────────────────────────────
    // Cast
    // ─────────────────────────────────────────

    #castLine(prepared?: CastResult): void {
        const cast = prepared ?? resolveCast(this.player, this.#surface);
        this.#cast = cast;
        this.#debug?.markProbe(cast.point.x, cast.point.y, cast.hit);

        this.#setPhase("casting");
        this.#prompt(null);
        sfx.cast();

        this.player.castLine(
            cast.inWater,
            this.#guard(() => this.#onBaitLanded(cast)),
            this.#guard(() => this.#onCastFinished(cast))
        );
    }

    #onBaitLanded(cast: CastResult): void {
        const { x, y } = cast.point;

        if (cast.inWater) {
            sfx.splash();
            this.#water.ripple(x, y);
            return;
        }

        sfx.thud();
        const sandy = cast.hit.kind === "land" || cast.hit.kind === "shore";
        this.#water.dust(x, y, sandy ? 0xf5deb3 : 0xa1887f);
        this.#prompt(missMessage(cast.hit));
    }

    #onCastFinished(cast: CastResult): void {
        if (cast.inWater) {
            this.#startWaiting(cast);
            return;
        }

        // Missed the water: show the bait on the ground, then reel it back.
        this.#later(timing.missPause, () => this.#reelBack());
    }

    #reelBack(message?: string): void {
        this.#setPhase("reeling");
        sfx.reel();

        this.player.reelIn(
            this.#guard(() => {
                this.#cast = null;
                // Keep the miss explanation on screen instead of the idle hint.
                this.#toIdle(true);
                if (message) this.#prompt(message);
            })
        );
    }

    #reelInEarly(): void {
        const fish = this.#fish;
        this.#fish = null;
        fish?.dive(300, () => fish.destroy());

        this.#clearRound();
        this.#reelBack(FISHING_TEXT.reeledIn);
    }

    // ─────────────────────────────────────────
    // Waiting → bite
    // ─────────────────────────────────────────

    #startWaiting(cast: CastResult): void {
        this.#setPhase("waiting");
        this.#prompt(FISHING_TEXT.waiting);
        this.#startRipples(cast.point);
        this.player.playFishingIdle();

        const plan = planFishApproach(this.#surface, cast.point, this.#footprint);
        const wait = Phaser.Math.Between(timing.waitMin, timing.waitMax);

        this.#later(wait, () => {
            if (plan) {
                this.#approach(cast, plan);
            } else {
                this.#hiddenBite(cast);
            }
        });
    }

    /** A fish shadow swims (through open water only) to the float. */
    #approach(cast: CastResult, plan: FishApproach): void {
        const fish = new Fish(this.scene, plan.start.x, plan.start.y, randomFishVariant());
        fish.setAlpha(0);
        fish.playSwim();
        fish.fadeTo(FISHING_CONFIG.fish.approachAlpha, 300);
        this.#fish = fish;

        fish.swimTo(
            plan.biteAt,
            FISHING_CONFIG.fish.swimSpeed,
            this.#guard(() => {
                const peck = planNibble(this.#surface, plan.biteAt, cast.point, this.#footprint);
                fish.nibble(
                    peck,
                    timing.nibbles,
                    () => this.#water.ripple(cast.point.x, cast.point.y, 6, 400),
                    this.#guard(() => this.#bite(cast))
                );
            })
        );
    }

    /** The float is somewhere too narrow for a visible fish: bubbles only. */
    #hiddenBite(cast: CastResult): void {
        const { x, y } = cast.point;
        this.#water.bubbles(x, y, 3);
        this.#later(700, () => {
            this.#water.bubbles(x, y, 2);
            this.#later(500, () => this.#bite(cast));
        });
    }

    #bite(cast: CastResult): void {
        this.#setPhase("bite");
        this.#stopRipples();
        this.#prompt(null);
        sfx.bite();

        this.player.playFishingBite();
        this.#water.splash(cast.point.x, cast.point.y, 5, 10);
        this.#feedback.exclaim(this.player.x, this.player.y - 24);

        this.#later(timing.biteToQuestion, () => this.#askQuestion());
    }

    #askQuestion(): void {
        const question = this.#session.quiz.currentQuestion;
        if (!question) {
            this.#complete();
            return;
        }

        this.#setPhase("answering");
        this.emit({
            type: "question",
            questionNumber: this.#session.quiz.currentNumber,
            total: this.#session.quiz.total,
            question,
        });
    }

    // ─────────────────────────────────────────
    // Outcome
    // ─────────────────────────────────────────

    #beginReel(): void {
        if (this.#session.pendingQuestionIndex === null) return;
        this.#reel = new ReelingChallenge(`fishing-reel-${++nextReelId}`);
        this.#setPhase("reel-challenge");
        this.#prompt(null);
        this.#publishReel();
    }

    /** Presentation follows hold/surge transitions, never frame count or academic correctness. */
    #syncReelingFeedback(): void {
        const state = this.#reel?.snapshot();
        const surging = Boolean(state?.stage === "reeling" && (state.clash.phase === "active" ||
            (state.clash.phase === "tracking" && state.fight === "surge")));
        if (surging && !this.#reelSurging && !state!.paused && this.#cast && !this.#reducedMotion) {
            // One small water response per surge, not per frame/hold. No invented fish on resume.
            this.#water.ripple(this.#cast.point.x, this.#cast.point.y, 10, 450);
            this.#water.splash(this.#cast.point.x, this.#cast.point.y, 2, 6);
        }
        this.#reelSurging = surging;
        const pulling = Boolean(state?.stage === "reeling" && !state.paused &&
            (state.clash.phase === "active" ? state.clash.effort : state.clash.phase === "tracking" && state.holding));
        const tense = Boolean(state && (!state.tracking || surging));
        if (pulling === this.#reelPulling) {
            if (pulling) this.#reelSound?.setTense(tense);
            return;
        }
        if (!pulling) { this.#stopReelingFeedback(); return; }
        this.#reelPulling = true;
        this.#reelSound = sfx.reelingLoop(tense);
        this.player.playFishingReel();
    }

    #stopReelingFeedback(restorePlayer = true): void {
        const wasPulling = this.#reelPulling;
        this.#reelPulling = false;
        this.#reelSound?.stop();
        this.#reelSound = null;
        if (wasPulling && restorePlayer && this.player.active) this.player.playFishingBite();
    }

    #publishReel(): void {
        this.#reelPublishMs = 0;
        this.emit({ type: "fishing:reel", state: this.#reel?.snapshot() ?? null });
    }

    #resolveReel(): void {
        const stage = this.#reel?.snapshot().stage;
        if (stage !== "caught" && stage !== "escaped") return;
        const caught = stage === "caught";
        this.#stopReelingFeedback();
        this.#reel = null;
        this.#publishReel();
        if (!this.#session.resolveCatch(caught)) return;
        // Persist the outcome BEFORE animation, so reloads cannot duplicate or lose a catch.
        this.#emitHud(this.#session.quiz.answeredCount);
        if (caught) this.#catchFish();
        else this.#loseFish();
    }

    #catchFish(): void {
        const cast = this.#cast;
        this.#setPhase("catching");
        sfx.fishLeap();
        if (!cast) {
            // A resumed pending reel has no saved world-space fish/tween. Keep the
            // original small reward, without inventing a fish over land at the house spawn.
            this.#feedback.sparkles(this.player.x, this.player.y - 12);
            this.#feedback.popup("+1", this.player.x, this.player.y - 28, "#4ade80");
            this.#afterResolve();
            return;
        }

        // A hidden fish jumps out right at the float (which is on water).
        const fish = this.#fish ?? this.#emergeFish(cast.point);
        this.#fish = fish;

        this.#water.splash(fish.x, fish.y, 7, 14);
        this.#water.ripple(fish.x, fish.y, 14, 800);
        this.#showCatch(true);

        fish.playSwim();
        fish.leapTo(
            { x: this.player.x, y: this.player.y - 18 },
            timing.catchDuration,
            this.#guard(() => {
                this.#feedback.sparkles(this.player.x, this.player.y - 12);
                this.#feedback.popup("+1", this.player.x, this.player.y - 28, "#4ade80");
                fish.destroy();
                this.#fish = null;
                this.#afterResolve();
            })
        );
    }

    #loseFish(): void {
        const cast = this.#cast;
        this.#setPhase("escaped");
        sfx.escape();

        if (cast) {
            this.#water.splash(cast.point.x, cast.point.y, 4, 8);
        }
        this.#showCatch(false);

        const fish = this.#fish;
        const finish = this.#guard(() => {
            fish?.destroy();
            this.#fish = null;
            this.#feedback.popup(FISHING_TEXT.gotAway, this.player.x, this.player.y - 28, "#f87171");
            this.#afterResolve();
        });

        if (!fish) {
            if (cast) this.#water.bubbles(cast.point.x, cast.point.y, 4);
            this.#later(timing.escapeDuration, finish);
            return;
        }

        // Escapes under the water, along a path that stays in open water.
        const away = this.#surface.randomReachablePoint(
            { x: fish.x, y: fish.y },
            this.#footprint,
            40,
            100
        );

        if (away) {
            fish.dartAway(away, timing.escapeDuration, finish);
        } else {
            fish.dive(timing.escapeDuration, finish);
        }
    }

    /** Shows the result on the player (fish or empty hook), then reels in. */
    #showCatch(success: boolean): void {
        this.player.showCatch(success, this.#guard(() => this.player.reelIn()));
    }

    #emergeFish(point: Point): Fish {
        const fish = new Fish(this.scene, point.x, point.y, randomFishVariant());
        fish.setAlpha(1);
        return fish;
    }

    #afterResolve(): void {
        this.#cast = null;

        if (this.#session.isComplete) {
            this.#later(400, () => this.#complete());
            return;
        }

        this.#later(timing.betweenChallenges, () => this.#toIdle());
    }

    #complete(): void {
        this.#setPhase("complete");
        sfx.complete();
        this.player.setInputLocked(true);
        this.emit({ type: "complete", summary: this.#session.summary() });
    }

    // ─────────────────────────────────────────
    // Helpers
    // ─────────────────────────────────────────

    #toIdle(silent = false): void {
        this.#emitHud();
        this.#setPhase("idle");
        if (!silent) {
            this.#prompt(
                FISHING_TEXT.idle(this.#session.quiz.currentNumber, this.#session.quiz.total)
            );
        }
    }

    #setPhase(phase: FishingPhase): void {
        this.#phase = phase;
        this.emit({ type: "phase", phase });
    }

    #prompt(message: string | null): void {
        this.emit({ type: "prompt", message });
    }

    #emitHud(questionNumber: number = this.#session.quiz.currentNumber): void {
        this.emit({ type: "progress", progress: this.snapshot() });
        this.emit({
            type: "hud",
            caught: this.#session.caughtCount,
            answered: this.#session.quiz.answeredCount,
            total: this.#session.quiz.total,
            questionNumber,
        });
    }

    #startRipples(point: Point): void {
        this.#stopRipples();
        this.#rippleTimer = this.scene.time.addEvent({
            delay: timing.rippleEvery,
            loop: true,
            callback: () => this.#water.ripple(point.x, point.y, 9, 900),
        });
    }

    #stopRipples(): void {
        this.#rippleTimer?.remove(false);
        this.#rippleTimer = null;
    }

    /** Runs `callback` after `delay` ms unless the round was cancelled. */
    #later(delay: number, callback: () => void): void {
        const round = this.#round;
        const timer = this.scene.time.delayedCall(delay, () => {
            this.#timers.delete(timer);
            if (round === this.#round) callback();
        });
        this.#timers.add(timer);
    }

    /** Wraps a callback so it is ignored once the round was cancelled. */
    #guard(callback: () => void): () => void {
        const round = this.#round;
        return () => {
            if (round === this.#round) callback();
        };
    }

    /** Cancels everything in flight for the current challenge. */
    #clearRound(): void {
        this.#round += 1;
        this.#stopReelingFeedback(false);
        this.#reelSurging = false;
        this.#closeGate.cancel();
        this.#reel = null;
        this.#publishReel();
        this.#feedback.clear();
        this.#timers.forEach((timer) => timer.remove(false));
        this.#timers.clear();
        this.#stopRipples();
        this.#fish?.destroy();
        this.#fish = null;
        this.#cast = null;
        this.#revealPending = false;
    }
}
