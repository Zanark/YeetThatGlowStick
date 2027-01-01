export const WIDTH = 384;
export const STEP = 1 / 120;
export const BEST_KEY = "yeetthatglowstick.endless.best.v1";
const SETTINGS_KEY = "yeetthatglowstick.endless.settings.v1";
const LOCKER_KEY = "yeetthatglowstick.endless.locker.v1";
export const DEFAULT_SETTINGS = Object.freeze({ volume: 70, reduceMotion: false, hints: true });
export const SKINS = {
    helmet: [
        { id: "standard", name: "Worklight", price: 0, color: "#ffb52a" },
        { id: "mint", name: "Sea Glass", price: 3, color: "#6bc9a6", palette: [0x3f7366, 0x509b80, 0x8bdec0, 0xb2ebd6, 0x6bc9a6, 0xd6f5df] },
        { id: "violet", name: "Night Shift", price: 7, color: "#a58eda", palette: [0x57476b, 0x77649c, 0xc2b0eb, 0xd4c5f7, 0xa58eda, 0xeae0ff] },
        { id: "rust", name: "Red Iron", price: 12, color: "#dc7959", palette: [0x713c32, 0xa5523c, 0xf09b77, 0xffb690, 0xdc7959, 0xffddbb] },
    ],
    stick: [
        { id: "standard", name: "Signal Green", price: 0, color: "#a8f7b2", halo: "#62ef9f", core: "#eaffee" },
        { id: "blue", name: "Cold Wire", price: 3, color: "#8acaff", halo: "#61a7ff", core: "#e6f4ff" },
        { id: "amber", name: "Pilot Flame", price: 7, color: "#ffbe72", halo: "#f69343", core: "#fff0d8" },
        { id: "rose", name: "Rose Neon", price: 12, color: "#f59bc7", halo: "#ee71aa", core: "#ffebf6" },
    ],
};
export const DIFFICULTIES = Object.freeze({
    easy: Object.freeze({ lampEvery: 5, lampRadius: 125, chargeEvery: 0, throwCost: 0, passiveCost: 0,
        firstRail: 8, railChance: 0.19, railTravel: 28, railPeriod: 3.9, railWidth: 105 }),
    normal: Object.freeze({ lampEvery: 8, lampRadius: 106, chargeEvery: 6, throwCost: 5, passiveCost: 1,
        firstRail: 4, railChance: 0.46, railTravel: 46, railPeriod: 2.9, railWidth: 75 }),
    hard: Object.freeze({ lampEvery: 11, lampRadius: 83, chargeEvery: 12, throwCost: 6, passiveCost: 2,
        firstRail: 4, railChance: 0.72, railTravel: 58, railPeriod: 2.35, railWidth: 60 }),
});
export const isDifficulty = value => Object.prototype.hasOwnProperty.call(DIFFICULTIES, value);
export const difficultyOf = value => isDifficulty(value) ? value : "normal";
const LEFT = 28;
const RIGHT = WIDTH - LEFT;
const HALF = 10;
const GRAVITY = 1780;
const JUMP = 626;
const TUBE_GRAVITY = 920;
const BRAKE = 3100;
const PICKUP_RADIUS = 37;
const opening = [
    { x: 121, y: 71, width: 172, locked: false, style: 2 },
    { x: 181, y: 143, width: 167, locked: false, style: 1 },
    { x: 248, y: 217, width: 157, locked: true, style: 2 },
];

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const approach = (n, target, amount) => clamp(target, n - amount, n + amount);

function noise(index, salt, seed) {
    let n = Math.imul(index + salt, 0x9e3779b9) ^ seed;
    n = Math.imul(n ^ (n >>> 16), 0x21f0aaad);
    n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function nextLedge(previous, seed, difficulty = "normal") {
    const level = previous.level + 1;
    if (level <= opening.length) return { level, ...opening[level - 1] };
    const balance = DIFFICULTIES[difficultyOf(difficulty)];
    const tier = Math.min(1, level / 75);
    const rise = Math.round(62 + tier * 10 + noise(level, 17, seed) * 22);
    const locked = level % 6 === 3 || (level >= 36 && level % 6 === 0);
    const charger = balance.chargeEvery > 0 && level % balance.chargeEvery === 0;
    const rail = !locked && !charger && !previous.motion && level >= balance.firstRail &&
        (level === balance.firstRail || noise(level, 152, seed) < balance.railChance);
    const travel = rail ? Math.round(balance.railTravel * (0.8 + 0.2 * tier)) : 0;
    const width = rail ? Math.round(balance.railWidth + (1 - tier) * 10 + noise(level, 8, seed) * 14) :
        Math.round(137 - tier * 43 + noise(level, 8, seed) * 34);
    // Leave room for the worst lateral position, not only the rail's midpoint.
    const reach = (rise >= 86 ? 88 : 106) - travel - (previous.motion?.travel ?? 0);
    const from = previous.motion?.center ?? previous.x;
    const low = LEFT + width / 2 + travel;
    const high = RIGHT - width / 2 - travel;
    const left = clamp(from - reach, low, high);
    const right = clamp(from + reach, low, high);
    const center = Math.round(left + (right - left) * noise(level, 27, seed));
    const motion = rail ? { center, travel, phase: noise(level, 211, seed) * 2 * Math.PI,
        period: balance.railPeriod * (1 - tier * 0.12) } : null;
    const ledge = { level, x: center, y: previous.y + rise, width, locked, motion, style: Math.floor(noise(level, 91, seed) * 4) };
    ledge.x = ledgeX(ledge, 0);
    return ledge;
}

function ledgeX(ledge, tick) {
    const m = ledge.motion;
    return m ? m.center + m.travel * Math.sin(m.phase + tick * STEP * 2 * Math.PI / m.period) : ledge.x;
}

export function normalizeSettings(data) {
    return {
        volume: Number.isInteger(data?.volume) && data.volume >= 0 && data.volume <= 100 ? data.volume : DEFAULT_SETTINGS.volume,
        reduceMotion: data?.reduceMotion === true,
        hints: data?.hints !== false,
    };
}

function count(value) {
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export function normalizeLocker(data) {
    const unlocked = {};
    const equipped = {};
    for (const [slot, skins] of Object.entries(SKINS)) {
        unlocked[slot] = skins.filter(skin => skin.price === 0 ||
            (Array.isArray(data?.unlocked?.[slot]) && data.unlocked[slot].includes(skin.id))).map(skin => skin.id);
        equipped[slot] = unlocked[slot].includes(data?.equipped?.[slot]) ? data.equipped[slot] : "standard";
    }
    return { coins: count(data?.coins), best: count(data?.best), unlocked, equipped };
}

export function chooseSkin(locker, slot, id) {
    if (!Object.prototype.hasOwnProperty.call(SKINS, slot)) return null;
    const skin = SKINS[slot].find(item => item.id === id);
    if (!skin || locker.equipped[slot] === id) return null;
    const next = normalizeLocker(locker);
    if (!next.unlocked[slot].includes(id)) {
        if (next.coins < skin.price) return null;
        next.coins -= skin.price;
        next.unlocked[slot].push(id);
    }
    next.equipped[slot] = id;
    return next;
}

export function creditCoins(locker, earned, runCoins) {
    return { ...locker, coins: Math.min(Number.MAX_SAFE_INTEGER, locker.coins + count(earned)),
        best: Math.max(locker.best, count(runCoins)) };
}

export function recordStore(storage) {
    const memory = { easy: 0, normal: 0, hard: 0 };
    let settings = { ...DEFAULT_SETTINGS };
    let locker = normalizeLocker();
    let savedLocker = "";
    let persistent = true;
    const keyOf = mode => mode === "easy" ? BEST_KEY : `${BEST_KEY}.${mode}`;
    function read(mode = "easy") {
        mode = difficultyOf(mode);
        try {
            const value = storage().getItem(keyOf(mode));
            if (value !== null && /^\d+$/.test(value)) {
                const n = Number(value);
                if (Number.isSafeInteger(n)) memory[mode] = Math.max(memory[mode], n);
            }
        } catch {
            persistent = false;
        }
        return memory[mode];
    }
    return {
        read,
        save(score, mode = "easy") {
            mode = difficultyOf(mode);
            const before = read(mode);
            if (Number.isSafeInteger(score) && score > before) {
                memory[mode] = score;
                try {
                    storage().setItem(keyOf(mode), String(score));
                } catch {
                    persistent = false;
                }
            }
            return memory[mode];
        },
        readSettings() {
            try {
                const data = storage().getItem(SETTINGS_KEY);
                try { settings = normalizeSettings(JSON.parse(data)); }
                catch { settings = { ...DEFAULT_SETTINGS }; }
            } catch {
                persistent = false;
            }
            return { ...settings };
        },
        saveSettings(next) {
            settings = normalizeSettings(next);
            try { storage().setItem(SETTINGS_KEY, JSON.stringify(settings)); }
            catch { persistent = false; }
        },
        readLocker() {
            try {
                const data = storage().getItem(LOCKER_KEY);
                if (data !== savedLocker) {
                    try { locker = normalizeLocker(JSON.parse(data)); }
                    catch { locker = normalizeLocker(); }
                    savedLocker = data;
                }
            } catch { persistent = false; }
            return normalizeLocker(locker);
        },
        saveLocker(next) {
            locker = normalizeLocker(next);
            try {
                const data = JSON.stringify(locker);
                storage().setItem(LOCKER_KEY, data);
                savedLocker = data;
            } catch { persistent = false; }
        },
        get persistent() { return persistent; },
    };
}

export function pullVelocity(dx, dy) {
    const length = Math.hypot(dx, dy);
    if (length < 8) return null;
    const power = Math.min(length, 81) / length;
    return {
        vx: clamp(-dx * power * 6.6, -520, 520),
        vy: clamp(dy * power * 6.6 + 108, 112, 520),
    };
}

export function hopDirection(player, target) {
    const stop = player.x + player.vx * Math.abs(player.vx) / (2 * BRAKE);
    const distance = clamp(target, LEFT, RIGHT) - stop;
    return Math.abs(distance) < 4 ? 0 : clamp(distance / 24, -1, 1);
}

function onDeck(x, p, margin = 0) {
    return Math.abs(x - p.x) < p.width / 2 + margin;
}

function tubeStep(tube, platforms, powersSocket, tick) {
    const fromX = tube.x;
    const fromY = tube.y;
    tube.vy -= TUBE_GRAVITY * STEP;
    tube.y += tube.vy * STEP;
    tube.x = clamp(tube.x + tube.vx * STEP, LEFT + 4, RIGHT - 4);
    if (tube.x === LEFT + 4 || tube.x === RIGHT - 4) tube.vx *= -0.45;
    for (const p of platforms) {
        if (powersSocket && p.locked && Math.abs(tube.x - p.x) <= 22 && Math.abs(tube.y - p.y - 13) <= 11) {
            return { platform: p, kind: "socket" };
        }
        const top = p.y + 4;
        if (tube.vy < 0 && fromY >= top && tube.y <= top) {
            const fraction = (fromY - top) / (fromY - tube.y);
            const x = fromX + (tube.x - fromX) * fraction;
            if (Math.abs(x - ledgeX(p, tick - 1 + fraction)) < p.width / 2 + 3) {
                return { platform: p, kind: "deck" };
            }
        }
    }
    return null;
}

export class Climb {
    constructor(difficulty = "normal", seed) { this.restart(difficulty, seed); }

    restart(difficulty = this.difficulty, seed = Math.floor(Math.random() * 4294967296)) {
        this.seed = seed >>> 0;
        this.difficulty = difficultyOf(difficulty);
        this.balance = DIFFICULTIES[this.difficulty];
        this.charge = 100;
        this.drainTicks = 0;
        this.ticks = 0;
        this.runCoins = 0;
        this.coins = [];
        const floor = { level: 0, x: 192, y: 0, width: 202, locked: false, style: 0 };
        this.platforms = [floor];
        this.player = { x: 192, y: 0, vx: 0, vy: 0, face: 1, grounded: floor, coyote: 0, buffer: 0 };
        this.tube = { state: "held", x: 207, y: 24, vx: 0, vy: 0 };
        this.highest = floor;
        this.dead = false;
        this.events = [];
        this.fill();
    }

    fill() {
        const current = this.highest.level;
        while (this.platforms[0].level < current - 5) this.platforms.shift();
        this.coins = this.coins.filter(coin => coin.ledge.level >= current - 5 && !coin.collected);
        while (this.platforms.at(-1).level < current + 9) {
            const ledge = nextLedge(this.platforms.at(-1), this.seed, this.difficulty);
            ledge.x = ledgeX(ledge, this.ticks);
            this.platforms.push(ledge);
            this.placeCoins(ledge);
        }
    }

    placeCoins(ledge) {
        const level = ledge.level;
        if (level === 2) {
            for (const offset of [-16, 0, 16]) this.coins.push({ ledge, offset });
            return;
        }
        if (level < 5 || ledge.locked || this.hasCharger(ledge) || level % 4 !== 2 + (this.seed & 1)) return;
        const side = noise(level, 233, this.seed) < .5 ? -1 : 1;
        for (let i = 0; i < 3; i++) {
            this.coins.push({ ledge, offset: side * (ledge.width / 2 - 11 - 13 * i) });
        }
    }

    get score() { return this.highest.level; }
    get target() { return this.platforms.find(p => p.level === this.score + 1); }
    get hasPower() { return this.charge > 0; }
    get hasInfiniteCharge() { return this.balance.throwCost === 0; }
    get canPowerSocket() { return this.charge > (this.tube.state === "held" ? this.balance.throwCost : 0); }
    get remoteRecall() { return this.difficulty === "easy"; }
    get canPickUp() {
        if (this.tube.state === "held" || this.tube.state !== "resting" && !this.remoteRecall) return false;
        const { x, y } = this.hand();
        return Math.hypot(x - this.tube.x, y - this.tube.y) < PICKUP_RADIUS ||
            Math.hypot(this.player.x - this.tube.x, this.player.y + 18 - this.tube.y) < PICKUP_RADIUS;
    }

    hasLamp(ledge) { return ledge.level > 0 && ledge.level % this.balance.lampEvery === 0; }
    hasCharger(ledge) { return this.balance.chargeEvery > 0 && ledge.level % this.balance.chargeEvery === 0; }

    refill() {
        if (this.charge !== 100) this.events.push("recharge");
        this.charge = 100;
        this.drainTicks = 0;
    }

    hand(direction = this.player.face) {
        return { x: this.player.x + direction * 15, y: this.player.y + 24 };
    }

    jump() {
        if (!this.dead) this.player.buffer = 0.16;
    }

    toss(velocity, direction = velocity && Math.abs(velocity.vx) >= 12 ? Math.sign(velocity.vx) : this.player.face) {
        if (this.dead || this.tube.state !== "held" || !velocity) return false;
        this.charge = Math.max(0, this.charge - this.balance.throwCost);
        this.player.face = direction;
        this.tube = { ...this.hand(direction), ...velocity, state: "flying" };
        this.events.push("toss");
        return true;
    }

    quickToss() {
        if (this.dead || !this.player.grounded) return false;
        const goal = this.target;
        const difference = goal.x - this.player.x;
        const facing = Math.abs(difference) > 15 ? Math.sign(difference) : this.player.face;
        const hand = this.hand(facing);
        const horizontal = goal.x - hand.x;
        const steps = Math.round((0.39 + Math.abs(horizontal) / 1100) / STEP);
        const time = steps * STEP;
        const vx = horizontal / time;
        // Use the same launch socket for the computed and actual throw, even if vx is nearly zero.
        return this.toss({
            vx,
            vy: (goal.y + 13 - hand.y) / time + TUBE_GRAVITY * (time + STEP) / 2,
        }, facing);
    }

    retrieve() {
        if (this.dead || this.tube.state === "held") return false;
        if (this.canPickUp) {
            this.holdTool();
        } else if (this.remoteRecall && this.tube.state !== "returning") {
            this.tube.state = "returning";
        } else return false;
        this.events.push("retrieve");
        return true;
    }

    holdTool() {
        Object.assign(this.tube, this.hand(), { state: "held", support: null });
        if (this.player.grounded && this.hasCharger(this.player.grounded)) this.refill();
    }

    guide(velocity) {
        if (!velocity || this.tube.state !== "held") return { points: [], hit: null };
        const powersSocket = this.charge > this.balance.throwCost;
        const direction = Math.abs(velocity.vx) >= 12 ? Math.sign(velocity.vx) : this.player.face;
        const tube = { ...this.hand(direction), ...velocity };
        const points = [];
        for (let i = 0; i < 144; i++) {
            if (i % 7 === 0) points.push({ x: tube.x, y: tube.y });
            const hit = tubeStep(tube, this.platforms, powersSocket, this.ticks + i + 1);
            if (hit) {
                points.push({ x: tube.x, y: tube.y });
                return { points, hit };
            }
        }
        return { points, hit: null };
    }

    collectCoins(fromX, fromY) {
        const p = this.player;
        const dx = p.x - fromX;
        const dy = p.y - fromY;
        const distance = dx * dx + dy * dy;
        let earned = 0;
        for (const coin of this.coins) {
            if (coin.collected) continue;
            const x = coin.ledge.x + coin.offset - fromX;
            const y = coin.ledge.y + 17 - (fromY + 15);
            const t = distance ? clamp((x * dx + y * dy) / distance, 0, 1) : 0;
            if (Math.abs(x - t * dx) <= 11 && Math.abs(y - t * dy) <= 12) {
                coin.collected = true;
                earned++;
            }
        }
        if (earned) {
            this.runCoins += earned;
            this.events.push("coin");
        }
    }

    tick(move, aiming = false, active = true) {
        if (this.dead) return;
        const p = this.player;
        const coinFromX = p.x;
        this.ticks++;
        for (const ledge of this.platforms) {
            if (!ledge.motion) continue;
            const next = ledgeX(ledge, this.ticks);
            const travel = next - ledge.x;
            if (p.grounded === ledge) p.x = clamp(p.x + travel, LEFT, RIGHT);
            if (this.tube.state === "resting" && this.tube.support === ledge) this.tube.x += travel;
            ledge.x = next;
        }
        const onCharger = p.grounded && this.hasCharger(p.grounded) && this.tube.state === "held";
        if (active && !aiming && !onCharger && this.hasPower && !this.hasInfiniteCharge && ++this.drainTicks >= 15 / STEP) {
            this.drainTicks = 0;
            this.charge = Math.max(0, this.charge - this.balance.passiveCost);
        }
        const fromX = p.x;
        const fromY = p.y;
        p.buffer -= STEP;
        p.coyote = p.grounded ? 0.14 : p.coyote - STEP;
        if (p.buffer > 0 && p.coyote > 0) {
            p.vy = JUMP;
            p.grounded = null;
            p.buffer = p.coyote = 0;
            this.events.push("jump");
        }
        move = clamp(move, -1, 1);
        if (move) p.face = Math.sign(move);
        p.vx = approach(p.vx, move * 243, STEP * (move ? 2350 : BRAKE));
        p.x = clamp(p.x + p.vx * STEP, LEFT, RIGHT);
        if (p.x === LEFT || p.x === RIGHT) p.vx = 0;
        if (p.grounded && !onDeck(p.x, p.grounded, HALF * 0.65)) p.grounded = null;
        if (!p.grounded) {
            p.vy -= GRAVITY * STEP;
            p.y += p.vy * STEP;
            if (p.vy <= 0) {
                for (let i = this.platforms.length - 1; i >= 0; i--) {
                    const ledge = this.platforms[i];
                    if (ledge.locked || fromY < ledge.y || p.y > ledge.y) continue;
                    const fraction = (fromY - ledge.y) / (fromY - p.y);
                    const x = fromX + (p.x - fromX) * fraction;
                    if (Math.abs(x - ledgeX(ledge, this.ticks - 1 + fraction)) >= ledge.width / 2 + HALF * 0.65) continue;
                    p.grounded = ledge;
                    p.y = ledge.y;
                    p.vy = 0;
                    if (ledge.motion) this.events.push("rail");
                    if (ledge.level > this.score) {
                        this.highest = ledge;
                        this.events.push("score");
                        this.fill();
                    } else {
                        this.events.push("land");
                    }
                    break;
                }
            }
        }
        this.collectCoins(coinFromX, fromY);
        const tool = this.tube;
        if (tool.state === "held") {
            Object.assign(tool, this.hand());
        } else if (tool.state === "flying") {
            const hit = tubeStep(tool, this.platforms, this.hasPower, this.ticks);
            if (hit?.kind === "socket") {
                hit.platform.locked = false;
                tool.x = hit.platform.x;
                tool.y = hit.platform.y + 13;
                tool.state = "resting";
                tool.support = hit.platform;
                this.events.push("unlock");
            } else if (hit) {
                tool.y = hit.platform.y + 4;
                tool.vy *= -0.32;
                tool.vx *= 0.6;
                this.events.push("hit");
                if (tool.vy < 53) {
                    tool.state = "resting";
                    tool.support = hit.platform;
                }
            }
        } else if (tool.state === "returning") {
            const hand = this.hand();
            const distance = Math.hypot(hand.x - tool.x, hand.y - tool.y);
            if (distance <= 15) {
                this.holdTool();
            } else {
                const progress = Math.min(1, 790 * STEP / distance);
                tool.x += (hand.x - tool.x) * progress;
                tool.y += (hand.y - tool.y) * progress;
            }
        }
        const fallLimit = this.highest.y - 182;
        if (tool.y < fallLimit + 4 && this.remoteRecall) tool.state = "returning";
        else if (!this.remoteRecall && tool.state !== "held" &&
            (tool.y < fallLimit + 18 - PICKUP_RADIUS ||
                tool.state === "resting" && tool.support && !this.platforms.includes(tool.support))) {
            this.dead = true;
            this.events.push("lost");
        }
        if (tool.state === "held" && p.grounded && this.hasCharger(p.grounded)) this.refill();
        if (!this.dead && p.y < fallLimit) {
            this.dead = true;
            this.events.push("fall");
        }
    }
}
