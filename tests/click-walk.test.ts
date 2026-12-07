import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ClickMovement, ClickWalkGrid, type WalkBounds, type WalkPoint } from "../src/game/movement/click-walk";

function segmentTouchesBounds(from: WalkPoint, to: WalkPoint, bounds: WalkBounds): boolean {
    let enter = 0;
    let exit = 1;
    for (const axis of ["x", "y"] as const) {
        const delta = to[axis] - from[axis];
        const min = bounds[axis];
        const max = min + (axis === "x" ? bounds.width : bounds.height);
        if (delta === 0) {
            if (from[axis] < min || from[axis] > max) return false;
            continue;
        }
        const first = (min - from[axis]) / delta;
        const second = (max - from[axis]) / delta;
        enter = Math.max(enter, Math.min(first, second));
        exit = Math.min(exit, Math.max(first, second));
        if (enter > exit) return false;
    }
    return true;
}

test("click-walk grid: A* finds a diagonal route around solid tiles without cutting corners", () => {
    const points = Array.from({ length: 5 }, (_, row) => Array.from({ length: 5 }, (_, column) => ({
        x: 8 + column * 16, y: 8 + row * 16,
    }))).flat();
    const wall = { x: 16, y: 16, width: 16, height: 16 };
    const grid = new ClickWalkGrid(points, 16, 16, [wall]);
    const route = grid.route({ x: 8, y: 24 }, { x: 40, y: 24 });
    assert.deepEqual(route[0], { x: 8, y: 24 });
    assert.deepEqual(route.at(-1), { x: 40, y: 24 });
    assert.ok(route.length > 2, "the route turns around the blocked center tile");
    assert.ok(!route.some(point => point.x === 24 && point.y === 24));
    for (let i = 1; i < route.length; i += 1) {
        assert.equal(segmentTouchesBounds(route[i - 1], route[i], wall), false, "smoothed waypoints never cross a collider");
    }
});

test("click-walk grid: open terrain becomes one straight, diagonal waypoint run", () => {
    const points = Array.from({ length: 5 }, (_, row) => Array.from({ length: 5 }, (_, column) => ({
        x: 8 + column * 16, y: 8 + row * 16,
    }))).flat();
    const grid = new ClickWalkGrid(points, 16, 16);
    assert.deepEqual(grid.route({ x: 8, y: 8 }, { x: 72, y: 72 }), [{ x: 8, y: 8 }, { x: 72, y: 72 }]);
});

test("Hub click-walk: from the school frontage, a cliff click reaches the safe edge without crossing blocked terrain", () => {
    const map = JSON.parse(readFileSync("public/assets/images/levels/world/hub.tmj", "utf8")) as {
        width: number; height: number; tilewidth: number; tileheight: number;
        layers: Array<{ name: string; data?: number[]; objects?: Array<{ x: number; y: number; width: number; height: number }> }>;
    };
    const byName = new Map(map.layers.map(layer => [layer.name, layer]));
    const layerData = (name: string) => byName.get(name)?.data ?? [];
    const ground = [layerData("ground_grass"), layerData("ground_dirt")];
    const blockedNames = ["water", "summer_cliff", "fence"];
    const blocked = blockedNames.map(name => layerData(name));
    const walkable: WalkPoint[] = [];
    const blockedTiles: WalkBounds[] = [];
    for (let row = 0; row < map.height; row += 1) for (let column = 0; column < map.width; column += 1) {
        const index = row * map.width + column;
        if (ground.some(data => data[index] > 0) && !blocked.some(data => data[index] > 0)) {
            walkable.push({ x: (column + 0.5) * map.tilewidth, y: (row + 0.5) * map.tileheight - 4 });
        }
        if (blocked.some(data => data[index] > 0)) {
            blockedTiles.push({ x: column * map.tilewidth, y: row * map.tileheight, width: map.tilewidth, height: map.tileheight });
        }
    }
    const school = byName.get("school")?.objects?.[0];
    assert.ok(school, "the authored school object is present");
    // Match the school's bottom-quarter world collider, padded for the player's 12×8 feet body.
    const schoolBlocker: WalkBounds = {
        x: school.x + school.width * 0.05 - 6,
        y: school.y - school.height * 0.25 - 8,
        width: school.width * 0.9 + 12,
        height: school.height * 0.25 + 8,
    };
    const grid = new ClickWalkGrid(walkable, map.tilewidth, map.tileheight, [schoolBlocker]);
    const spawn = { x: 905, y: 189 };
    const cliffLayer = layerData("summer_cliff");
    let cliffCell: { column: number; row: number; distance: number } | undefined;
    for (let row = 0; row < map.height; row += 1) for (let column = 0; column < map.width; column += 1) {
        if (cliffLayer[row * map.width + column] <= 0) continue;
        const target = { x: (column + 0.5) * map.tilewidth, y: (row + 0.5) * map.tileheight - 4 };
        const distance = Math.hypot(target.x - spawn.x, target.y - spawn.y);
        if (!cliffCell || distance < cliffCell.distance) cliffCell = { column, row, distance };
    }
    assert.ok(cliffCell, "the authored Hub has cliff collision tiles");
    const click = { x: (cliffCell.column + 0.5) * map.tilewidth, y: (cliffCell.row + 0.5) * map.tileheight - 4 };
    const route = grid.route(spawn, click);
    assert.ok(route.length > 1, "A* finds a route from the school frontage to the nearby cliff");
    assert.ok(Math.hypot(route.at(-1)!.x - click.x, route.at(-1)!.y - click.y) <= Math.SQRT2 * map.tilewidth,
        "a blocked click stops at a reachable neighboring tile");
    for (const point of route) {
        const column = Math.floor(point.x / map.tilewidth);
        const row = Math.floor((point.y + 4) / map.tileheight);
        const index = row * map.width + column;
        assert.ok(blocked.every(data => data[index] <= 0), "all waypoints lie on safe map tiles");
    }
    for (let index = 1; index < route.length; index += 1) {
        const from = { x: route[index - 1].x, y: route[index - 1].y + 4 };
        const to = { x: route[index].x, y: route[index].y + 4 };
        assert.ok(blockedTiles.every(bounds => !segmentTouchesBounds(from, to, bounds)), "smoothed segments avoid water, cliff and fence collision");
        assert.ok(!segmentTouchesBounds(route[index - 1], route[index], schoolBlocker), "the player never cuts through the school's solid footprint");
    }
});

test("click-walk grid: clicking inside a solid object ends at a reachable edge, not inside it", () => {
    const points = Array.from({ length: 5 }, (_, row) => Array.from({ length: 5 }, (_, column) => ({
        x: 8 + column * 16, y: 8 + row * 16,
    }))).flat();
    const wall = { x: 32, y: 16, width: 32, height: 32 };
    const grid = new ClickWalkGrid(points, 16, 16, [wall]);
    const route = grid.route({ x: 8, y: 24 }, { x: 40, y: 24 });
    assert.ok(route.length > 0);
    assert.ok(!route.some(point => point.x >= wall.x && point.x <= wall.x + wall.width && point.y >= wall.y && point.y <= wall.y + wall.height));
    for (let i = 1; i < route.length; i += 1) {
        assert.equal(segmentTouchesBounds(route[i - 1], route[i], wall), false);
    }
});

test("click-walk grid: a click across disconnected ground stops at the closest reachable edge", () => {
    const grid = new ClickWalkGrid([{ x: 8, y: 8 }, { x: 24, y: 8 }, { x: 72, y: 8 }, { x: 88, y: 8 }], 16);
    assert.deepEqual(grid.route({ x: 8, y: 8 }, { x: 88, y: 8 }), [{ x: 8, y: 8 }, { x: 24, y: 8 }]);
});

test("click movement: follows normalized waypoint vectors, stops on arrival, and can be cancelled", () => {
    const movement = new ClickMovement();
    movement.setRoute([{ x: 0, y: 0 }, { x: 16, y: 0 }, { x: 16, y: 16 }]);
    assert.deepEqual(movement.update({ x: 0, y: 0 }, 16), { x: 1, y: 0 });
    const turn = movement.update({ x: 15, y: 0 }, 16);
    assert.ok(turn && Math.abs(turn.x) < 0.1 && turn.y > 0.99, "the follower turns smoothly toward the next waypoint");
    assert.equal(movement.update({ x: 16, y: 14 }, 16), null);
    assert.equal(movement.active, false);
    movement.setRoute([{ x: 16, y: 16 }, { x: 32, y: 16 }]);
    assert.equal(movement.active, true);
    movement.cancel();
    assert.equal(movement.update({ x: 16, y: 16 }, 16), null);
    assert.equal(movement.active, false);
});

test("click movement: cancels when collisions prevent progress instead of pushing forever", () => {
    const movement = new ClickMovement();
    movement.setRoute([{ x: 0, y: 0 }, { x: 16, y: 0 }]);
    assert.deepEqual(movement.update({ x: 0, y: 0 }, 16), { x: 1, y: 0 });
    for (let i = 0; i < 6; i += 1) movement.update({ x: 0, y: 0 }, 100);
    assert.equal(movement.active, false);
    assert.equal(movement.update({ x: 0, y: 0 }, 16), null);
});

test("click movement: tiny collision jitter does not reset the blocked-progress timeout", () => {
    const movement = new ClickMovement();
    movement.setRoute([{ x: 0, y: 0 }, { x: 16, y: 0 }]);
    assert.deepEqual(movement.update({ x: 0, y: 0 }, 16), { x: 1, y: 0 });
    for (let i = 0; i < 6; i += 1) {
        movement.update({ x: i % 2 === 0 ? 0.3 : 0, y: 0 }, 100);
    }
    assert.equal(movement.active, false);
});

test("world input: click-to-walk is canvas-only, while the HUD and hotbar keep their own interactions", () => {
    const scene = readFileSync("src/game/scenes/game-scene.ts", "utf8");
    const hotbar = readFileSync("src/components/student/equipment-hotbar.tsx", "utf8");
    const styles = readFileSync("src/app/globals.css", "utf8");
    const activityHud = readFileSync("src/components/student/activity-hud.tsx", "utf8");
    const worldClock = readFileSync("src/components/student/world-clock.tsx", "utf8");
    assert.ok(scene.includes("pointer.event?.target !== this.game.canvas"));
    assert.ok(scene.includes("this.input.hitTestPointer(pointer).length > 0"), "existing world pickups still own clicks");
    assert.ok(hotbar.includes("onEquip(toggleEquipmentSelection(state.equipped, slot.id))"));
    assert.ok(hotbar.includes('className="equipment-drawer"'));
    assert.ok(hotbar.includes('name={drawerOpen ? "arrowDown" : "arrowUp"}'));
    assert.ok(!hotbar.includes("Click map to walk"));
    assert.ok(styles.includes("top: -19px;"), "the chevron tab overlaps the HUD frame edge");
    assert.ok(styles.includes("border-bottom: 0;"), "the tab blends into the wooden HUD slots");
    assert.ok(hotbar.includes("aria-expanded={drawerOpen}"));
    assert.ok(hotbar.includes("aria-controls={panelId}"));
    assert.ok(hotbar.includes("hidden={!drawerOpen}"));
    assert.ok(activityHud.includes("pointer-events-auto"));
    assert.ok(worldClock.includes("pointer-events-auto"));
});
