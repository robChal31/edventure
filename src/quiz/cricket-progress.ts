import { gradeAnswer } from "./grading";
import type { AnswerValue, CricketCatchSummary, Question } from "./types";

/** Only outcomes/one pending invitation persist. Positions, clocks and input IDs do not. */
export type CricketProgress = {
    version: 1;
    outcomes: { questionIndex: number; caught: boolean }[];
    pendingQuestionIndex: number | null;
};
export function sanitizeCricketProgress(raw: unknown, answers: readonly { questionIndex: number; answer: AnswerValue }[], questions: readonly Question[]): CricketProgress | null {
    if (!raw || typeof raw !== "object") return null;
    const value = raw as Record<string, unknown>;
    if (value.version !== 1 || !Array.isArray(value.outcomes) || value.outcomes.length > answers.length) return null;
    const answered = new Map(answers.map(entry => [entry.questionIndex, entry.answer])), seen = new Set<number>();
    const outcomes: CricketProgress["outcomes"] = [];
    for (const rawOutcome of value.outcomes) {
        if (!rawOutcome || typeof rawOutcome !== "object") return null;
        const { questionIndex, caught } = rawOutcome as Record<string, unknown>;
        if (!Number.isSafeInteger(questionIndex) || typeof caught !== "boolean") return null;
        const index = questionIndex as number, answer = answered.get(index);
        if (!answer || !questions[index] || seen.has(index) || (caught && !gradeAnswer(questions[index], answer))) return null;
        seen.add(index); outcomes.push({ questionIndex: index, caught });
    }
    const pending = value.pendingQuestionIndex;
    if (pending !== null) {
        if (!Number.isSafeInteger(pending)) return null;
        const index = pending as number, answer = answered.get(index);
        if (!answer || !questions[index] || seen.has(index) || !gradeAnswer(questions[index], answer)) return null;
        seen.add(index);
    }
    if (seen.size !== answered.size) return null;
    return { version: 1, outcomes: outcomes.sort((a, b) => a.questionIndex - b.questionIndex), pendingQuestionIndex: pending as number | null };
}
export function sanitizeCricketCatchSummary(raw: unknown, total: number, correct: number): CricketCatchSummary | null {
    if (!raw || typeof raw !== "object") return null;
    const { caught, escaped } = raw as Record<string, unknown>;
    if (!Number.isSafeInteger(caught) || !Number.isSafeInteger(escaped) || (caught as number) < 0 || (escaped as number) < 0 ||
        (caught as number) > correct || (caught as number) + (escaped as number) !== total) return null;
    return { caught: caught as number, escaped: escaped as number };
}
