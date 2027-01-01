import test from "node:test";
import assert from "node:assert/strict";
import { BEST_KEY, Climb, STEP, hopDirection, nextLedge, pullVelocity, recordStore } from "../docs/engine.mjs";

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
    run.jump();
    tick(run, 0, 90);
    assert.equal(run.score, 3);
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
    const run = new Climb();
    for (let i = 1; i <= 250; i++) {
        const p = run.target;
        if (p.locked) {
            assert.ok(run.quickToss(), `launch ${i}`);
            tick(run, 0, 128);
            assert.ok(!p.locked, `catch ${i}`);
            assert.ok(run.retrieve(), `recall ${i}`);
            tick(run, 0, 95);
        }
        run.jump();
        for (let frame = 0; frame < 119 && run.score < i; frame++) {
            const x = run.player.x;
            const brake = run.player.vx * Math.abs(run.player.vx) / (2 * 3100);
            const error = p.x - x - brake;
            tick(run, Math.max(-1, Math.min(1, error / 7)));
        }
        assert.equal(run.score, i);
        assert.ok(!run.dead);
        assert.ok(run.platforms.length <= 15);
    }
    const last = run.target;
    assert.deepEqual(nextLedge(run.highest).width, last.width);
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
    const run = new Climb();
    for (let level = 1; level <= 100; level++) {
        const target = run.target;
        if (target.locked) {
            run.quickToss();
            tick(run, 0, 140);
            run.retrieve();
            tick(run, 0, 100);
        }
        run.jump();
        for (let i = 0; i < 120 && run.score < level; i++) {
            tick(run, run.player.grounded ? 0 : hopDirection(run.player, target.x));
        }
        assert.equal(run.score, level, `could not tap-jump to ledge ${level}`);
        tick(run, 0, 24);
    }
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
    const blocked = recordStore(() => { throw new Error("disabled"); });
    assert.equal(blocked.save(6), 6);
    assert.equal(blocked.save(3), 6);
    assert.equal(blocked.persistent, false);
});
