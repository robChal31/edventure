"use client";

import { useLayoutEffect, type RefObject } from "react";
import type { ActivityController } from "@/game/game-options";

/** The footer is fixed in CSS. Only report its occupied height to the world camera. */
export function useReelingCameraFrame(ref: RefObject<HTMLElement | null>, controller: ActivityController | null): void {
    useLayoutEffect(() => {
        const panel = ref.current, stage = panel?.parentElement;
        if (!panel || !stage || !controller?.setReelingPanelHeight) return;
        const measure = () => {
            const height = stage.getBoundingClientRect().bottom - panel.getBoundingClientRect().top;
            controller.setReelingPanelHeight?.(Math.max(0, height));
        };
        measure();
        const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
        observer?.observe(panel); observer?.observe(stage);
        window.addEventListener("resize", measure);
        return () => {
            observer?.disconnect(); window.removeEventListener("resize", measure);
            controller.setReelingPanelHeight?.(0);
        };
    }, [ref, controller]);
}
