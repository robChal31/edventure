"use client";

import { useLayoutEffect, type RefObject } from "react";
import type { ActivityController, MapId } from "@/game/game-options";
import type { CameraOcclusion } from "@/game/camera/camera-framing";

// Measure actual cards, never a full-screen scrim, flex wrapper or closed native dialog.
const PANELS = 'dialog[open], [role="dialog"], [data-camera-obstacle]';

/** Report visible UI bounds only. No panel styles, player positions or map data are ever written. */
export function useGameCameraFrame(ref: RefObject<HTMLElement | null>, controller: ActivityController | null, mapId: MapId | null): void {
    useLayoutEffect(() => {
        // Fishing uses plain clamped follow: do not measure or react to its HTML panels.
        if (mapId === "beach") return;
        const stage = ref.current;
        if (!stage || !controller?.setCameraOcclusions || !mapId) return;
        let pending = 0, stopped = false;
        const observed = new Set<Element>();
        const measure = () => {
            pending = 0;
            if (stopped) return;
            const bounds = stage.getBoundingClientRect();
            if (!bounds.width || !bounds.height) return;
            const panels = new Set(stage.querySelectorAll<HTMLElement>(PANELS));
            for (const old of observed) if (!panels.has(old as HTMLElement)) { resize?.unobserve(old); observed.delete(old); }
            const rects: CameraOcclusion[] = [];
            for (const panel of panels) {
                if (!observed.has(panel)) { observed.add(panel); resize?.observe(panel); }
                if (!panel.getClientRects().length || getComputedStyle(panel).visibility === "hidden") continue;
                const r = panel.getBoundingClientRect();
                const x = Math.max(bounds.left, r.left), y = Math.max(bounds.top, r.top);
                const right = Math.min(bounds.right, r.right), bottom = Math.min(bounds.bottom, r.bottom);
                if (right <= x || bottom <= y) continue;
                rects.push({ x: (x - bounds.left) / bounds.width, y: (y - bounds.top) / bounds.height,
                    width: (right - x) / bounds.width, height: (bottom - y) / bounds.height });
            }
            controller.setCameraOcclusions?.(rects);
        };
        const schedule = () => { if (!pending && !stopped) pending = requestAnimationFrame(measure); };
        const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
        resize?.observe(stage);
        const changes = new MutationObserver(schedule);
        // Fish/bar progress styles update at 30Hz; don't observe those or read layout per animation frame.
        changes.observe(stage, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "hidden"] });
        window.addEventListener("resize", schedule);
        stage.addEventListener("animationend", schedule);
        stage.addEventListener("transitionend", schedule);
        measure();
        return () => {
            stopped = true;
            if (pending) cancelAnimationFrame(pending);
            resize?.disconnect(); changes.disconnect();
            window.removeEventListener("resize", schedule);
            stage.removeEventListener("animationend", schedule);
            stage.removeEventListener("transitionend", schedule);
            controller.setCameraOcclusions?.([]);
        };
    }, [ref, controller, mapId]);
}
