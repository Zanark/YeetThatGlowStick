import test from "node:test";
import assert from "node:assert/strict";
import { BEST_KEY, Climb, STEP, chooseSkin, creditCoins, hopDirection, nextLedge, normalizeLocker, pullVelocity, recordStore } from "../docs/engine.mjs";

function tick(run, input = 0, count = 1) {
    for (let i = 0; i < count; i++) {
        run.tick(input);
        run.events.length = 0;
    }
}

test("score counts supported landings, not jump apexes or repeat contacts", () => {
    const run = new Climb();
    run.jump();
    tick(run, 0, 43);
    assert.equal(run.score, 0);
    assert.ok(!run.player.grounded);
    tick(run, 0, 70);
    assert.equal(run.score, 1);
    assert.equal(run.player.grounded.level, 1);
    tick(run, 0, 120);
    assert.equal(run.score, 1);
});

test("the opening gate rejects a jump until a powered throw reaches its socket", () => {
    const run = new Climb();
    for (let i = 0; i < 2; i++) {
        run.jump();
        tick(run, 0, 90);
    }
    const lock = run.target;
    assert.equal(lock.level, 3);
    assert.ok(lock.locked);
    run.jump();
    tick(run, 0, 90);
    assert.equal(run.score, 2);
    assert.equal(run.tube.state, "held");
    assert.ok(run.quickToss());
    tick(run, 0, 150);
    assert.ok(!lock.locked);
    assert.equal(run.tube.state, "resting");
    assert.equal(run.retrieve(), false);
    assert.equal(run.tube.state, "resting");
    run.jump();
    tick(run, 0, 90);
    assert.equal(run.score, 3);
    assert.equal(run.retrieve(), false, "landing at the edge is not close enough to the socket");
    tick(run, 1, 24);
    assert.ok(run.retrieve());
    tick(run, 0, 80);
    assert.equal(run.tube.state, "held");
});

test("short pulls do not throw; the guide predicts the same first socket catch", () => {
    const run = new Climb();
    assert.equal(pullVelocity(3, 2), null);
    for (let i = 0; i < 2; i++) {
        run.jump();
        tick(run, 0, 90);
    }
    let hit = null;
    for (let dy = 16; dy <= 57 && !hit; dy++) {
        for (let dx = -35; dx <= 35; dx += 2) {
            const aim = pullVelocity(dx, dy);
            const guess = run.guide(aim);
            if (guess.hit?.kind === "socket" && guess.hit.platform === run.target) {
                hit = aim;
                break;
            }
        }
    }
    assert.ok(hit, "The first locked ledge must be hittable by a manual pull.");
    const locked = run.target;
    assert.ok(run.toss(hit));
    tick(run, 0, 150);
    assert.ok(!locked.locked);
    assert.equal(run.tube.x, locked.x);
});

test("the seeded route can be climbed indefinitely without unbounded level retention", () => {
    const run = new Climb("normal", 0x59e7a00d);
    for (let i = 1; i <= 250; i++) {
        const p = run.target;
        if (p.locked) {
            assert.ok(run.quickToss(), `launch ${i}`);
            tick(run, 0, 128);
            assert.ok(!p.locked, `catch ${i}`);
        }
        run.jump();
        for (let frame = 0; frame < 119 && run.score < i; frame++) {
            const x = run.player.x;
            const brake = run.player.vx * Math.abs(run.player.vx) / (2 * 3100);
            const error = p.x - x - brake;
            tick(run, Math.max(-1, Math.min(1, error / 7)));
        }
        assert.equal(run.score, i);
        if (run.tube.state !== "held") assert.ok(run.retrieve(), `retrieve ${i}`);
        assert.ok(!run.dead);
        assert.ok(run.platforms.length <= 15);
    }
    const last = run.target;
    assert.equal(nextLedge(run.highest, run.seed).width, last.width);
});

test("recalling a nearby glowstick puts it in hand without waiting for a tick", () => {
    const run = new Climb();
    const hand = run.hand();
    Object.assign(run.tube, { state: "resting", x: hand.x - 17, y: hand.y + 8 });
    assert.ok(run.retrieve());
    assert.equal(run.tube.state, "held");
    assert.deepEqual({ x: run.tube.x, y: run.tube.y }, hand);
});

test("tap steering reaches ledges in both directions through the difficulty cap", () => {
    for (const mode of ["easy", "normal", "hard"]) {
        for (const seed of [0, 1, 2, 0x59e7a00d, 0xffffffff]) {
            const run = new Climb(mode, seed);
            for (let level = 1; level <= 120; level++) {
                const target = run.target;
                if (target.locked) {
                    run.quickToss();
                    tick(run, 0, 140);
                }
                run.jump();
                for (let i = 0; i < 120 && run.score < level; i++) {
                    tick(run, run.player.grounded ? 0 : hopDirection(run.player, target.x));
                }
                assert.equal(run.score, level, `${mode}, seed ${seed}: ledge ${level}`);
                if (run.tube.state !== "held") {
                    assert.ok(run.retrieve(), `${mode}, seed ${seed}: pickup ${level}`);
                    tick(run, 0, 20);
                }
                tick(run, 0, 24);
            }
        }
    }
});

test("fresh routes vary height, width and side beyond the opening gate", () => {
    const run = new Climb("easy", 10);
    const first = run.platforms.map(({ x, y, width }) => [x, y, width]);
    run.restart("easy", 17);
    const second = run.platforms.map(({ x, y, width }) => [x, y, width]);
    assert.deepEqual(first.slice(0, 4), second.slice(0, 4));
    for (const axis of [0, 1, 2]) {
        assert.notDeepEqual(first.slice(4).map(p => p[axis]), second.slice(4).map(p => p[axis]));
    }
});

test("difficulty changes light and charger density and never drains Easy", () => {
    const runs = ["easy", "normal", "hard"].map(mode => new Climb(mode));
    const lamps = runs.map(run => Array.from({ length: 61 }, (_, level) => level)
        .filter(level => run.hasLamp({ level })).length);
    assert.ok(lamps[0] > lamps[1] && lamps[1] > lamps[2]);
    assert.deepEqual(Array.from({ length: 17 }, (_, level) => level).filter(level => runs[0].hasLamp({ level })), [5, 10, 15]);
    assert.ok(runs[1].hasCharger({ level: 6 }));
    assert.ok(!runs[2].hasCharger({ level: 6 }) && runs[2].hasCharger({ level: 12 }));
    for (const run of runs) {
        run.quickToss();
        for (let i = 0; i < 1800; i++) run.tick(0, true);
    }
    assert.deepEqual(runs.map(run => run.charge), [100, 95, 94]);
    for (const run of runs) tick(run, 0, 1800);
    assert.deepEqual(runs.map(run => run.charge), [100, 94, 92]);
    for (const run of runs) {
        const hand = run.hand();
        Object.assign(run.tube, { state: "resting", x: hand.x + 10, y: hand.y });
        assert.ok(run.retrieve());
        assert.equal(run.charge, 100, "picking up the stick at the start charger");
    }
});

test("Normal and Hard keep distant sticks in place, while Easy can recall them", () => {
    for (const mode of ["easy", "normal", "hard"]) {
        const run = new Climb(mode, 0);
        const platform = run.platforms[2];
        Object.assign(run.tube, { state: "resting", x: platform.x, y: platform.y + 4, support: platform });
        const original = { ...run.tube };
        assert.equal(run.retrieve(), mode === "easy");
        tick(run, 0, 60);
        if (mode === "easy") assert.equal(run.tube.state, "held");
        else assert.deepEqual(run.tube, original);
    }
});

test("lost sticks end the harder run without teleporting back", () => {
    for (const mode of ["easy", "normal", "hard"]) {
        const run = new Climb(mode, 0);
        Object.assign(run.tube, { state: "flying", x: 38, y: -209, vx: 0, vy: -30 });
        run.tick(0);
        assert.equal(run.dead, mode !== "easy");
        assert.equal(run.tube.state, mode === "easy" ? "returning" : "flying");
        assert.equal(run.events.includes("lost"), mode !== "easy");
    }
});

test("coins are sparse, can be missed, and do not pay twice after revisiting", () => {
    const run = new Climb("normal", 123);
    const platform = run.platforms[2];
    assert.equal(run.coins.filter(c => c.ledge === run.platforms[1]).length, 0);
    run.player = { ...run.player, x: platform.x - 45, y: platform.y, grounded: platform };
    tick(run);
    assert.equal(run.runCoins, 0);
    tick(run, 1, 57);
    assert.equal(run.runCoins, 3);
    tick(run, -1, 47);
    assert.equal(run.runCoins, 3);
    run.restart();
    assert.equal(run.runCoins, 0);
});

test("skins spend only earned coins; owned choices equip free and survive local reload", () => {
    const values = new Map();
    const access = () => ({ getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) });
    let locker = normalizeLocker({ coins: -8, equipped: { helmet: "rust" } });
    assert.equal(locker.equipped.helmet, "standard");
    assert.equal(chooseSkin(locker, "helmet", "mint"), null);
    locker = creditCoins(locker, 6, 5);
    locker = chooseSkin(locker, "helmet", "mint");
    locker = chooseSkin(locker, "stick", "blue");
    assert.equal(locker.coins, 0);
    locker = chooseSkin(locker, "helmet", "standard");
    locker = chooseSkin(locker, "helmet", "mint");
    assert.equal(locker.coins, 0);
    recordStore(access).saveLocker(locker);
    assert.deepEqual(recordStore(access).readLocker(), locker);
    assert.equal(creditCoins(locker, 1, 1).best, 5);
});

test("a powerless throw cannot open the socket even on the exact catch trajectory", () => {
    const run = new Climb("hard");
    for (let i = 0; i < 2; i++) {
        run.jump();
        tick(run, 0, 90);
    }
    const target = run.target;
    run.charge = 6;
    run.quickToss();
    tick(run, 0, 140);
    assert.equal(run.charge, 0);
    assert.equal(target.locked, true);
});

test("a missed ledge can end a run, and restart resets the tool and course", () => {
    const run = new Climb();
    tick(run, -1, Math.round(2 / STEP));
    assert.ok(run.dead);
    assert.equal(run.score, 0);
    run.restart();
    assert.ok(!run.dead);
    assert.equal(run.player.grounded.level, 0);
    assert.equal(run.tube.state, "held");
});

test("personal best survives a new store, never decreases, and falls back without storage", () => {
    const values = new Map([[BEST_KEY, "NaN"]]);
    const access = () => ({ getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) });
    let records = recordStore(access);
    assert.equal(records.read(), 0);
    assert.equal(records.save(4), 4);
    assert.equal(records.save(2), 4);
    assert.equal(records.save(5.5), 4);
    records = recordStore(access);
    assert.equal(records.read(), 4);
    values.set(BEST_KEY, "18");
    assert.equal(records.save(9), 18);
    assert.equal(records.save(10, "normal"), 10);
    assert.equal(records.read("hard"), 0);
    records.saveSettings({ volume: 35, reduceMotion: true, hints: false });
    records = recordStore(access);
    assert.equal(records.read("easy"), 18);
    assert.equal(records.read("normal"), 10);
    assert.deepEqual(records.readSettings(), { volume: 35, reduceMotion: true, hints: false });
    const blocked = recordStore(() => { throw new Error("disabled"); });
    assert.equal(blocked.save(6), 6);
    assert.equal(blocked.save(3), 6);
    assert.equal(blocked.persistent, false);
});

test("rail movement carries riders and rests the tube on the same moving surface", () => {
    const run = new Climb("normal", 123);
    const ledge = run.platforms[4];
    assert.ok(ledge.motion);
    run.player = { ...run.player, x: ledge.x + 10, y: ledge.y, grounded: ledge };
    run.tube = { x: ledge.x - 10, y: ledge.y + 4, state: "resting", support: ledge };
    const before = ledge.x;
    tick(run, 0, 40);
    assert.ok(Math.abs(ledge.x - before) > 8);
    assert.equal(run.player.grounded, ledge);
    assert.ok(Math.abs(run.player.x - (ledge.x + 10)) < .001);
    assert.ok(Math.abs(run.tube.x - (ledge.x - 10)) < .001);
    run.jump();
    tick(run, 0, 2);
    assert.equal(run.player.grounded, null);
});

test("moving collision checks the current rail position and does not grant a missed landing", () => {
    for (const seed of [0, 7, 15, 0xffffffff]) {
        const easy = new Climb("easy", seed).platforms[4];
        const run = new Climb("normal", seed);
        const normal = run.platforms[4];
        assert.equal(easy.motion, null);
        for (const hit of [false, true]) {
            run.restart("normal", seed);
            const rail = run.platforms[4];
            const edge = rail.x > 192 ? -1 : 1;
            const offset = hit ? rail.width / 2 - 5 : rail.width / 2 + 13;
            run.player = { ...run.player, x: rail.x + edge * offset, y: rail.y + .1, vy: -30, grounded: null };
            tick(run);
            assert.equal(run.player.grounded, hit ? rail : null);
            assert.equal(run.score, hit ? 4 : 0);
        }
        assert.ok(normal.motion);
    }
});

test("decorative rail movement can advance without spending resting charge", () => {
    const run = new Climb("normal", 123);
    const rail = run.platforms[4];
    const before = rail.x;
    run.charge = 80;
    run.player = { ...run.player, x: rail.x, y: rail.y, grounded: rail };
    run.highest = rail;
    for (let i = 0; i < 1820; i++) run.tick(0, false, false);
    assert.equal(run.player.grounded, rail);
    assert.ok(Math.abs(rail.x - before) > 1);
    assert.equal(run.charge, 80);
    assert.equal(run.drainTicks, 0);
});
