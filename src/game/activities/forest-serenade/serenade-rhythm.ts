/** Optional four-lane performance. No Phaser, audio, wall clock, grading or persistence. */
export const SERENADE_RHYTHM_KEYS = ["D", "F", "J", "K"] as const;
export const SERENADE_RHYTHM_RULES = {
    noteAt: [1400, 1960, 2520, 3080, 3640, 4200, 4760, 5320, 5880, 6440],
    countInMs: 1000,
    approachMs: 1250,
    durationMs: 7000,
    perfectWindowMs: 90,
    hitWindowMs: 220,
    gentleWindowMs: 300,
    minTapIntervalMs: 120,
} as const;

export type RhythmResponse = "waiting" | "perfect" | "good" | "missed";
export type RhythmNote = { lane: number; atMs: number };
export type RhythmFeedback = { lane: number; kind: "perfect" | "good" | "missed" | "offbeat"; atMs: number };
export type SerenadeRhythmState = {
    id: string;
    questionIndex: number;
    stage: "ready" | "count-in" | "playing" | "complete";
    elapsedMs: number;
    notes: readonly RhythmNote[];
    responses: readonly RhythmResponse[];
    cues: number;
    hits: number;
    perfects: number;
    combo: number;
    bestCombo: number;
    offbeats: number;
    feedback: RhythmFeedback | null;
    gentle: boolean;
    paused: boolean;
    skipped: boolean;
};
export type SerenadeRhythmInput =
    | { type: "start" }
    | { type: "tap"; lane: number }
    | { type: "gentle"; enabled: boolean }
    | { type: "pause"; paused: boolean }
    | { type: "skip" };
export type SerenadeRhythmEvent =
    | { type: "start" | "finish" }
    | { type: "cue" | "hit" | "miss"; index: number };
const phrases = [
    [0, 1, 2, 3, 2, 1, 0, 2, 1, 3], [2, 0, 1, 3, 1, 2, 3, 0, 2, 1],
    [3, 2, 0, 1, 2, 3, 1, 0, 3, 2], [1, 3, 2, 0, 1, 0, 3, 2, 0, 1],
] as const;
export function rhythmWindow(state: SerenadeRhythmState): number {
    return state.gentle ? SERENADE_RHYTHM_RULES.gentleWindowMs : SERENADE_RHYTHM_RULES.hitWindowMs;
}
/** At progress 1 the note's center meets the hit line. Visuals never adjudicate a hit. */
export function rhythmNotePosition(state: SerenadeRhythmState, index: number): { visible: boolean; progress: number; open: boolean } {
    const note = state.notes[index], distance = note ? note.atMs - state.elapsedMs : Infinity;
    const active = state.stage === "count-in" || state.stage === "playing";
    return { visible: active && state.responses[index] === "waiting" && distance <= SERENADE_RHYTHM_RULES.approachMs && distance >= -rhythmWindow(state),
        progress: 1 - distance / SERENADE_RHYTHM_RULES.approachMs, open: active && state.responses[index] === "waiting" && Math.abs(distance) <= rhythmWindow(state) };
}

export class SerenadeRhythm {
    #state: SerenadeRhythmState;
    #events: SerenadeRhythmEvent[] = [];
    #lastTap = [-Infinity, -Infinity, -Infinity, -Infinity];
    constructor(id: string, questionIndex: number, seed = id) {
        let hash = 2166136261;
        for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619) >>> 0;
        this.#state = { id, questionIndex, stage: "ready", elapsedMs: 0,
            notes: SERENADE_RHYTHM_RULES.noteAt.map((atMs, i) => ({ atMs, lane: phrases[hash % phrases.length][i] })),
            responses: SERENADE_RHYTHM_RULES.noteAt.map(() => "waiting"), cues: 0, hits: 0, perfects: 0, combo: 0, bestCombo: 0,
            offbeats: 0, feedback: null, gentle: false, paused: false, skipped: false };
    }
    snapshot(): SerenadeRhythmState {
        return { ...this.#state, notes: this.#state.notes.map(note => ({ ...note })), responses: [...this.#state.responses], feedback: this.#state.feedback ? { ...this.#state.feedback } : null };
    }
    drainEvents(): SerenadeRhythmEvent[] { const events = this.#events; this.#events = []; return events; }
    input(input: SerenadeRhythmInput): void {
        const s = this.#state, rules = SERENADE_RHYTHM_RULES;
        if (input.type === "pause") { s.paused = input.paused; return; }
        if (s.paused || s.stage === "complete") return;
        if (input.type === "gentle") { s.gentle = input.enabled; return; }
        if (input.type === "skip") { s.skipped = true; this.#finish(); return; }
        if (input.type === "tap" && (!Number.isInteger(input.lane) || input.lane < 0 || input.lane >= SERENADE_RHYTHM_KEYS.length)) return;
        if (s.stage === "ready") { s.stage = "count-in"; this.#events.push({ type: "start" }); return; }
        if (input.type === "start" || s.stage !== "playing" || s.elapsedMs - this.#lastTap[input.lane] + 1e-6 < rules.minTapIntervalMs) return;
        this.#lastTap[input.lane] = s.elapsedMs;
        const nearest = s.notes.map((note, index) => ({ index, distance: note.lane === input.lane && s.responses[index] === "waiting" ? Math.abs(note.atMs - s.elapsedMs) : Infinity }))
            .sort((a, b) => a.distance - b.distance)[0];
        if (nearest && nearest.distance <= rhythmWindow(s) + 1e-6) {
            const kind = nearest.distance <= rules.perfectWindowMs + 1e-6 ? "perfect" : "good";
            s.responses = s.responses.map((response, index) => index === nearest.index ? kind : response);
            s.hits++; if (kind === "perfect") s.perfects++;
            s.combo++; s.bestCombo = Math.max(s.bestCombo, s.combo);
            s.feedback = { kind, lane: input.lane, atMs: s.elapsedMs };
            this.#events.push({ type: "hit", index: nearest.index });
        } else {
            s.offbeats++; s.combo = 0; s.feedback = { lane: input.lane, kind: "offbeat", atMs: s.elapsedMs };
        }
    }
    update(deltaMs: number): SerenadeRhythmState {
        const s = this.#state, rules = SERENADE_RHYTHM_RULES;
        if (s.paused || s.stage === "ready" || s.stage === "complete" || !Number.isFinite(deltaMs) || deltaMs <= 0) return this.snapshot();
        s.elapsedMs = Math.min(rules.durationMs, s.elapsedMs + Math.min(deltaMs, 100));
        if (s.elapsedMs + 1e-6 >= rules.countInMs) s.stage = "playing";
        while (s.cues < s.notes.length && s.elapsedMs + 1e-6 >= s.notes[s.cues].atMs) this.#events.push({ type: "cue", index: s.cues++ });
        s.responses = s.responses.map((response, index) => {
            if (response !== "waiting" || s.elapsedMs <= s.notes[index].atMs + rhythmWindow(s) + 1e-6) return response;
            s.combo = 0; s.feedback = { lane: s.notes[index].lane, kind: "missed", atMs: s.elapsedMs };
            this.#events.push({ type: "miss", index }); return "missed";
        });
        if (s.elapsedMs + 1e-6 >= rules.durationMs) { s.elapsedMs = rules.durationMs; this.#finish(); }
        return this.snapshot();
    }
    #finish(): void { this.#state.stage = "complete"; this.#events.push({ type: "finish" }); }
}
