"use client";
import { useI18n } from "@/i18n/provider";
import type { ActivityDefinition } from "@/quiz/activities";
import Modal from "@/components/ui/modal";
import PixelButton from "@/components/ui/pixel-button";
import ActivityDialogue from "@/components/ui/activity-dialogue";
import { WORLD_HELP_TIPS } from "@/quiz/activity-dialogue";
import HudIcon from "@/components/ui/hud-icon";
import QuestionIcon from "@/components/ui/question-icon";

export default function GameHelp({ open, onClose, activity, suspended = false }: { open: boolean; onClose: () => void; activity?: ActivityDefinition; suspended?: boolean }) {
    const { t } = useI18n();
    const controls = [
        { id: "movement", keys: <span className="inline-flex items-center gap-0.5"><HudIcon name="arrowUp" size={16} /><HudIcon name="arrowDown" size={16} /><HudIcon name="arrowLeft" size={16} /><HudIcon name="arrowRight" size={16} /></span>, label: "Walk / use the on-screen D-pad" },
        { id: "click", keys: <span className="flex items-center justify-center"><HudIcon name="pointer" size={20} /></span>, label: "Walk to the clicked ground spot" },
        { id: "action", keys: "F / Space", label: "Use equipped tool" },
        { id: "equipment", keys: t("Equipment slot"), label: "Choose a tool; click it again to put it away" },
        { id: "quests", keys: "Q", label: "Open the Quest Board in the village" },
    ];
    if (activity) return <ActivityDialogue activity={activity} open={open} onClose={onClose} suspended={suspended} includeWorldTips finishLabel="Continue" />;
    // General village reference stays a normal Help modal; only activity instructions are dialogues.
    return <Modal open={open && !suspended} title={<span className="inline-flex items-center gap-2"><QuestionIcon size={20} />{t("Help")}</span>} onClose={onClose}
        footer={<PixelButton tone="emerald" onClick={onClose}>{t("Continue")}</PixelButton>}>
        <div className="space-y-4 text-sm text-slate-200">
            <p>{t("Explore the village and choose a quest from the board. You do not need to hold a tool while exploring.")}</p>
            <dl className="space-y-2">{controls.map(({ id, keys, label }) => <div key={id} className="flex items-center gap-3 rounded-lg bg-slate-800/70 p-2">
                <dt className="flex min-h-8 min-w-24 items-center justify-center rounded border border-slate-600 bg-slate-950 p-1 text-center text-xs text-amber-200">{keys}</dt>
                <dd>{t(label)}</dd>
            </div>)}</dl>
        </div>
        <p className="mt-4 text-sm text-amber-100">{t(WORLD_HELP_TIPS[0])}</p>
        <p className="mt-4 text-xs leading-relaxed text-slate-400">{t(WORLD_HELP_TIPS[1])}</p>
    </Modal>;
}
