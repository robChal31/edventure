/** The user's original reel recordings, shared by every hold (no synthesized replacement). */
export const REELING_SOUND = {
    urls: {
        smooth: "/assets/audio/sfx/action/smooth_reeling_sound.mp3",
        tense: "/assets/audio/sfx/action/tense_reeling_sound.mp3",
    },
    gain: 0.28,
    attackSeconds: 0.015,
    crossfadeSeconds: 0.07,
    releaseSeconds: 0.025,
    maxSeconds: 15,
} as const;

type ReelTone = keyof typeof REELING_SOUND.urls;
export type ReelingSound = { stop(): void; setTense(tense: boolean): void };
const silent = (): ReelingSound => ({ stop() {}, setTense() {} });
const cache = new WeakMap<AudioContext, Map<ReelTone, Promise<AudioBuffer | null>>>();

function sample(audio: AudioContext, tone: ReelTone): Promise<AudioBuffer | null> {
    const samples = cache.get(audio) ?? new Map<ReelTone, Promise<AudioBuffer | null>>();
    cache.set(audio, samples);
    const existing = samples.get(tone);
    if (existing) return existing;
    const pending = Promise.resolve().then(async () => {
        try {
            const response = await fetch(REELING_SOUND.urls[tone]);
            if (!response.ok) throw new Error("Reeling sound unavailable");
            return await audio.decodeAudioData(await response.arrayBuffer());
        } catch {
            // A later deliberate hold may retry a temporary loading/device failure.
            if (samples.get(tone) === pending) samples.delete(tone);
            return null;
        }
    });
    samples.set(tone, pending);
    return pending;
}

/** Warm both tiny recordings before the question/reel, without starting a voice. */
export async function preloadReelingSounds(audio: AudioContext | null): Promise<void> {
    if (!audio || audio.state === "closed") return;
    await Promise.all([sample(audio, "smooth"), sample(audio, "tense")]);
}

/** One hold owns both phase-aligned loops. Tension changes gains, never restarts a recording. */
export function playReelingLoop(audio: AudioContext | null, tense = false): ReelingSound {
    if (!audio || audio.state === "closed") return silent();
    type Voice = { source: AudioBufferSourceNode; gain: GainNode; tone: ReelTone };
    const voices = new Set<Voice>();
    let stopped = false, isTense = tense;
    const disconnect = (voice: Voice) => {
        if (!voices.delete(voice)) return;
        voice.source.onended = null;
        try { voice.source.disconnect(); } catch { /* Audio is optional. */ }
        try { voice.gain.disconnect(); } catch { /* Audio is optional. */ }
    };
    const kill = (voice: Voice) => {
        try { voice.source.stop(); } catch { /* Ended, closed or not started yet. */ }
        disconnect(voice);
    };
    const ramp = (voice: Voice, value: number, seconds: number) => {
        const parameter = voice.gain.gain, at = audio.currentTime;
        // Preserve an in-flight crossfade when rapidly crossing the zone edge.
        const current = Math.min(REELING_SOUND.gain, Math.max(0, parameter.value));
        parameter.cancelScheduledValues(at);
        parameter.setValueAtTime(current, at);
        parameter.linearRampToValueAtTime(value, at + seconds);
    };
    const mix = (seconds: number) => {
        const both = voices.size === 2;
        for (const voice of voices) {
            const audible = !both || voice.tone === (isTense ? "tense" : "smooth");
            try { ramp(voice, audible ? REELING_SOUND.gain : 0, seconds); }
            catch { kill(voice); }
        }
    };
    void Promise.all([sample(audio, "smooth"), sample(audio, "tense")]).then(buffers => {
        // Loading never owns the game clock. A released/old hold must not make a late sound.
        if (stopped || audio.state === "closed") return;
        const at = audio.currentTime;
        for (const [index, tone] of (["smooth", "tense"] as const).entries()) {
            if (!buffers[index]) continue;
            let source: AudioBufferSourceNode | undefined, gain: GainNode | undefined, voice: Voice | undefined;
            try {
                source = audio.createBufferSource(); gain = audio.createGain();
                voice = { source, gain, tone }; voices.add(voice);
                source.buffer = buffers[index]; source.loop = true;
                gain.gain.setValueAtTime(0, at);
                source.connect(gain).connect(audio.destination);
                const owned = voice;
                source.onended = () => disconnect(owned);
                source.start(at); source.stop(at + REELING_SOUND.maxSeconds);
            } catch {
                // Handle even a partially created node/device failure without blocking the catch.
                if (voice) kill(voice);
                else {
                    try { source?.stop(); } catch { /* Not started. */ }
                    try { source?.disconnect(); } catch { /* Optional. */ }
                    try { gain?.disconnect(); } catch { /* Optional. */ }
                }
            }
        }
        mix(REELING_SOUND.attackSeconds);
    }).catch(() => { for (const voice of voices) kill(voice); });

    return {
        setTense(value) {
            if (stopped || value === isTense) return;
            isTense = value; mix(REELING_SOUND.crossfadeSeconds);
        },
        stop() {
            if (stopped) return;
            stopped = true;
            for (const voice of voices) {
                // A suspended context must not play a delayed tail after its next unlock.
                if (audio.state !== "running") { kill(voice); continue; }
                try {
                    ramp(voice, 0, REELING_SOUND.releaseSeconds);
                    voice.source.stop(audio.currentTime + REELING_SOUND.releaseSeconds + 0.005);
                } catch { kill(voice); }
            }
        },
    };
}
