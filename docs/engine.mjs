export const WIDTH = 384;
export const STEP = 1 / 120;
export const BEST_KEY = "yeetthatglowstick.endless.best.v1";
const LEFT = 28;
const RIGHT = WIDTH - LEFT;
const HALF = 10;
const GRAVITY = 1780;
const JUMP = 626;
const TUBE_GRAVITY = 920;
const BRAKE = 3100;
const SEED = 0x59e7a00d;

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const approach = (n, target, amount) => clamp(target, n - amount, n + amount);

function noise(index, salt) {
    let n = Math.imul(index ^ SEED, 0x45d9f3b) ^ salt;
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function nextLedge(previous) {
    const level = previous.level + 1;
    const tier = Math.min(1, level / 75);
    const width = Math.round(159 - tier * 59 + noise(level, 8) * 26);
    const shift = Math.round(34 + tier * 12 + noise(level, 27) * 45);
    const direction = previous.x < 111 ? 1 : previous.x > 273 ? -1 : noise(level, 45) < 0.5 ? -1 : 1;
    const x = clamp(previous.x + direction * shift, LEFT + width / 2, RIGHT - width / 2);
    const y = previous.y + Math.round(63 + tier * 16 + noise(level, 17) * 12);
    const locked = level % 6 === 3 || (level >= 36 && level % 6 === 0);
    return { level, x, y, width, locked, style: Math.floor(noise(level, 91) * 4) };
}

export function recordStore(storage) {
    let memory = 0;
    let persistent = true;
    function read() {
        try {
            const value = storage().getItem(BEST_KEY);
            if (value !== null && /^\d+$/.test(value)) {
                const n = Number(value);
                if (Number.isSafeInteger(n)) memory = Math.max(memory, n);
            }
        } catch {
            persistent = false;
        }
        return memory;
    }
    return {
        read,
        save(score) {
            const before = read();
            if (Number.isSafeInteger(score) && score > before) {
                memory = score;
                try {
                    storage().setItem(BEST_KEY, String(score));
                } catch {
                    persistent = false;
                }
            }
            return memory;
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

function tubeStep(tube, platforms) {
    const fromX = tube.x;
    const fromY = tube.y;
    tube.vy -= TUBE_GRAVITY * STEP;
    tube.y += tube.vy * STEP;
    tube.x = clamp(tube.x + tube.vx * STEP, LEFT + 4, RIGHT - 4);
    if (tube.x === LEFT + 4 || tube.x === RIGHT - 4) tube.vx *= -0.45;
    for (const p of platforms) {
        if (p.locked && Math.abs(tube.x - p.x) <= 22 && Math.abs(tube.y - p.y - 13) <= 11) {
            return { platform: p, kind: "socket" };
        }
        const top = p.y + 4;
        if (tube.vy < 0 && fromY >= top && tube.y <= top) {
            const x = fromX + (tube.x - fromX) * ((fromY - top) / (fromY - tube.y));
            if (onDeck(x, p, 3)) return { platform: p, kind: "deck" };
        }
    }
    return null;
}

export class Climb {
    constructor() { this.restart(); }

    restart() {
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
        while (this.platforms.at(-1).level < current + 9) this.platforms.push(nextLedge(this.platforms.at(-1)));
    }

    get score() { return this.highest.level; }
    get target() { return this.platforms.find(p => p.level === this.score + 1); }

    hand(direction = this.player.face) {
        return { x: this.player.x + direction * 15, y: this.player.y + 24 };
    }

    jump() {
        if (!this.dead) this.player.buffer = 0.16;
    }

    toss(velocity) {
        if (this.dead || this.tube.state !== "held" || !velocity) return false;
        const direction = Math.abs(velocity.vx) >= 12 ? Math.sign(velocity.vx) : this.player.face;
        this.player.face = direction;
        this.tube = { ...this.hand(direction), ...velocity, state: "flying" };
        this.events.push("toss");
        return true;
    }

    quickToss() {
        if (this.dead || !this.player.grounded) return false;
        const goal = this.target;
        const hand = this.hand(Math.sign(goal.x - this.player.x) || this.player.face);
        const seconds = 0.43 + Math.abs(goal.x - hand.x) / 900;
        return this.toss({
            vx: (goal.x - hand.x) / seconds,
            vy: (goal.y + 13 - hand.y) / seconds + TUBE_GRAVITY * seconds / 2,
        });
    }

    retrieve() {
        if (this.dead || this.tube.state === "held") return false;
        const hand = this.hand();
        if (Math.hypot(hand.x - this.tube.x, hand.y - this.tube.y) < 37) {
            Object.assign(this.tube, hand);
            this.tube.state = "held";
        } else {
            this.tube.state = "returning";
        }
        this.events.push("retrieve");
        return true;
    }

    guide(velocity) {
        if (!velocity || this.tube.state !== "held") return { points: [], hit: null };
        const direction = Math.abs(velocity.vx) >= 12 ? Math.sign(velocity.vx) : this.player.face;
        const tube = { ...this.hand(direction), ...velocity };
        const points = [];
        for (let i = 0; i < 144; i++) {
            if (i % 7 === 0) points.push({ x: tube.x, y: tube.y });
            const hit = tubeStep(tube, this.platforms);
            if (hit) {
                points.push({ x: tube.x, y: tube.y });
                return { points, hit };
            }
        }
        return { points, hit: null };
    }

    tick(move) {
        if (this.dead) return;
        const p = this.player;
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
                    const x = fromX + (p.x - fromX) * ((fromY - ledge.y) / (fromY - p.y));
                    if (!onDeck(x, ledge, HALF * 0.65)) continue;
                    p.grounded = ledge;
                    p.y = ledge.y;
                    p.vy = 0;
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
            const hit = tubeStep(tool, this.platforms);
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
                if (tool.vy < 53) tool.state = "resting";
            }
        } else if (tool.state === "returning") {
            const hand = this.hand();
            const distance = Math.hypot(hand.x - tool.x, hand.y - tool.y);
            if (distance <= 15) {
                tool.state = "held";
                Object.assign(tool, hand);
            } else {
                const progress = Math.min(1, 790 * STEP / distance);
                tool.x += (hand.x - tool.x) * progress;
                tool.y += (hand.y - tool.y) * progress;
            }
        }
        if (tool.y < this.highest.y - 178) tool.state = "returning";
        if (p.y < this.highest.y - 182) {
            this.dead = true;
            this.events.push("fall");
        }
    }
}
