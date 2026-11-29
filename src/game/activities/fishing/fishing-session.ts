import { gradeAnswer } from "@/quiz/grading";
import { sanitizeProgress, type ActivityProgress } from "@/quiz/progress";
import { QuizSession } from "@/quiz/quiz-session";
import type { AnswerValue, PlayableQuiz, QuizSummary } from "@/quiz/types";

/** Academic answers never depend on reflexes. Each correct answer offers exactly one physical catch. */
export class FishingSession {
    readonly quiz: QuizSession;
    #outcomes = new Map<number, boolean>();
    #pending: number | null = null;

    constructor(quiz: PlayableQuiz, progress?: ActivityProgress) {
        const restored = progress ? sanitizeProgress(progress, quiz.questions) : null;
        this.quiz = new QuizSession(quiz, restored?.quiz);
        if (restored?.fishing) {
            restored.fishing.outcomes.forEach(outcome => this.#outcomes.set(outcome.questionIndex, outcome.caught));
            this.#pending = restored.fishing.pendingQuestionIndex;
        } else {
            // Preserve old saves honestly: under the old rules correct answers already caught fish.
            restored?.quiz.answers.forEach(({ questionIndex, answer }) => this.#outcomes.set(questionIndex, gradeAnswer(quiz.questions[questionIndex], answer)));
        }
    }

    get pendingQuestionIndex(): number | null { return this.#pending; }
    get caughtCount(): number { return [...this.#outcomes.values()].filter(Boolean).length; }
    get escapedCount(): number { return this.#outcomes.size - this.caughtCount; }
    get isComplete(): boolean { return this.quiz.isComplete && this.#pending === null; }

    answer(answer: AnswerValue) {
        if (this.#pending !== null) return null;
        const index = this.quiz.currentNumber - 1;
        const outcome = this.quiz.submitAnswer(answer);
        if (outcome) {
            if (outcome.correct) this.#pending = index;
            else this.#outcomes.set(index, false);
        }
        return outcome;
    }

    /** Idempotent: a duplicate/stale animation or input cannot award another fish. */
    resolveCatch(caught: boolean): boolean {
        if (this.#pending === null) return false;
        this.#outcomes.set(this.#pending, caught);
        this.#pending = null;
        return true;
    }

    snapshot(): ActivityProgress {
        return { quiz: this.quiz.snapshot(), fishing: { version: 1,
            outcomes: [...this.#outcomes.entries()].sort(([a], [b]) => a - b).map(([questionIndex, caught]) => ({ questionIndex, caught })),
            pendingQuestionIndex: this.#pending } };
    }

    summary(): QuizSummary {
        return { ...this.quiz.summary(), fishing: { caught: this.caughtCount, escaped: this.escapedCount } };
    }
}
