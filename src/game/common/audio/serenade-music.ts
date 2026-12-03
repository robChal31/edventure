/** An original 3.6-second C-major closing phrase, not a looping/external soundtrack. */
export type SerenadeNote = { at: number; frequency: number; duration: number; gain: number; type: OscillatorType };
export const SERENADE_FINALE_DURATION_MS = 3800;

const melody = [
    [0, 523.25, 0.24], [0.27, 587.33, 0.24], [0.54, 659.25, 0.24], [0.81, 783.99, 0.45],
    [1.35, 659.25, 0.24], [1.62, 783.99, 0.24], [1.89, 1046.5, 0.48],
    [2.43, 783.99, 0.24], [2.7, 659.25, 0.24], [2.97, 523.25, 0.63],
] as const;
export const SERENADE_FINALE_NOTES: readonly SerenadeNote[] = [
    ...melody.flatMap(([at, frequency, duration]) => [
        { at, frequency, duration, gain: 0.052, type: "sine" as const },
        { at, frequency: frequency * 2, duration: duration * 0.85, gain: 0.006, type: "sine" as const },
    ]),
    ...[[0, 130.81], [0, 196], [0, 329.63], [1.35, 174.61], [1.35, 261.63], [1.35, 349.23],
        [2.7, 130.81], [2.7, 196], [2.7, 329.63]].map(([at, frequency]) => ({ at, frequency, duration: at === 2.7 ? 0.9 : 1.1, gain: 0.008, type: "triangle" as const })),
];

export const SERENADE_FINALE_BEATS: readonly number[] = [...new Set(SERENADE_FINALE_NOTES.map(note => Math.round(note.at * 1000)))].sort((a, b) => a - b);

export type SerenadeToneKind = "call" | "echo" | "guide" | "wrong";
/** A quiet frog call / flute reply; ensemble adds warmth, never speed or a loud looping choir. */
export function playSerenadeTone(audio: AudioContext | null, tone: number, kind: SerenadeToneKind, ensemble = 0): () => void {
    const pitches = [523.25, 587.33, 659.25, 783.99, 880];
    const pitch = kind === "wrong" ? 554.37 : pitches[Math.max(0, Math.min(4, Math.round(Number.isFinite(tone) ? tone : 0)))];
    const frequency = kind === "call" ? pitch / 2 : pitch;
    const gain = kind === "guide" ? 0.012 : kind === "wrong" ? 0.03 : 0.046;
    const notes: SerenadeNote[] = [
        { at: 0, frequency, duration: 0.23, gain, type: "sine" },
        { at: 0, frequency: frequency * 2, duration: 0.18, gain: gain * 0.12, type: "sine" },
    ];
    if (kind === "echo" && ensemble > 0) notes.push({ at: 0.035, frequency: pitch / 2, duration: 0.26,
        gain: 0.003 * Math.min(4, ensemble), type: "triangle" });
    return playNotes(audio, notes);
}

/** Resuming a paused finale plays only its remaining notes, never replays the opening. */
export function playSerenadeFinale(audio: AudioContext | null, offsetMs = 0): () => void {
    const offset = Math.max(0, Math.min(SERENADE_FINALE_DURATION_MS, Number.isFinite(offsetMs) ? offsetMs : 0)) / 1000;
    return playNotes(audio, SERENADE_FINALE_NOTES.filter(note => note.at >= offset).map(note => ({ ...note, at: note.at - offset })));
}

/** Audio is optional. Cancellation is idempotent and owns every scheduled voice. */
function playNotes(audio: AudioContext | null, notes: readonly SerenadeNote[]): () => void {
    if (!audio || audio.state === "closed") return () => {};
    const voices = new Set<{ oscillator: OscillatorNode; gain: GainNode }>();
    const cancel = () => {
        voices.forEach(({ oscillator, gain }) => {
            oscillator.onended = null;
            try { oscillator.stop(); } catch { /* Already ended. */ }
            oscillator.disconnect(); gain.disconnect();
        });
        voices.clear();
    };
    try {
        const start = audio.currentTime + 0.025;
        notes.forEach((note) => {
            const oscillator = audio.createOscillator(), gain = audio.createGain(), at = start + note.at;
            const voice = { oscillator, gain }; voices.add(voice);
            oscillator.type = note.type;
            oscillator.frequency.setValueAtTime(note.frequency, at);
            gain.gain.setValueAtTime(0.0001, at);
            gain.gain.exponentialRampToValueAtTime(note.gain, at + 0.035);
            gain.gain.setValueAtTime(note.gain * 0.7, at + note.duration * 0.5);
            gain.gain.exponentialRampToValueAtTime(0.0001, at + note.duration);
            oscillator.connect(gain).connect(audio.destination);
            oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); voices.delete(voice); };
            oscillator.start(at); oscillator.stop(at + note.duration + 0.025);
        });
    } catch { cancel(); }
    return cancel;
}
