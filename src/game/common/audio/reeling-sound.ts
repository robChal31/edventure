/** A soft mechanical ratchet, eight teeth per crank turn. No timer or external audio asset. */
export const REELING_SOUND = {
    toothSeconds: 0.07,
    teeth: 8,
    gain: 0.07,
    attackSeconds: 0.015,
    releaseSeconds: 0.025,
    maxSeconds: 15,
} as const;

/** Deterministic PCM: rounded clicks over a quiet, seamlessly looping spool whirr. */
export function reelingSamples(sampleRate: number): Float32Array {
    const toothFrames = Math.max(1, Math.round(sampleRate * REELING_SOUND.toothSeconds));
    const samples = new Float32Array(toothFrames * REELING_SOUND.teeth);
    let random = 0x618eed;
    for (let i = 0; i < samples.length; i += 1) {
        const tooth = (i % toothFrames) / sampleRate;
        random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
        const noise = random / 0x80000000 - 1;
        const envelope = (1 - Math.exp(-tooth * 2200)) * Math.exp(-tooth * 230);
        const click = (Math.sin(2 * Math.PI * 950 * tooth) * 0.65 + noise * 0.35) * envelope;
        const turn = i / samples.length;
        const whirr = Math.sin(2 * Math.PI * 70 * turn) * 0.035 + Math.sin(2 * Math.PI * 140 * turn) * 0.012;
        samples[i] = click * 0.85 + whirr;
    }
    return samples;
}

const buffers = new WeakMap<AudioContext, AudioBuffer>();

/** Each hold owns one source. Release fades it out; stale/idempotent cleanup cannot stop a newer hold. */
export function playReelingLoop(audio: AudioContext | null): () => void {
    if (!audio || audio.state === "closed") return () => {};
    let source: AudioBufferSourceNode | undefined, gain: GainNode | undefined;
    let stopped = false, disconnected = false;
    const disconnect = () => {
        if (disconnected) return;
        disconnected = true;
        if (source) {
            source.onended = null;
            try { source.disconnect(); } catch { /* Audio is optional. */ }
        }
        try { gain?.disconnect(); } catch { /* Audio is optional. */ }
    };
    const kill = () => {
        try { source?.stop(); } catch { /* Already ended or never started. */ }
        disconnect();
    };
    try {
        let buffer = buffers.get(audio);
        if (!buffer) {
            const samples = reelingSamples(audio.sampleRate);
            buffer = audio.createBuffer(1, samples.length, audio.sampleRate);
            buffer.getChannelData(0).set(samples);
            buffers.set(audio, buffer);
        }
        source = audio.createBufferSource(); gain = audio.createGain();
        source.buffer = buffer; source.loop = true;
        const at = audio.currentTime;
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(REELING_SOUND.gain, at + REELING_SOUND.attackSeconds);
        source.connect(gain).connect(audio.destination);
        source.onended = disconnect;
        source.start(at);
        // Belt-and-braces ceiling if the game/browser is interrupted without a teardown.
        source.stop(at + REELING_SOUND.maxSeconds);
    } catch { kill(); return () => {}; }

    return () => {
        if (stopped || disconnected) return;
        stopped = true;
        // A suspended context must not play a delayed tail when it is later unlocked.
        if (audio.state !== "running") { kill(); return; }
        try {
            const at = audio.currentTime;
            gain!.gain.cancelScheduledValues(at);
            gain!.gain.setValueAtTime(Math.min(REELING_SOUND.gain, Math.max(0, gain!.gain.value)), at);
            gain!.gain.linearRampToValueAtTime(0, at + REELING_SOUND.releaseSeconds);
            source!.stop(at + REELING_SOUND.releaseSeconds + 0.005);
        } catch { kill(); }
    };
}
