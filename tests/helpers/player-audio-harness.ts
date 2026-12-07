import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { PLAYER_ANIMATION_KEYS } from "../../src/game/common/assets";
import { Footsteps } from "../../src/game/common/audio/footsteps";
import * as fishingAnimations from "../../src/game/game-objects/player/player-fishing-animations";

/** Real Player + cadence model, with explicit displacement (including blocked
 * movement), owned audio and browser/Phaser lifecycle surfaces. */
export function playerAudioHarness(enabled = true) {
    let now = 0, pressed = false;
    const sounds: { foot: number; at: number; stopped: boolean }[] = [];
    const plays: string[] = [], events = new EventEmitter();
    class BrowserEvents extends EventEmitter {
        addEventListener(event: string, fn: () => void) { this.on(event, fn); }
        removeEventListener(event: string, fn: () => void) { this.off(event, fn); }
    }
    const window = new BrowserEvents();
    const document = Object.assign(new BrowserEvents(), { hidden: false, focused: true, hasFocus() { return this.focused; } });
    const controls = { isUpDown: false, isDownDown: false, isLeftDown: false, isRightDown: true,
        pointerVector: null as { x: number; y: number } | null,
        get isPrimaryActionJustDown() { const value = pressed; pressed = false; return value; } };
    const body = { velocity: { x: 0, y: 0 }, offset: { x: 0, y: 0 }, setSize() {}, setOffset() {},
        setVelocity(x: number, y = x) { this.velocity.x = x; this.velocity.y = y; },
        setVelocityX(x: number) { this.velocity.x = x; }, setVelocityY(y: number) { this.velocity.y = y; } };
    const scene = { events, add: { existing() {} }, physics: { add: { existing() {} } },
        anims: { exists: () => true }, time: { delayedCall: (_ms: number, done: () => void) => done() } };
    type Scene = typeof scene;
    class Sprite extends EventEmitter {
        body = body; active = true; visible = true; flipX = false; paused = false;
        anims = { pause: () => { this.paused = true; }, resume: () => { this.paused = false; } };
        constructor(public scene: Scene, public x: number, public y: number) { super(); }
        setFlipX(value: boolean) { this.flipX = value; return this; }
        play(value: string | { key: string }) { plays.push(typeof value === "string" ? value : value.key); return this; }
    }
    const deps: Record<string, unknown> = {
        phaser: { Physics: { Arcade: { Sprite } }, GameObjects: { Events: { DESTROY: "destroy" } },
            Scenes: { Events: { UPDATE: "update", SHUTDOWN: "shutdown", PAUSE: "pause", SLEEP: "sleep" } },
            Animations: { Events: { ANIMATION_UPDATE: "animationupdate", ANIMATION_COMPLETE: "animationcomplete" } } },
        "@/game/common/assets": { PLAYER_ANIMATION_KEYS },
        "@/game/activities/forest-serenade/serenade-assets": { FLUTE_ANIMATION: "flute" },
        "@/game/common/audio/footsteps": { Footsteps },
        "@/game/common/audio/sfx": { sfx: { footstep: (foot: number) => {
            const record = { foot, at: now, stopped: false }; sounds.push(record); return () => { record.stopped = true; };
        } } },
        "./player-fishing-animations": fishingAnimations,
    };
    const sandboxModule = { exports: {} };
    const source = ts.transpileModule(readFileSync("src/game/game-objects/player/player.ts", "utf8"), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    }).outputText;
    runInNewContext(source, { window, document, module: sandboxModule, exports: sandboxModule.exports,
        require: (key: string) => { assert.ok(Object.hasOwn(deps, key), key); return deps[key]; } });
    const { Player } = sandboxModule.exports as typeof import("../../src/game/game-objects/player/player");
    let action = () => {};
    const player = new Player({ scene: scene as never, position: { x: 100, y: 100 }, assetKey: "player", controls: controls as never,
        footstepsEnabled: enabled, onPrimaryAction: () => action() });
    const frame = (dx = 2, dy = 0, delta = 20) => { now += delta; player.x += dx; player.y += dy; player.update(now, delta); };
    const walk = (frames = 30) => { for (let i = 0; i < frames; i++) frame(); };
    const press = (callback: () => void) => { action = callback; pressed = true; frame(); };
    return { player, controls, scene, body, sounds, plays, window, document, frame, walk, press };
}
