/** A dark, soft shoe/grass scuff, not a bright click or repeating drum beat. */
export const FOOTSTEP_SOUND = { duration: 0.09, gain: 0.022 } as const;
const samples = new WeakMap<AudioContext, AudioBuffer[]>();

function sample(audio: AudioContext, foot: number): AudioBuffer {
    let pair = samples.get(audio);
    if (!pair) { pair = []; samples.set(audio, pair); }
    if (pair[foot]) return pair[foot];
    const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * FOOTSTEP_SOUND.duration), audio.sampleRate);
    const data = buffer.getChannelData(0);
    let softNoise = 0;
    for (let i = 0; i < data.length; i++) {
        const t = i / audio.sampleRate;
        softNoise = softNoise * 0.78 + (Math.random() * 2 - 1) * 0.22;
        const sole = Math.sin(2 * Math.PI * (foot ? 106 : 98) * t) * Math.exp(-58 * t);
        data[i] = sole * 0.55 + softNoise * 0.45 * Math.exp(-25 * t);
    }
    pair[foot] = buffer; return buffer;
}

/** Never queue footsteps behind autoplay/decoding. A paused/old step stays silent. */
export function playFootstep(audio: AudioContext | null, foot = 0): () => void {
    if (!audio || audio.state !== "running") return () => {};
    let source: AudioBufferSourceNode | undefined, gain: GainNode | undefined, ended = false;
    const disconnect = () => {
        try { source?.disconnect(); } catch { /* A lost audio device is optional. */ }
        try { gain?.disconnect(); } catch { /* Already disconnected. */ }
    };
    const stop = () => {
        if (ended) return; ended = true;
        if (source) { source.onended = null; try { source.stop(); } catch { /* Already ended. */ } }
        disconnect();
    };
    try {
        source = audio.createBufferSource(); gain = audio.createGain();
        const side = foot % 2 === 1 ? 1 : 0, now = audio.currentTime;
        source.buffer = sample(audio, side);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(FOOTSTEP_SOUND.gain * (side ? 0.94 : 1), now + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + FOOTSTEP_SOUND.duration);
        source.connect(gain).connect(audio.destination);
        source.onended = () => { if (ended) return; ended = true; source!.onended = null; disconnect(); };
        source.start(now);
        return stop;
    } catch { stop(); return () => {}; }
}
