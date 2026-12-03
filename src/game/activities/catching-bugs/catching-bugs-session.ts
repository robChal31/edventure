import { gradeAnswer } from "@/quiz/grading";
import { sanitizeProgress, type ActivityProgress } from "@/quiz/progress";
import { QuizSession, type AnswerOutcome } from "@/quiz/quiz-session";
import type { AnswerValue, PlayableQuiz, QuizMode, QuizSummary } from "@/quiz/types";

export const CRICKETS_PER_ROUND = 5;
export type BugAnswerOutcome = AnswerOutcome & { retryable: boolean };

/** Academic rules are independent of the optional, once-per-correct-answer chase. */
export class CatchingBugsSession {
    readonly mode: QuizMode;
    readonly capacity: number;
    readonly quiz: QuizSession;
    #roundIndex = 0;
    #misses = 0;
    #outcomes = new Map<number, boolean>();
    #pending: number | null = null;

    constructor(quiz: PlayableQuiz, capacity = CRICKETS_PER_ROUND, progress?: ActivityProgress) {
        if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError("A cricket round needs a positive integer capacity.");
        const restored = progress ? sanitizeProgress(progress, quiz.questions) : null;
        this.mode = quiz.mode ?? "assessment"; this.capacity = capacity;
        this.quiz = new QuizSession(quiz, restored?.quiz);
        this.#misses = Math.max(this.quiz.incorrectCount, restored?.misses ?? 0);
        if (restored?.bugs) {
            restored.bugs.outcomes.forEach(outcome => this.#outcomes.set(outcome.questionIndex, outcome.caught));
            this.#pending = restored.bugs.pendingQuestionIndex;
        } else {
            // Legacy correct answers really did auto-catch their crickets. Keep that reward.
            restored?.quiz.answers.forEach(({ questionIndex, answer }) => this.#outcomes.set(questionIndex, gradeAnswer(quiz.questions[questionIndex], answer)));
        }
        while (!this.isComplete && this.questionIndices.length === 0) this.#roundIndex++;
        if (this.isComplete) this.#roundIndex = Math.max(0, this.roundCount - 1);
    }
    snapshot(): ActivityProgress {
        return { quiz: this.quiz.snapshot(), misses: this.#misses, bugs: { version: 1,
            outcomes: [...this.#outcomes.entries()].sort(([a], [b]) => a - b).map(([questionIndex, caught]) => ({ questionIndex, caught })), pendingQuestionIndex: this.#pending } };
    }
    get misses(): number { return this.#misses; }
    get pendingQuestionIndex(): number | null { return this.#pending; }
    get caughtCount(): number { return [...this.#outcomes.values()].filter(Boolean).length; }
    get escapedCount(): number { return this.#outcomes.size - this.caughtCount; }
    get isComplete(): boolean { return this.quiz.isComplete && this.#pending === null; }
    get roundCount(): number { return Math.ceil(this.quiz.total / this.capacity); }
    get roundNumber(): number { return this.roundCount === 0 ? 0 : this.#roundIndex + 1; }

    /** Stable identities, including one already-graded chase restored at its untimed ready state. */
    get questionIndices(): number[] {
        const start = this.#roundIndex * this.capacity, end = Math.min(start + this.capacity, this.quiz.total), indices: number[] = [];
        for (let index = start; index < end; index++) if (!this.quiz.hasAnswered(index) || this.#pending === index) indices.push(index);
        return indices;
    }
    answer(questionIndex: number, answer: AnswerValue): BugAnswerOutcome | null {
        if (this.#pending !== null || !this.questionIndices.includes(questionIndex)) return null;
        const outcome = this.quiz.submitAnswerFor(questionIndex, answer, { retryIncorrect: this.mode === "practice" });
        if (!outcome) return null;
        const retryable = !outcome.correct && this.mode === "practice";
        if (!outcome.correct) { this.#misses++; if (!retryable) this.#outcomes.set(questionIndex, false); }
        else this.#pending = questionIndex;
        return { ...outcome, retryable };
    }
    /** Duplicate callbacks and stale IDs cannot award or lose a second cricket. */
    resolveCatch(caught: boolean): boolean {
        if (this.#pending === null) return false;
        this.#outcomes.set(this.#pending, caught); this.#pending = null; return true;
    }
    advanceRound(): boolean {
        if (this.isComplete || this.#pending !== null || this.questionIndices.length > 0) return false;
        this.#roundIndex++; return true;
    }
    summary(): QuizSummary {
        return { ...this.quiz.summary(), mode: this.mode, misses: this.misses, bugs: { caught: this.caughtCount, escaped: this.escapedCount } };
    }
}
