"use client";

import { useI18n } from "@/i18n/provider";
import { systemQuestText } from "@/i18n/system-quests";
import { useEffect, useLayoutEffect, useState } from "react";
import { getActivity } from "@/quiz/activities";
import { ActivityGuideDetails } from "@/components/ui/activity-guide";
import ActivityIcon from "@/components/ui/activity-icon";
import HudIcon from "@/components/ui/hud-icon";
import ScrollIcon from "@/components/ui/scroll-icon";
import { QUESTION_TYPES } from "@/quiz/question-types";
import type { PlayableQuiz, QuestionType, QuizMode } from "@/quiz/types";
import type { HubControls } from "../game-screen";

export type QuestInfo = {
    quizId: string;
    name: string;
    description: string;
    activityId: PlayableQuiz["activityId"];
    mode?: QuizMode;
    questionCount: number;
    questionTypes: QuestionType[];
    attempts: number;
    bestScore: number | null;
};

type QuestBoardProps = {
    controls: HubControls;
    quests: QuestInfo[];
    /** Builds the playable snapshot when the student picks a quest. */
    buildQuiz: (quizId: string) => PlayableQuiz | null;
    autoOpen?: boolean;
};

/**
 * The village quest board: lists the quizzes assigned to the student.
 * Picking one travels to the activity's map (e.g. the beach for fishing).
 */
export default function QuestBoard({ controls, quests, buildQuiz, autoOpen = false }: QuestBoardProps) {
    const { t } = useI18n();
    const [open, setOpen] = useState(autoOpen && quests.length > 0);
    const { setOverlayOpen } = controls;
    const pending = quests.filter((quest) => quest.attempts === 0).length;

    useLayoutEffect(() => {
        setOverlayOpen(open);
    }, [open, setOverlayOpen]);

    useLayoutEffect(() => () => setOverlayOpen(false), [setOverlayOpen]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest("input, textarea, [contenteditable='true']")) return;
            if (event.key === "q" || event.key === "Q") {
                setOpen((value) => !value);
            } else if (event.key === "Escape") {
                setOpen(false);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const start = (quizId: string) => {
        const quiz = buildQuiz(quizId);
        if (!quiz || !controls.ready) return;
        setOpen(false);
        controls.startQuiz(quiz);
    };

    return (
        <>
            <div className="hub-quest-trigger absolute right-2 top-16 sm:right-3 sm:top-[68px]">
                <button
                    type="button"
                    tabIndex={-1}
                    aria-label={t("Quest board")}
                    title={t("Quest board")}
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setOpen(true)}
                    className="hub-quest-button relative flex min-h-10 items-center gap-1.5 rounded-md bg-slate-900/90 px-2.5 py-1.5 font-pixel text-[8px] tracking-wide text-amber-100"
                >
                    <ScrollIcon size={16} />{t("QUESTS")}<span className="ml-0.5 hidden border-l border-slate-600/70 pl-1.5 text-[7px] text-slate-400 sm:inline">Q</span>
                    {pending > 0 && (
                        <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full border border-slate-950 bg-rose-400 px-1 text-[8px] text-slate-950">
                            {pending}
                        </span>
                    )}
                </button>
            </div>


            {open && (
                <div
                    className="lw-fade-in absolute inset-0 z-20 flex items-end justify-center bg-slate-950/60 p-2 sm:items-center sm:p-6"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) setOpen(false);
                    }}
                >
                    <div
                        role="dialog"
                        aria-label={t("Quest board")}
                        className="lw-pop-in relative flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border-4 border-amber-900 bg-[#5b3a1e] shadow-[0_10px_0_rgba(0,0,0,0.45)]"
                    >
                        <div className="flex items-center justify-between border-b-4 border-amber-950/60 bg-[#4a2f17] px-5 py-3">
                            <h2 className="flex items-center gap-2 font-pixel text-sm text-amber-200"><ScrollIcon size={24} />{t("QUEST BOARD")}</h2>
                            <button
                                type="button"
                                onClick={() => setOpen(false)}
                                className="flex h-9 w-9 items-center justify-center rounded text-amber-200 hover:bg-amber-950/40"
                                aria-label={t("Close quest board")}
                            >
                                <HudIcon name="close" size={18} />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4">
                            {quests.length === 0 ? (
                                <div className="rounded-xl bg-amber-50 p-6 text-center text-amber-950">
                                    <div className="text-4xl" aria-hidden>🌴</div>
                                    <p className="mt-2 font-pixel text-[10px]">{t("NO QUESTS YET")}</p>
                                    <p className="mt-2 text-sm">{t("Your teacher hasn't assigned a quiz yet. Explore the village while you wait!")}</p>
                                </div>
                            ) : (
                                <ul className="grid gap-3">
                                    {quests.map((quest) => (
                                        <QuestCard key={quest.quizId} quest={quest} onStart={() => start(quest.quizId)} disabled={!controls.ready} />
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}

function QuestCard({
    quest,
    onStart,
    disabled,
}: {
    quest: QuestInfo;
    onStart: () => void;
    disabled: boolean;
}) {
    const { t } = useI18n();
    const activity = getActivity(quest.activityId);
    const isNew = quest.attempts === 0;

    return (
        <li className="relative rounded-xl border-b-4 border-amber-300 bg-amber-50 p-4 text-amber-950 shadow">
            {isNew && (
                <span className="absolute -right-1 -top-2 rotate-3 rounded bg-rose-500 px-2 py-1 font-pixel text-[8px] text-white shadow">{t("NEW!")}</span>
            )}
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <h3 className="font-pixel text-[11px] leading-relaxed">{systemQuestText(quest.quizId, "name", quest.name, t)}</h3>
                    {quest.description && (
                        <p className="mt-1 text-sm text-amber-900/80">{systemQuestText(quest.quizId, "description", quest.description, t)}</p>
                    )}
                    <div className="mt-2">
                        <ActivityGuideDetails activity={activity} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                        <span className="inline-flex items-center gap-1.5 rounded bg-sky-200 px-2 py-0.5 text-sky-900">
                            <ActivityIcon activityId={quest.activityId} size={20} />
                            {t(activity.label)} · {t(activity.location)}
                        </span>
                        <span className="rounded bg-amber-200 px-2 py-0.5">
                            {t("{count} question{suffix}", { count: quest.questionCount, suffix: quest.questionCount === 1 ? "" : "s" })}
                        </span>
                        {(quest.activityId === "catching_bugs" || quest.activityId === "forest_serenade") && (
                            <span className="rounded bg-emerald-100 px-2 py-0.5 text-emerald-900">
                                {quest.mode === "practice" ? t("Practice") : t("Assessment")}
                            </span>
                        )}
                        {quest.questionTypes.map((type) => (
                            <span key={type} title={t(QUESTION_TYPES[type].label)} className="rounded bg-white px-1.5 py-0.5">
                                {QUESTION_TYPES[type].icon}
                            </span>
                        ))}
                    </div>
                    {!isNew && (
                        <p className="mt-2 text-xs text-amber-900">{t("⭐ Best:")}{" "}<strong>{quest.bestScore ?? 0}%</strong>{" "}{t("· played")}{" "}{quest.attempts}×
                        </p>
                    )}
                </div>
                <button
                    type="button"
                    onClick={onStart}
                    disabled={disabled}
                    className="pixel-btn flex items-center justify-center gap-2 self-center rounded-lg bg-emerald-500 px-4 py-3 font-pixel text-[10px] text-emerald-950 disabled:opacity-50"
                ><HudIcon name="play" size={16} />{t("Play")}</button>
            </div>
        </li>
    );
}
