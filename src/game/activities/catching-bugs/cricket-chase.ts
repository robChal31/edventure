import { CATCH_RANGE, CRICKET_RADIUS, type CricketField, type Point } from "./cricket-motion";

export const CRICKET_CHASE_RULES = {
    durationMs: 7000, countInMs: 800, hopAt: [800, 3000, 5100], warningMs: 430,
    hopMs: 440, cooldownMs: 580, reach: CATCH_RANGE, easyReach: 40,
} as const;
export type CricketChaseInput = { type: "start" | "sweep" | "skip" } | { type: "easy"; enabled: boolean } | { type: "pause"; paused: boolean };
export type CricketChaseResult = "caught" | "escaped" | "skipped";
export type CricketChaseState = {
    id: string; questionIndex: number; stage: "ready" | "count-in" | "chasing" | "complete";
    elapsedMs: number; position: Point; destination: Point | null; height: number;
    pose: "resting" | "crouching" | "hopping"; hops: number; attempts: number;
    cooldownMs: number; inReach: boolean; canCatch: boolean; easy: boolean; paused: boolean;
    feedback: { kind: "closer" | "airborne" | "miss" | "caught"; atMs: number } | null;
    result: CricketChaseResult | null;
};
export type CricketChaseEvent = { type: "start" | "warning" | "hop" | "land" | "finish" } | { type: "sweep"; caught: boolean };
type Leg = { index: number; from: Point; to: Point; started: boolean };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** No scene, wall clock or grading. A committed landing never homes in on a moving player. */
export class CricketChase {
    #state: CricketChaseState;
    #events: CricketChaseEvent[] = [];
    #leg: Leg | null = null;
    #nextHop = 0;
    #cooldownUntil = 0;
    #seed = 0;
    constructor(id: string, questionIndex: number, private field: CricketField, origin: Point,
        private safe: (point: Point) => boolean = () => true, seed = id) {
        for (let i = 0; i < seed.length; i++) this.#seed = (Math.imul(this.#seed, 31) + seed.charCodeAt(i)) >>> 0;
        this.#state = { id, questionIndex, stage: "ready", elapsedMs: 0, position: { ...origin }, destination: null,
            height: 0, pose: "resting", hops: 0, attempts: 0, cooldownMs: 0, inReach: false, canCatch: false,
            easy: false, paused: false, feedback: null, result: null };
    }
    snapshot(): CricketChaseState {
        const s = this.#state;
        return { ...s, position: { ...s.position }, destination: s.destination ? { ...s.destination } : null, feedback: s.feedback ? { ...s.feedback } : null };
    }
    drainEvents(): CricketChaseEvent[] { const events = this.#events; this.#events = []; return events; }
    input(input: CricketChaseInput, player: Point): void {
        const s = this.#state;
        if (input.type === "pause") { s.paused = input.paused; return; }
        if (s.paused || s.stage === "complete") return;
        if (input.type === "easy") { s.easy = input.enabled; this.#reach(player); return; }
        if (input.type === "skip") { this.#finish("skipped"); return; }
        if (s.stage === "ready") {
            if (input.type !== "start") return;
            s.stage = "count-in"; s.pose = "crouching"; this.#events.push({ type: "start" });
            this.#plan(player); return;
        }
        if (input.type !== "sweep" || s.stage !== "chasing" || s.cooldownMs > 0 || !this.#valid(player)) return;
        this.#reach(player);
        const caught = s.canCatch;
        s.attempts++; this.#cooldownUntil = s.elapsedMs + CRICKET_CHASE_RULES.cooldownMs;
        s.cooldownMs = CRICKET_CHASE_RULES.cooldownMs;
        s.feedback = { kind: caught ? "caught" : !s.inReach ? "closer" : s.pose === "hopping" ? "airborne" : "miss", atMs: s.elapsedMs };
        this.#events.push({ type: "sweep", caught });
        if (caught) this.#finish("caught"); else s.canCatch = false;
    }
    update(delta: number, player: Point): CricketChaseState {
        const s = this.#state, r = CRICKET_CHASE_RULES;
        if (s.paused || s.stage === "complete" || s.stage === "ready" || !Number.isFinite(delta) || delta <= 0) return this.snapshot();
        s.elapsedMs = Math.min(r.durationMs, s.elapsedMs + Math.min(delta, 100));
        s.cooldownMs = Math.max(0, this.#cooldownUntil - s.elapsedMs);
        if (s.elapsedMs >= r.countInMs) s.stage = "chasing";
        if (!this.#leg && this.#nextHop < r.hopAt.length && s.elapsedMs >= r.hopAt[this.#nextHop] - r.warningMs) this.#plan(player);
        const leg = this.#leg;
        if (leg) {
            const t = Math.max(0, Math.min(1, (s.elapsedMs - r.hopAt[leg.index]) / r.hopMs));
            if (s.elapsedMs < r.hopAt[leg.index]) s.pose = "crouching";
            else {
                if (!leg.started) { leg.started = true; s.hops++; this.#events.push({ type: "hop" }); }
                const eased = (1 - Math.cos(t * Math.PI)) / 2;
                s.pose = "hopping"; s.height = Math.sin(t * Math.PI) * 10;
                s.position = { x: leg.from.x + (leg.to.x - leg.from.x) * eased, y: leg.from.y + (leg.to.y - leg.from.y) * eased };
                if (t >= 1) {
                    s.position = { ...leg.to }; s.pose = "resting"; s.height = 0; s.destination = null;
                    this.#leg = null; this.#nextHop++; this.#events.push({ type: "land" });
                }
            }
        }
        this.#reach(player);
        if (s.elapsedMs >= r.durationMs) this.#finish("escaped");
        return this.snapshot();
    }
    #valid(point: Point): boolean { return Number.isFinite(point.x) && Number.isFinite(point.y); }
    #reach(player: Point): void {
        const s = this.#state;
        s.inReach = this.#valid(player) && distance(s.position, player) <= (s.easy ? CRICKET_CHASE_RULES.easyReach : CRICKET_CHASE_RULES.reach);
        s.canCatch = s.stage === "chasing" && s.hops > 0 && s.pose !== "hopping" && s.cooldownMs <= 0 && s.inReach;
    }
    #plan(player: Point): void {
        const s = this.#state, from = { ...s.position }, index = this.#nextHop;
        // Choose among finite, short, traversable routes. All samples must fit the
        // original field and clear padded map solids / other crickets.
        const base = this.#valid(player) ? Math.atan2(from.y - player.y, from.x - player.x) : 0;
        const offset = ((this.#seed + index * 3) % 2 ? 1 : -1) * (index === 0 ? 0.28 : 0.85);
        const angles = [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, Math.PI];
        let to = from;
        outer: for (const length of (s.easy ? [42, 32, 22] : [58, 46, 30])) for (const turn of angles) {
            const angle = base + offset + turn, point = { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
            if (this.#pathSafe(from, point)) { to = point; break outer; }
        }
        this.#leg = { index, from, to: { ...to }, started: false };
        s.destination = { ...to }; s.pose = "crouching";
        this.#events.push({ type: "warning" });
    }
    #pathSafe(from: Point, to: Point): boolean {
        const f = this.field, margin = CRICKET_RADIUS + 4, steps = Math.max(1, Math.ceil(distance(from, to) / 4));
        for (let i = 1; i <= steps; i++) {
            const p = { x: from.x + (to.x - from.x) * i / steps, y: from.y + (to.y - from.y) * i / steps };
            if (p.x < f.x + margin || p.x > f.x + f.width - margin || p.y < f.y + margin || p.y > f.y + f.height - margin || !this.safe(p)) return false;
        }
        return true;
    }
    #finish(result: CricketChaseResult): void {
        const s = this.#state;
        s.result = result; s.stage = "complete"; s.canCatch = false; s.height = 0; s.pose = "resting"; s.destination = null;
        this.#events.push({ type: "finish" });
    }
}
