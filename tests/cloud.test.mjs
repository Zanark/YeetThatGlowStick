import test from "node:test";
import assert from "node:assert/strict";
import { cloudRecord, savedBest } from "../playables/cloud.mjs";
import { chooseSkin, creditCoins, normalizeLocker } from "../docs/engine.mjs";

function latch() {
    let resolve;
    let reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}

const turn = () => new Promise(resolve => setImmediate(resolve));

test("cloud saves understand older scores, ignore invalid data and never write before load", async () => {
    assert.equal(savedBest("19"), 19);
    assert.equal(savedBest('{"best":27,"version":1}'), 27);
    assert.equal(savedBest('{"best":-1}'), 0);
    assert.equal(savedBest('{"best":"20"}'), 0);
    assert.equal(savedBest("corrupt"), 0);
    const load = latch();
    const writes = [];
    const records = cloudRecord({
        loadData: () => load.promise,
        saveData: async data => writes.push(JSON.parse(data)),
    });
    const loaded = records.load();
    records.save(8);
    assert.deepEqual(writes, []);
    load.resolve('{"version":1,"best":12}');
    await loaded;
    assert.equal(records.read(), 12);
    assert.deepEqual(writes, []);
    records.save(13, "easy");
    assert.deepEqual(writes, [{ version: 4, scores: { easy: 13, normal: 0, hard: 0 },
        settings: { volume: 70, reduceMotion: false, hints: true }, locker: normalizeLocker() }]);
});

test("rapid records coalesce without writes during a host pause", async () => {
    const ongoing = latch();
    const writes = [];
    const changed = [];
    const records = cloudRecord({
        loadData: async () => "",
        saveData(data) {
            writes.push(JSON.parse(data).scores.easy);
            return writes.length === 1 ? ongoing.promise : Promise.resolve();
        },
    }, () => changed.push("sync"));
    await records.load();
    records.save(1);
    records.save(2);
    records.save(3);
    records.pause();
    ongoing.resolve();
    await turn();
    assert.deepEqual(writes, [1]);
    assert.deepEqual(changed, []);
    records.resume();
    await turn();
    assert.deepEqual(writes, [1, 3]);
    assert.equal(records.persistent, true);
});

test("cloud settings survive reload; the old difficulty is not restored and records stay separate", async () => {
    let stored = '{"version":2,"scores":{"easy":19,"normal":0,"hard":0},"difficulty":"hard"}';
    const game = {
        loadData: async () => stored,
        saveData: async data => { stored = data; },
    };
    let records = cloudRecord(game);
    await records.load();
    assert.equal(records.read("easy"), 19);
    assert.equal(records.read("hard"), 0);
    assert.deepEqual(records.readSettings(), { volume: 70, reduceMotion: false, hints: true });
    records.saveSettings({ reduceMotion: true, hints: false });
    records.save(6, "hard");
    records.save(4, "normal");
    await turn();
    records = cloudRecord(game);
    await records.load();
    assert.deepEqual(records.readSettings(), { volume: 70, reduceMotion: true, hints: false });
    assert.ok(!Object.hasOwn(JSON.parse(stored), "difficulty"));
    assert.deepEqual(["easy", "normal", "hard"].map(mode => records.read(mode)), [19, 4, 6]);
});

test("a failed read never authorizes a write; a failed write can retry at a pause", async () => {
    const denied = new Error("not available");
    const offline = cloudRecord({
        loadData: async () => { throw denied; },
        saveData() { assert.fail("would overwrite unknown cloud save"); },
    });
    await offline.load();
    assert.equal(offline.save(3), 3);
    offline.saveLocker(creditCoins(offline.readLocker(), 3, 3));
    assert.equal(offline.readLocker().coins, 3);
    assert.equal(offline.persistent, false);

    let attempts = 0;
    const records = cloudRecord({
        loadData: async () => "",
        async saveData() { if (++attempts === 1) throw denied; },
    });
    await records.load();
    records.save(6);
    await turn();
    assert.equal(attempts, 1);
    assert.equal(records.persistent, false);
    records.pause();
    await turn();
    assert.equal(attempts, 2);
    assert.equal(records.persistent, true);
});

test("v3 cloud saves keep settings and scores while v4 persists the wardrobe", async () => {
    const scores = { easy: 21, normal: 8, hard: 11 };
    const settings = { volume: 35, reduceMotion: true, hints: false };
    let stored = JSON.stringify({ version: 3, scores, settings });
    const game = {
        loadData: async () => stored,
        saveData: async data => { stored = data; },
    };
    const records = cloudRecord(game);
    await records.load();
    assert.deepEqual(records.readLocker(), normalizeLocker());
    let locker = creditCoins(records.readLocker(), 7, 5);
    locker = chooseSkin(locker, "stick", "blue");
    locker = chooseSkin(locker, "helmet", "mint");
    records.saveLocker(locker);
    await turn();
    const again = cloudRecord(game);
    await again.load();
    assert.deepEqual(again.readLocker(), locker);
    assert.deepEqual(again.readSettings(), settings);
    assert.deepEqual(["easy", "normal", "hard"].map(mode => again.read(mode)), [21, 8, 11]);
    assert.equal(again.readLocker().coins, 1);
});
