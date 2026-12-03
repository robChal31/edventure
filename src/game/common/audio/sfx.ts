/**
 * Optional WebAudio effects: short synthesized accents and the original reel recordings.
 * Falls back silently if the AudioContext is unavailable (e.g. before
 * the first user gesture or in a non-audio environment).
 */

import { playSerenadeFinale, playSerenadeTone, type SerenadeToneKind } from "./serenade-music";
import { playReelingLoop, preloadReelingSounds, type ReelingSound } from "./reeling-sound";
import { playFootstep } from "./footstep-sound";

let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
    try {
        if (typeof window === "undefined") return null;
        const Ctor =
            window.AudioContext ??
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
                .webkitAudioContext;
        if (!Ctor) return null;
        if (!ctx) ctx = new Ctor();
        if (ctx.state === "suspended") {
            void ctx.resume().catch(() => undefined);
        }
        return ctx;
    } catch {
        return null;
    }
}

function tone(
    freqFrom: number,
    freqTo: number,
    duration: number,
    type: OscillatorType,
    gain = 0.06,
    when = 0
): () => void {
    const audio = getCtx();
    if (!audio) return () => {};
    try {
        const t0 = audio.currentTime + when;
        const osc = audio.createOscillator();
        const g = audio.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freqFrom, t0);
        osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqTo), t0 + duration);
        g.gain.setValueAtTime(gain, t0);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
        osc.connect(g).connect(audio.destination);
        let cancelled = false;
        const disconnect = () => { osc.disconnect(); g.disconnect(); };
        osc.onended = disconnect;
        osc.start(t0); osc.stop(t0 + duration + 0.02);
        return () => {
            if (cancelled) return; cancelled = true; osc.onended = null;
            try { osc.stop(); } catch { /* Already ended. */ }
            disconnect();
        };
    } catch { return () => {}; }
}

function noise(duration: number, gain = 0.05, when = 0): () => void {
    const audio = getCtx();
    if (!audio) return () => {};
    try {
        const t0 = audio.currentTime + when;
        const frames = Math.floor(audio.sampleRate * duration);
        const buffer = audio.createBuffer(1, frames, audio.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < frames; i++) {
            data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
        }
        const src = audio.createBufferSource();
        src.buffer = buffer;
        const g = audio.createGain();
        g.gain.setValueAtTime(gain, t0);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
        src.connect(g).connect(audio.destination);
        let cancelled = false;
        const disconnect = () => { src.disconnect(); g.disconnect(); };
        src.onended = disconnect; src.start(t0);
        return () => {
            if (cancelled) return; cancelled = true; src.onended = null;
            try { src.stop(); } catch { /* Already ended. */ }
            disconnect();
        };
    } catch { return () => {}; }
}

function stopTogether(stops: (() => void)[]): () => void { return () => stops.forEach(stop => stop()); }

export const sfx = {
    /** Prime audio during a real pointer/key gesture before delayed quiz feedback (mobile autoplay). */
    unlock(): void { void getCtx(); },
    /** Quiet, non-looping and owned by the moving player. Suspended audio drops it. */
    footstep(foot = 0): () => void { return playFootstep(getCtx(), foot); },
    cast(): void {
        tone(500, 180, 0.18, "sine", 0.05);
        noise(0.12, 0.03, 0.05);
    },
    splash(): void {
        noise(0.25, 0.06);
        tone(300, 90, 0.2, "sine", 0.04);
    },
    /** The bait hit sand / wood instead of water. */
    thud(): void {
        noise(0.08, 0.05);
        tone(170, 70, 0.12, "triangle", 0.06);
    },
    /** Reel ratchet clicks. */
    reel(): void {
        [0, 0.07, 0.14, 0.21].forEach((when) =>
            tone(1100, 800, 0.03, "square", 0.02, when)
        );
    },
    /** Fetch/decode the user's reel recordings early; warming never plays a sound. */
    prepareReeling(): void { void preloadReelingSounds(getCtx()); },
    /** Sustained, owned recordings while holding; caller stops them on release/pause. */
    reelingLoop(tense = false): ReelingSound { return playReelingLoop(getCtx(), tense); },
    bite(): void {
        tone(700, 900, 0.08, "square", 0.05);
        tone(900, 1200, 0.08, "square", 0.05, 0.09);
    },
    correct(): void {
        tone(523, 523, 0.1, "triangle", 0.06);
        tone(659, 659, 0.1, "triangle", 0.06, 0.1);
        tone(784, 784, 0.16, "triangle", 0.07, 0.2);
    },
    /** A light net whoosh and bright capture chirps, separate from the generic answer chord. */
    capture(): () => void {
        return stopTogether([noise(0.12, 0.025), tone(340, 1100, 0.14, "sine", 0.045),
            tone(1318, 1568, 0.11, "triangle", 0.045, 0.12), tone(1568, 2093, 0.18, "triangle", 0.035, 0.24)]);
    },
    /** Owned, quiet cricket cues. Visual telegraphs remain sufficient with sound disabled. */
    cricketHop(last = false): () => void {
        return stopTogether([tone(1400, 1900, 0.065, "sine", 0.018), tone(last ? 2200 : 1700, 2400, 0.07, "sine", 0.014, 0.08)]);
    },
    netSweep(): () => void { return noise(0.13, 0.025); },
    /** Wet pop + upward glissando follows the fish's original leap animation. */
    fishLeap(): void {
        noise(0.2, 0.045);
        tone(190, 880, 0.28, "sine", 0.06);
        tone(880, 1318, 0.16, "triangle", 0.035, 0.22);
    },
    wrong(): void {
        tone(220, 160, 0.16, "sawtooth", 0.05);
        tone(160, 110, 0.22, "sawtooth", 0.05, 0.14);
    },
    escape(): () => void {
        return stopTogether([noise(0.2, 0.05), tone(400, 120, 0.25, "sine", 0.04, 0.05)]);
    },
    /** Breath-like sine notes: a short consonant phrase, not an external/unlicensed track. */
    flute(success: boolean): void {
        const notes = success ? [523.25, 659.25, 783.99, 1046.5, 783.99] : [554.37, 523.25, 369.99, 349.23];
        notes.forEach((note, index) => {
            tone(note, success ? note : note * 0.91, 0.25, "sine", 0.065, index * 0.19);
            tone(note * 2, note * 2, 0.18, "sine", 0.009, index * 0.19);
        });
    },
    /** Forest-only closing music; other activities retain their existing completion chime. */
    serenadeFinale(offsetMs = 0): () => void { return playSerenadeFinale(getCtx(), offsetMs); },
    serenadeTone(tone: number, kind: SerenadeToneKind, ensemble = 0): () => void { return playSerenadeTone(getCtx(), tone, kind, ensemble); },
    pickup(): void { tone(659, 1046, 0.12, "triangle", 0.04); },
    complete(): void {
        const notes = [523, 659, 784, 1046];
        notes.forEach((n, i) => tone(n, n, 0.14, "triangle", 0.07, i * 0.12));
    },
};
