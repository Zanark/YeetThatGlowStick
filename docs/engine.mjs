export const WIDTH = 384;
export const STEP = 1 / 120;
export const BEST_KEY = "yeetthatglowstick.endless.best.v1";
const SETTINGS_KEY = "yeetthatglowstick.endless.settings.v1";
export const DEFAULT_SETTINGS = Object.freeze({ volume: 70, reduceMotion: false, hints: true });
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

export function recordStore(storage) {
    const memory = { easy: 0, normal: 0, hard: 0 };
    let settings = { ...DEFAULT_SETTINGS };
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
        while (this.platforms.at(-1).level < current + 9) {
            const ledge = nextLedge(this.platforms.at(-1), this.seed, this.difficulty);
            ledge.x = ledgeX(ledge, this.ticks);
            this.platforms.push(ledge);
        }
    }

    get score() { return this.highest.level; }
    get target() { return this.platforms.find(p => p.level === this.score + 1); }
    get hasPower() { return this.charge > 0; }
    get hasInfiniteCharge() { return this.balance.throwCost === 0; }
    get canPowerSocket() { return this.charge > (this.tube.state === "held" ? this.balance.throwCost : 0); }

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
        const hand = this.hand();
        if (Math.hypot(hand.x - this.tube.x, hand.y - this.tube.y) < 37) {
            this.holdTool();
        } else {
            this.tube.state = "returning";
        }
        this.events.push("retrieve");
        return true;
    }

    holdTool() {
        Object.assign(this.tube, this.hand(), { state: "held" });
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

    tick(move, aiming = false, active = true) {
        if (this.dead) return;
        const p = this.player;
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
        if (tool.y < this.highest.y - 178) tool.state = "returning";
        if (tool.state === "held" && p.grounded && this.hasCharger(p.grounded)) this.refill();
        if (p.y < this.highest.y - 182) {
            this.dead = true;
            this.events.push("fall");
        }
    }
}
