import type { ActivityId } from "./types";

export type AnswerFeedbackCopy = { correct: string; incorrect: string; retry: string };

/** Short UI copy an activity uses for its own buttons, labels and status lines. */
export type ActivityCopy = {
    /** Quest board button for a quest that was never played. */
    startLabel: string;
    /** Main action button while the player is free (e.g. "🎣 CAST"). */
    actionLabel: string;
    /** Main action button while the activity waits for the player. */
    waitingActionLabel: string;
    /** Heading of the question card. */
    questionCue: string;
    /** Optional activity-specific hint for a typed answer. */
    shortAnswerHint?: string;
    /** Results-screen button to play the quest again. */
    playAgainLabel: string;
    /** Score line icon and label in the HUD, e.g. "🐟 2/5 caught". */
    scoreIcon: string;
    scoreLabel: string;
    answerFeedback?: AnswerFeedbackCopy;
    /** Status line per activity phase (phase names come from the activity). */
    status: Record<string, string>;
};

/** How to play an activity, shown to students and in the quiz editor. */
export type ActivityGuide = {
    goal: string;
    steps: string[];
    /** Key → what it does, e.g. ["Arrow keys", "Walk"]. */
    controls: Array<[string, string]>;
};

export type ActivityDefinition = {
    id: ActivityId;
    label: string;
    icon: string;
    /** Where in the world the activity happens (display only). */
    location: string;
    tagline: string;
    available: boolean;
    copy: ActivityCopy;
    guide: ActivityGuide;
    /** One short NPC story gives the activity a purpose before any controls/rules. */
    introStory: string;
    /** Brief how-to, kept in the optional reference rather than mixed into the story. */
    quickInstruction: string;
};

/**
 * The registry of playable activities. Each activity brings its own copy and
 * instructions; shared screens (quest board, HUD, quiz editor) read them from
 * here, so only the activity's map and copy know about its theme.
 * (Which map hosts an activity is decided by the game, see
 * `src/game/activities/activity-registry.ts`.)
 */
export const ACTIVITIES: ActivityDefinition[] = [
    {
        id: "fishing",
        introStory: "The village is sharing supper tonight, but our fish baskets are empty. Help me bring home a fresh catch!",
        quickInstruction: "Cast, then answer. Tap to reel against random fish pulls. Fill the meter to catch it; catches never change your score.",
        label: "Fishing",
        icon: "🎣",
        location: "Beach",
        tagline: "Reel against the fish's random pulls.",
        available: true,
        copy: {
            startLabel: "Play",
            actionLabel: "🎣 CAST",
            waitingActionLabel: "↩ REEL IN",
            questionCue: "🐟 FISH ON THE LINE!",
            playAgainLabel: "🎣 FISH AGAIN",
            scoreIcon: "🐟",
            scoreLabel: "caught",
            answerFeedback: { correct: "✔ CORRECT! REEL IT IN!", incorrect: "✘ THE FISH GOT AWAY…", retry: "" },
            status: {
                casting: "Casting…",
                waiting: "Waiting for a bite…",
                bite: "Something's biting!",
                reeling: "Reeling in…",
            },
        },
        guide: {
            goal: "Finish every question. Correct answers unlock reeling; catch results never change your academic score.",
            steps: [
                "Select the rod in the equipment slot, walk to the water's edge and face the water. The marker shows the landing point.",
                "Press F (or Space) to cast your line. The float must land on the water — sand, the pier and boats don't count.",
                "Wait until something bites. Press F to reel in early if you want to cast again.",
                "A question appears: answer it.",
                "Correct → reeling challenge. Wrong → the fish escapes and the right answer is shown.",
                "Tap F / Space or the button steadily to reel in. Fish pull at random; keep going to fill the meter.",
                "Enable Hold instead of tapping for a sustained-hold alternative. Enter toggles the hold when assistance is enabled.",
                "Full meter = fish caught. Empty meter or time runs out = fish escapes. Your answer stays correct; continue to the next question.",
                "The challenge waits for your first tap or assisted hold. Menus and background tabs pause it; Let fish go skips the catch without changing your score.",
            ],
            controls: [
                ["Arrow keys", "Walk"],
                ["Mouse click", "Walk to the clicked ground spot"],
                ["F or Space", "Use equipped tool (rod: cast / reel in)"],
                ["Tap F / Space", "Reeling: tap steadily; enable Hold instead of tapping to use a sustained hold."],
                ["Equipment slot", "Choose a tool; click it again to put it away"],
                ["1–4 or A–D", "Choose an answer"],
                ["T / F", "True or false"],
                ["Enter", "Submit a short answer"],
                ["Q", "Quest board (in the village)"],
            ],
        },
    },
    {
        id: "catching_bugs",
        introStory: "Crickets are nibbling the farmer's young crops! Help me gather them gently with a net so the plants can grow.",
        quickInstruction: "Approach a cricket with the net and answer. Correct? Start a seven-second chase: move, wait for a landing, then sweep with F / Space or CATCH.",
        label: "Catching Bugs",
        icon: "🦗",
        location: "Farm",
        tagline: "Answer, chase, and time your net sweep in the field.",
        available: true,
        copy: {
            startLabel: "Play",
            actionLabel: "CATCH",
            waitingActionLabel: "CATCH",
            questionCue: "🦗 CRICKET IN REACH!",
            shortAnswerHint: "PRESS ENTER TO ANSWER",
            playAgainLabel: "CATCH AGAIN",
            scoreIcon: "🦗",
            scoreLabel: "caught",
            answerFeedback: { correct: "✔ CORRECT! READY TO CHASE?", incorrect: "✘ THE CRICKET GOT AWAY…", retry: "Practice: cricket escaped, miss +1. Approach and catch it again to retry the same question." },
            status: {
                netting: "Swinging the net…",
                chasing: "Follow the cricket and time your sweep!",
                catching: "Cricket caught!",
                escaped: "Cricket escaped…",
                "round-transition": "Getting ready for the next round…",
            },
        },
        guide: {
            goal: "One cricket = one question, from any subject. Complete every question in the field, without barn lives.",
            steps: [
                "Enter the fenced field. Crickets wait at scattered safe spots marked ?. Each keeps its own question.",
                "Choose the net from the equipment slot. Approach a cricket: white corners = candidate, yellow = in reach. Press F / Space or CATCH.",
                "Read and answer without a timer. The feedback must close before any chase or escape begins.",
                "Correct: choose START CHASE when ready. You have seven seconds, including a short lead-in, to follow that same cricket through three short jumps.",
                "Watch it crouch and the grass rustle at its landing spot. Move with the arrows or D-pad. When it lands and its ring turns gold, press F / Space or CATCH to sweep. A missed sweep has a short recovery; keep chasing!",
                "Easy catch gives a wider net and shorter jumps. Skip chase lets it go. Catches are separate from your score: no reflex mistake changes your answer or adds a practice miss.",
                "Practice: wrong = miss +1. The cricket moves briefly then stops, without disappearing. Catch it again to retry the same question; only the final answer is scored.",
                "Assessment: one attempt per question. A wrong answer makes the cricket move and fade away; miss +1 and that question is completed.",
                "Cricket count follows the quiz, with up to 5 active each round. The last round uses the remaining questions; the farm size does not change.",
                "Only the optional chase is timed. Menus and background tabs pause it. Finish every question to complete the quiz, even if every cricket gets away. Switch tools only while free.",
            ],
            controls: [
                ["Arrow keys / D-pad", "Walk towards a cricket"],
                ["Mouse click", "Walk to the clicked ground spot"],
                ["F / Space / action button", "Net: open a nearby question; during a chase, sweep the marked cricket"],
                ["Equipment slot", "Choose a tool; click it again to put it away"],
                ["1–6 or A–F", "Choose an answer"],
                ["T / F", "True / false"],
                ["Enter", "Submit a short answer"],
                ["Q", "Quest board (in the village)"],
            ],
        },
    },
    {
        introStory: "The forest has fallen quiet, and the frogs have lost their song. Help me bring their voices back with a little flute music.",
        quickInstruction: "Play the flute on F by the altar and answer. Correct? Follow falling notes with D F J K or four touch pads for seven seconds. Your frog always joins.",
        id: "forest_serenade", label: "Forest Serenade", icon: "🪈", location: "Deep Forest",
        tagline: "Answer, then follow the falling notes. Each frog adds its voice to the forest.", available: true,
        copy: {
            startLabel: "Play", actionLabel: "PLAY", waitingActionLabel: "PLAY",
            questionCue: "A MELODY FOR THE FOREST", playAgainLabel: "PLAY ANOTHER MELODY",
            scoreIcon: "", scoreLabel: "frogs befriended",
            answerFeedback: { correct: "✔ LOVELY MELODY!", incorrect: "✘ THAT NOTE WAS OFF…", retry: "Practice: miss +1. Play again to retry this question with the same frog." },
            status: { tuning: "Preparing your melody…", resonating: "Follow the falling notes", serenading: "Playing the flute…", finale: "A short song for the forest…" },
        },
        guide: {
            goal: "Finish every question to complete the serenade. Correct answers bring their frogs around the altar hill; the closing song plays at any score.",
            steps: [
                "Frogs wait nearby, scattered and numbered in question order, one for every question.",
                "Choose the flute. Walk up the small stairs and stand in the marked clearing in front of the altar.",
                "Press F / Space or PLAY. Your character keeps playing the flute while you read and answer, with little musical notes.",
                "Read and answer at your own pace. The feedback closes before any rhythm begins.",
                "Correct: start Forest Resonance when ready. Notes fall down four lanes. Press D F J K on desktop, or tap the matching pad on mobile, when a note reaches the bright line. Seven seconds: one to prepare, six to play.",
                "Ten single notes, no holds or chords. Perfect and Good hits build your combo, bring your frog closer and light the altar; friends in the circle join the chorus. The tempo never speeds up.",
                "Missed beats never change your answer or take away your frog. Gentle timing widens the window; Skip rhythm invites it straight to the circle. Sound is optional.",
                "Menus and background tabs pause the performance. Wrong answers skip the rhythm: a sour melody plays and that frog stays put.",
                "Practice lets you retry the same question. Assessment records each answer once, including wrong answers.",
                "Finish all questions, then enjoy a short closing song before your results. Frog count never blocks completion or changes your academic score.",
            ],
            controls: [
                ["Arrow keys", "Walk"], ["Mouse click", "Walk to the clicked ground spot"],
                ["F or Space", "Play the equipped flute in the clearing"],
                ["D F J K / four touch pads", "Hit the matching lane when its note reaches the line"],
                ["Escape", "Pause the performance / open menu"],
                ["Equipment slot", "Choose a tool; click it again to put it away"], ["1–6 or A–F", "Choose an answer"],
                ["T / F", "True or false"], ["Enter / Space", "Activate the focused rhythm control"], ["Enter", "Submit a short answer"],
            ],
        },
    },
];

export function getActivity(id: ActivityId): ActivityDefinition {
    return ACTIVITIES.find((a) => a.id === id) ?? ACTIVITIES[0];
}
