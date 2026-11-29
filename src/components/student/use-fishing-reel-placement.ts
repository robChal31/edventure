"use client";

import { useLayoutEffect, type RefObject } from "react";
import type { ActivityController } from "@/game/game-options";
import { padReelRect, placeReelingPanel, type ReelRect } from "@/game/activities/fishing/reeling-layout";

/** Measure on opening/viewport/locale changes only, never on hold input or fish movement. */
export function useFishingReelPlacement(ref: RefObject<HTMLElement | null>, controller: ActivityController | null, id: string, locale: string): void {
    useLayoutEffect(() => {
        const panel = ref.current, layer = panel?.parentElement, stage = layer?.parentElement;
        if (!panel || !layer || !stage) return;
        let disposed = false, frame = 0, followup = 0;
        const measure = () => {
            if (disposed || !panel.isConnected) return;
            const area = layer.getBoundingClientRect();
            if (!area.width || !area.height) return;
            const local = (rect: DOMRect): ReelRect => ({ x: rect.x - area.x, y: rect.y - area.y, width: rect.width, height: rect.height });
            const obstacles = [...stage.querySelectorAll<HTMLElement>(".activity-hud, .game-menu-trigger")]
                .filter(element => element.getClientRects().length)
                .map(element => padReelRect(local(element.getBoundingClientRect()), 8));
            const view = controller?.getReelingView?.();
            const canvas = stage.querySelector("canvas")?.getBoundingClientRect();
            let player: ReelRect | null = null;
            if (view && canvas && view.viewport.width > 0 && view.viewport.height > 0) {
                const sx = canvas.width / view.viewport.width, sy = canvas.height / view.viewport.height;
                player = padReelRect({ x: canvas.x - area.x + view.player.x * sx, y: canvas.y - area.y + view.player.y * sy,
                    width: view.player.width * sx, height: view.player.height * sy }, 10);
            }
            panel.style.width = "";
            panel.dataset.layout = "standard";
            let placement = placeReelingPanel(area, panel.getBoundingClientRect(), player, obstacles);
            if (placement.overlap > 0) {
                panel.dataset.layout = "compact";
                placement = placeReelingPanel(area, panel.getBoundingClientRect(), player, obstacles);
            }
            if (placement.overlap > 0 && player) {
                const side = Math.max(player.x, area.width - player.x - player.width);
                if (side >= 144) {
                    panel.dataset.layout = "rail";
                    panel.style.width = `${Math.floor(Math.min(272, side))}px`;
                    const rail = placeReelingPanel(area, panel.getBoundingClientRect(), player, obstacles);
                    if (rail.overlap <= placement.overlap) placement = rail;
                    else { panel.dataset.layout = "compact"; panel.style.width = ""; }
                }
            }
            if (placement.overlap > 0) {
                const previousLayout = panel.dataset.layout, previousWidth = panel.style.width;
                panel.dataset.layout = "minimal"; panel.style.width = "";
                const minimal = placeReelingPanel(area, panel.getBoundingClientRect(), player, obstacles);
                if (minimal.overlap <= placement.overlap) placement = minimal;
                else { panel.dataset.layout = previousLayout; panel.style.width = previousWidth; }
            }
            panel.style.left = `${Math.round(placement.x)}px`;
            panel.style.top = `${Math.round(placement.y)}px`;
            panel.dataset.placement = player && placement.y + placement.height <= player.y ? "above"
                : player && placement.y >= player.y + player.height ? "below" : "beside";
        };
        const schedule = () => {
            if (disposed) return;
            cancelAnimationFrame(frame); cancelAnimationFrame(followup);
            // Let Phaser's resize/preRender update its camera matrix before reading screen bounds.
            frame = requestAnimationFrame(() => { followup = requestAnimationFrame(measure); });
        };
        measure(); schedule();
        const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
        resize?.observe(layer);
        stage.querySelectorAll<HTMLElement>(".activity-hud, .game-menu-trigger").forEach(element => resize?.observe(element));
        window.addEventListener("resize", schedule);
        void document.fonts?.ready.then(schedule);
        return () => {
            disposed = true; resize?.disconnect(); window.removeEventListener("resize", schedule);
            cancelAnimationFrame(frame); cancelAnimationFrame(followup);
        };
    }, [ref, controller, id, locale]);
}
