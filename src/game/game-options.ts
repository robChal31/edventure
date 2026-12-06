import type {
    ActivityId,
    AnswerValue,
    PlayableQuiz,
    Question,
    QuizSummary,
    QuizMode,
} from "@/quiz/types";
import type { ActivityProgress } from "@/quiz/progress";
import type { FishingReelInput, FishingReelState } from "./activities/fishing/reeling-challenge";
import type { SerenadeRhythmInput, SerenadeRhythmState } from "./activities/forest-serenade/serenade-rhythm";
import type { CricketChaseInput, CricketChaseState } from "./activities/catching-bugs/cricket-chase";
import type { MapId } from "./world/maps/map-registry";
import type { DayPhase } from "./world/day-night-cycle";

import type { MusicState } from "./common/audio/map-music";
import type { EquipmentId, EquipmentState } from "./equipment/equipment";
import type { InventoryItems } from "./inventory/inventory";

export type { MapId };

/**
 * The coarse activity state machine phases.
 * The React HUD/overlays subscribe to these to drive the question panel
 * and result banners.
 */
export type FishingPhase =
    | "idle"
    | "casting"
    | "waiting"
    | "bite"
    | "answering"
    | "closing-question"
    | "reel-challenge"
    | "reeling"
    | "catching"
    | "escaped"
    | "complete";

export type CatchingBugsPhase =
    | "idle"
    | "chasing"
    | "netting"
    | "closing-question"
    | "answering"
    | "catching"
    | "escaped"
    | "round-transition"
    | "complete";

export type SerenadePhase = "idle" | "tuning" | "answering" | "closing-question" | "resonating" | "serenading" | "finale" | "complete";

export type ActivityPhase = FishingPhase | CatchingBugsPhase | SerenadePhase;

export type ActivityHudState = {
    caught: number;
    answered: number;
    total: number;
    questionNumber: number;
    misses?: number;
    round?: number;
    rounds?: number;
    mode?: QuizMode;
};

export type GameEvent =
    | { type: "game:ready" }
    | { type: "game:loading"; progress: number }
    | { type: "progress"; progress: ActivityProgress }
    | ({ type: "music" } & MusicState)
    | { type: "footsteps"; enabled: boolean }
    | ({ type: "equipment" } & EquipmentState)
    | { type: "inventory"; items: InventoryItems }
    | { type: "question:close"; requestId: number }
    | { type: "fishing:reel"; state: FishingReelState | null }
    | { type: "serenade:rhythm"; state: SerenadeRhythmState | null }
    | { type: "cricket:chase"; state: CricketChaseState | null }
    /** Display clock for the Hub's continuously advancing in-game day. */
    | { type: "hub:clock"; minutesOfDay: number; phase: DayPhase }
    /** A map finished loading (first boot or after travelling). */
    | {
          type: "map:loaded";
          mapId: MapId;
          activityId: ActivityId | null;
          quizId: string | null;
      }
    /** The camera started fading out to travel to another map. */
    | { type: "travel:start"; to: MapId }
    | { type: "phase"; phase: ActivityPhase }
    | {
          type: "question";
          questionNumber: number;
          total: number;
          question: Question;
      }
    | {
          type: "answer";
          correct: boolean;
          question: Question;
          answer: AnswerValue;
          /** Display text of the right answer ("Mars", "False", "12 / twelve"). */
          correctAnswer: string;
          caught: number;
          answered: number;
          total: number;
          feedback: string;
          /** Wrong practice catch: the same target/question can be tried again. */
          retryable?: boolean;
      }
    | { type: "prompt"; message: string | null }
    | ({ type: "hud" } & ActivityHudState)
    | { type: "complete"; summary: QuizSummary };

export type VirtualDirection = "up" | "down" | "left" | "right";

/** Imperative handle the React shell uses to talk to the running game. */
export type ActivityController = {
    /** Travel to the map that hosts the quiz's activity and start it. */
    startQuiz(quiz: PlayableQuiz, progress?: ActivityProgress): void;
    getProgress(): ActivityProgress | null;
    setMusicEnabled(enabled: boolean): void;
    /** Quiet movement cues only; does not mute action feedback or map music. */
    setFootstepsEnabled(enabled: boolean): void;
    /** Travel back to the village hub. */
    returnToHub(): void;
    /** One action for keyboard, touch and the current equipment. */
    primaryAction(): void;
    equip(equipment: EquipmentId): void;
    setEquipmentPickerOpen(open: boolean): void;
    questionClosed(requestId: number): void;
    /** Challenge-scoped input never reaches world movement or answers, including stale releases. */
    fishingReelInput(id: string, input: FishingReelInput): void;
    serenadeRhythmInput(id: string, input: SerenadeRhythmInput): void;
    cricketChaseInput(id: string, input: CricketChaseInput): void;
    /** Pause opt-in activity effects, independently of world keyboard blocking for question input. */
    setActivitySuspended(paused: boolean): void;
    answer(answer: AnswerValue): void;
    /** Replay the current quiz from question 1 on the same map. */
    restart(): void;
    setVirtualDirection(dir: VirtualDirection, pressed: boolean): void;
    /**
     * Turn game keyboard handling off while an HTML overlay needs the keys
     * (Phaser otherwise swallows F / Space when typing). Also clears touch input.
     */
    setKeyboardEnabled(enabled: boolean): void;
};

export type GameOptions = {
    /** Map to open on boot. Defaults to the village hub. */
    initialMap?: MapId;
    /** Display only; never used as a quiz/student identifier. */
    playerName?: string;
    /** Durable bag per student; previews keep a temporary in-memory bag. */
    inventoryOwner?: string;
    /** Start straight into an activity (e.g. teacher preview). */
    initialQuiz?: PlayableQuiz;
    onEvent: (event: GameEvent) => void;
};
