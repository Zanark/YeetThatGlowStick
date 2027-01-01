import { DIFFICULTIES, SKINS, WIDTH } from "./engine.mjs";

const trim = ["#79d9b6", "#cac2ed", "#e99973", "#99cdf5"];
const stone = ["#54706b", "#67648a", "#8a685c", "#567998"];
const positions = [0, 5, 5, 0];
const spans = [48, 40, 42, 42];
const helmetColors = [0xb96b49, 0xde7e3b, 0xfebb1f, 0xfedb3a, 0xffad13, 0xfff052];
const helmetRows = [12, 10, 9, 10, 12, 10, 9, 10, 12, 8, 8, 12];

function atlas() {
    const image = new Image();
    image.src = new URL("./atlas.png", import.meta.url).href;
    return image;
}

function scoutPalettes(art) {
    const variants = new Map();
    return id => {
        if (id === "standard" || !art.naturalWidth) return art;
        if (variants.has(id)) return variants.get(id);
        const palette = SKINS.helmet.find(skin => skin.id === id)?.palette;
        if (!palette) return art;
        const sprite = document.createElement("canvas");
        sprite.width = 384;
        sprite.height = 32;
        const ctx = sprite.getContext("2d");
        ctx.drawImage(art, 0, 0);
        const image = ctx.getImageData(0, 0, 384, 32);
        const { data } = image;
        for (let x = 0; x < 384; x++) {
            const first = helmetRows[Math.floor(x / 32)];
            for (let y = first; y < first + 9; y++) {
                const i = (y * 384 + x) * 4;
                if (!data[i + 3]) continue;
                const color = helmetColors.indexOf((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
                if (color < 0) continue;
                const next = palette[color];
                data[i] = next >> 16;
                data[i + 1] = next >> 8 & 255;
                data[i + 2] = next & 255;
            }
        }
        ctx.putImageData(image, 0, 0);
        variants.set(id, sprite);
        return sprite;
    };
}

const letters = {
    A: [14, 17, 17, 31, 17, 17, 17],
    C: [15, 16, 16, 16, 16, 16, 15],
    E: [31, 16, 16, 30, 16, 16, 31],
    G: [15, 16, 16, 23, 17, 17, 15],
    H: [17, 17, 17, 31, 17, 17, 17],
    I: [7, 2, 2, 2, 2, 2, 7],
    K: [17, 18, 20, 24, 20, 18, 17],
    L: [16, 16, 16, 16, 16, 16, 31],
    O: [14, 17, 17, 17, 17, 17, 14],
    S: [15, 16, 16, 14, 1, 1, 30],
    T: [31, 4, 4, 4, 4, 4, 4],
    W: [17, 17, 17, 21, 21, 21, 10],
    Y: [17, 17, 10, 4, 4, 4, 4],
};

function paintWordmark(canvas) {
    const context = canvas.getContext("2d");
    for (const [text, y, color, shade] of [
        ["YEET THAT", 2, "#ffdb9a", "#8d5734"],
        ["GLOW STICK", 34, "#9af0b8", "#345c49"],
    ]) {
        let x = 0;
        for (const character of text) {
            if (character === " ") { x += 10; continue; }
            const rows = letters[character];
            for (let row = 0; row < rows.length; row++) {
                for (let col = 0; col < 5; col++) {
                    if (!(rows[row] & (16 >> col))) continue;
                    context.fillStyle = shade;
                    context.fillRect(x + col * 4 + 1, y + row * 4 + 3, 4, 4);
                    context.fillStyle = color;
                    context.fillRect(x + col * 4, y + row * 4, 4, 4);
                }
            }
            x += 24;
        }
    }
}

export function titleView(canvas, wordmark, invalidate) {
    const context = canvas.getContext("2d", { alpha: false });
    const backdrop = document.createElement("canvas");
    backdrop.width = canvas.width;
    backdrop.height = canvas.height;
    const paint = backdrop.getContext("2d");
    paintWordmark(wordmark);
    const art = atlas();
    const scoutSprite = scoutPalettes(art);
    art.addEventListener("load", () => invalidate());
    const w = canvas.width;
    const h = canvas.height;
    paint.fillStyle = "#0b1920";
    paint.fillRect(0, 0, w, h);
    for (let y = 0, row = 0; y < h; row++, y += 18) {
        for (let x = (row % 2) * 26 - 52; x < w; x += 52) {
            paint.fillStyle = row % 3 ? "#13292f" : "#162e33";
            paint.fillRect(x, y, 50, 16);
            paint.fillStyle = "#284047";
            paint.fillRect(x + 2, y + 1, 46, 1);
        }
    }
    const halo = document.createElement("canvas");
    halo.width = halo.height = 128;
    const light = halo.getContext("2d");
    let lastStick;

    function draw(seconds, equipped = { helmet: "standard", stick: "standard" }) {
        const stick = SKINS.stick.find(item => item.id === equipped.stick) ?? SKINS.stick[0];
        if (lastStick !== stick.id) {
            light.clearRect(0, 0, 128, 128);
            for (const [r, alpha] of [[62, "14"], [51, "17"], [40, "20"], [26, "28"], [12, "36"]]) {
                light.fillStyle = stick.halo + alpha;
                light.beginPath();
                light.ellipse(64, 64, r, r * .81, 0, 0, 2 * Math.PI);
                light.fill();
            }
            lastStick = stick.id;
        }
        const t = seconds % 4.8;
        const progress = (start, end) => Math.max(0, Math.min(1, (t - start) / (end - start)));
        const jump = progress(2, 2.94);
        const camera = progress(2.2, 3.65);
        const lift = Math.sin(jump * Math.PI);
        const flight = progress(.84, 1.83);
        const caught = progress(2.9, 3.38);
        const x = 347 + 59 * (jump - camera);
        const y = 144 - 36 * (jump - camera) - lift * 36;
        const tx = 364 + 59 * flight - 59 * camera + 5 * Math.sin(Math.PI * caught);
        const ty = 124 - 36 * (flight - camera) - 37 * Math.sin(Math.PI * flight);
        context.imageSmoothingEnabled = false;
        context.drawImage(backdrop, 0, 0);
        context.drawImage(halo, Math.round(tx - 64), Math.round(ty - 64));
        context.fillStyle = "#071015";
        context.fillRect(w - 31, 0, 7, h);
        context.fillStyle = "#33464a";
        context.fillRect(w - 28, 0, 1, h);
        if (art.naturalWidth) {
            for (let i = -2; i < 5; i++) {
                const lx = Math.round(303 + 59 * (i - camera));
                const ly = Math.round(144 - 36 * (i - camera));
                context.drawImage(art, 0, 36, 48, 20, lx, ly, 96, 29);
                context.fillStyle = "#93b5ac";
                context.fillRect(lx, ly, 96, 1);
            }
            const frame = lift > .025 ? (jump < .46 ? 9 : 10) : t > .6 && t < .84 ? 11 : 8;
            context.drawImage(scoutSprite(equipped.helmet), frame * 32, 0, 32, 32,
                Math.round(x - 44), Math.round(y - (frame === 8 || frame === 11 ? 77 : 71)), 88, 88);
        }
        context.save();
        context.translate(Math.round(tx), Math.round(ty));
        context.rotate(-.9 + flight * 2 * Math.PI);
        context.fillStyle = stick.halo;
        context.fillRect(-2, -10, 4, 20);
        context.fillStyle = stick.core;
        context.fillRect(-1, -8, 2, 16);
        context.restore();
    }
    return { draw, ready: art.decode().catch(() => {}) };
}

export function view(canvas, invalidate = () => {}) {
    const context = canvas.getContext("2d", { alpha: false });
    const mask = document.createElement("canvas");
    const darkness = mask.getContext("2d");
    const masonry = document.createElement("canvas");
    const wallpaper = masonry.getContext("2d", { alpha: false });
    const art = atlas();
    const scoutSprite = scoutPalettes(art);
    let height = 560;
    let bottom = -160;
    let tilesBottom = NaN;
    let deckSprites = new WeakMap();
    let pullX = 1;
    let pullY = 1;
    let layoutDirty = true;

    function makeLight(radius, strength = 1) {
        const sprite = document.createElement("canvas");
        sprite.width = sprite.height = radius * 2;
        const ctx = sprite.getContext("2d");
        const hue = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
        hue.addColorStop(0, `rgba(0,0,0,${0.99 * strength})`);
        hue.addColorStop(0.42, `rgba(0,0,0,${0.69 * strength})`);
        hue.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = hue;
        ctx.fillRect(0, 0, sprite.width, sprite.height);
        return sprite;
    }

    const heldLight = makeLight(145);
    const thrownLight = makeLight(183);
    const routeLights = Object.fromEntries(Object.entries(DIFFICULTIES)
        .map(([key, balance]) => [key, makeLight(balance.lampRadius, 0.78)]));
    const tubeSprites = new Map();
    function tubeSprite(id) {
        if (tubeSprites.has(id)) return tubeSprites.get(id);
        const skin = SKINS.stick.find(item => item.id === id) ?? SKINS.stick[0];
        const sprite = document.createElement("canvas");
        sprite.width = 60;
        sprite.height = 48;
        const ctx = sprite.getContext("2d");
        ctx.shadowColor = skin.halo;
        ctx.shadowBlur = 14;
        ctx.fillStyle = skin.color;
        ctx.fillRect(21, 22, 18, 4);
        ctx.shadowBlur = 0;
        ctx.fillStyle = skin.core;
        ctx.fillRect(23, 23, 14, 2);
        tubeSprites.set(id, sprite);
        return sprite;
    }
    const coinSprite = document.createElement("canvas");
    coinSprite.width = 10;
    coinSprite.height = 12;
    const coinPaint = coinSprite.getContext("2d");
    coinPaint.fillStyle = "#844425";
    coinPaint.fillRect(2, 0, 6, 12);
    coinPaint.fillRect(0, 2, 10, 8);
    coinPaint.fillStyle = "#ffd17b";
    coinPaint.fillRect(2, 1, 6, 10);
    coinPaint.fillRect(1, 3, 8, 6);
    coinPaint.fillStyle = "#e59142";
    coinPaint.fillRect(3, 3, 4, 6);
    coinPaint.fillStyle = "#fff0ad";
    coinPaint.fillRect(3, 3, 2, 4);

    function resize() {
        const rect = canvas.getBoundingClientRect();
        if (rect.width >= 1 && rect.height >= 1) {
            height = Math.max(90, Math.min(1600, Math.round(WIDTH * rect.height / rect.width)));
            pullX = WIDTH / rect.width;
            pullY = height / rect.height;
        }
        if (canvas.width !== WIDTH || canvas.height !== height) {
            canvas.width = mask.width = masonry.width = WIDTH;
            canvas.height = mask.height = height;
            masonry.height = height + 112;
            tilesBottom = NaN;
        }
        context.imageSmoothingEnabled = false;
        layoutDirty = false;
    }

    art.addEventListener("load", () => {
        deckSprites = new WeakMap();
        invalidate();
    });
    const ready = art.decode().catch(() => {});
    new ResizeObserver(() => {
        layoutDirty = true;
        invalidate();
    }).observe(canvas);
    const line = (ctx, x, y, w, h, color) => {
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(x), Math.round(y), w, h);
    };
    const screen = y => height - (y - bottom);

    function paintMasonry(base) {
        wallpaper.fillStyle = "#263d3e";
        wallpaper.fillRect(0, 0, WIDTH, masonry.height);
        const yAt = y => masonry.height - (y - base);
        for (let row = base / 24; row * 24 < base + masonry.height; row++) {
            const y = yAt(row * 24 + 24);
            for (let col = -1; col < 7; col++) {
                const x = col * 67 + (row % 2 ? 33 : 0);
                const shade = Math.abs((row * 197 ^ (col * 37)) % 3);
                line(wallpaper, x, y, 65, 21, ["#2e4749", "#344b4d", "#2b4547"][shade]);
                line(wallpaper, x, y + 1, 62, 2, "#3c5656");
                line(wallpaper, x, y + 16, 66, 5, "#263a3d");
                if (shade === 0) {
                    line(wallpaper, x + 17, y + 6, 24, 3, "#2a4246");
                    line(wallpaper, x + 36, y + 9, 19, 2, "#324e4c");
                }
            }
        }
        for (const x of [10, WIDTH - 23]) {
            line(wallpaper, x, 0, 13, masonry.height, "#14262b");
            line(wallpaper, x + 2, 0, 2, masonry.height, "#49615c");
            for (let row = base / 96; row * 96 < base + masonry.height; row++) {
                line(wallpaper, x - 3, yAt(row * 96), 19, 5, "#435853");
            }
        }
    }

    function bricks() {
        // One 96-unit course of headroom keeps slow camera motion on the same bitmap.
        const base = Math.floor(Math.round(bottom) / 96) * 96;
        if (base !== tilesBottom) {
            paintMasonry(base);
            tilesBottom = base;
        }
        context.drawImage(masonry, 0, masonry.height - height - (Math.round(bottom) - base), WIDTH, height, 0, 0, WIDTH, height);
    }

    function deck(p, charger) {
        const y = Math.round(screen(p.y)) - 24;
        if (y < -48 || y > height) return;
        if (p.motion) {
            const m = p.motion;
            const left = m.center - m.travel;
            const right = m.center + m.travel;
            line(context, left, y + 28, right - left, 3, "#263337");
            line(context, left, y + 28, right - left, 1, "#6c8074");
            for (const x of [left, right]) line(context, x - 1, y + 25, 3, 8, "#a58d62");
        }
        let cached = deckSprites.get(p);
        if (!cached || cached.locked !== p.locked) {
            cached = { locked: p.locked, image: paintDeck(p, charger) };
            deckSprites.set(p, cached);
        }
        context.drawImage(cached.image, Math.round(p.x - p.width / 2), y);
    }

    function paintDeck(p, charger) {
        const image = document.createElement("canvas");
        image.width = p.width;
        image.height = 48;
        const ctx = image.getContext("2d");
        ctx.imageSmoothingEnabled = false;
        const x = Math.round(p.x - p.width / 2);
        const center = p.x - x;
        const y = 24;
        const w = p.width;
        const color = trim[p.style];
        if (p.locked) {
            line(ctx, 0, y, w, 13, "#3d312b");
            line(ctx, 0, y + 1, w, 2, "#bb8c55");
            for (let i = 3; i < w - 5; i += 13) {
                line(ctx, i, y + 6, 6, 3, "#dd9e60");
            }
            line(ctx, center - 12, y - 14, 24, 14, "#554238");
            line(ctx, center - 10, y - 22, 20, 13, "#d99d65");
            line(ctx, center - 7, y - 19, 14, 8, "#242126");
        } else {
            if (art.naturalWidth) {
                ctx.drawImage(art, positions[p.style], 32 + 24 * p.style + 4, spans[p.style], 20, 0, y, w, 24);
            } else {
                line(ctx, 0, y, w, 17, stone[p.style]);
            }
            line(ctx, 0, y, w, 2, color);
            line(ctx, 0, y + 2, w, 3, "#254245");
            for (let i = 9; i < w - 3; i += 21 - p.style * 2) {
                line(ctx, i, y + 3, 2 + p.style, p.style === 3 ? 6 : 3, color);
            }
            line(ctx, 0, y + 2, 2, 8, color);
            line(ctx, w - 2, y + 2, 2, 8, color);
            line(ctx, 0, y, w, 2, "#f4f6f8");
            line(ctx, 0, y + 2, 2, 4, "#f4f6f8");
            line(ctx, w - 2, y + 2, 2, 4, "#f4f6f8");
            if (p.motion) {
                line(ctx, center - 13, y + 6, 26, 7, "#332b21");
                line(ctx, center - 9, y + 8, 5, 3, "#f2ba74");
                line(ctx, center + 4, y + 8, 5, 3, "#f2ba74");
            }
            if (charger) {
                line(ctx, center - 8, y - 15, 16, 12, "#152d28");
                line(ctx, center - 6, y - 14, 12, 2, "#83ebae");
                line(ctx, center - 1, y - 12, 3, 6, "#b7ffd0");
                line(ctx, center - 3, y - 10, 7, 2, "#b7ffd0");
            }
        }
        return image;
    }

    function scout(g, aiming, time, helmet) {
        const p = g.player;
        const x = Math.round(p.x);
        const y = Math.round(screen(p.y));
        const frame = aiming ? 11 : !p.grounded ? (p.vy > 30 ? 9 : 10) :
            Math.abs(p.vx) > 20 ? Math.floor(time * 10) % 8 : 8;
        if (art.naturalWidth) {
            context.save();
            context.translate(x, y);
            context.scale(p.face, 1);
            context.drawImage(scoutSprite(helmet), frame * 32, 0, 32, 32, -21, -35, 42, 42);
            context.restore();
        } else {
            line(context, x - 10, y - 24, 20, 21, "#84999a");
            line(context, x - 12, y - 30, 24, 10, "#f9bf59");
            line(context, x + p.face * 4 - 3, y - 18, 6, 4, "#ffeead");
            line(context, x - 10, y - 4, 7, 4, "#f5ad55");
            line(context, x + 3, y - 4, 7, 4, "#f5ad55");
        }
    }

    function lampPoint(p) {
        return [Math.round((p.motion?.center ?? p.x) + Math.min(p.width * 0.35, 45) * (p.level % 2 ? 1 : -1)),
            Math.round(screen(p.y + 35))];
    }

    function overlayLight(g, stick) {
        const tool = g.tube;
        const stickLight = tool.state === "held" ? heldLight : thrownLight;
        const lamp = routeLights[g.difficulty];
        const radius = lamp.width * 0.5;
        const y = screen(tool.y);
        darkness.globalCompositeOperation = "copy";
        darkness.fillStyle = "#010407";
        darkness.fillRect(0, 0, WIDTH, height);
        darkness.globalCompositeOperation = "destination-out";
        for (const p of g.platforms) {
            if (!g.hasLamp(p)) continue;
            const [x, row] = lampPoint(p);
            if (row >= -radius && row <= height + radius) darkness.drawImage(lamp, x - radius, row - radius);
        }
        if (g.hasPower) {
            const size = stickLight.width * (0.75 + g.charge * 0.0025);
            darkness.drawImage(stickLight, tool.x - size / 2, y - size / 2, size, size);
        }
        context.drawImage(mask, 0, 0);
        for (const p of g.platforms) {
            if (!g.hasLamp(p)) continue;
            const [x, row] = lampPoint(p);
            if (row >= -5 && row < height + 5) {
                line(context, x - 7, row - 4, 14, 8, "#47392e");
                line(context, x - 5, row - 1, 10, 3, "#ffe3ab");
            }
        }
        if (!g.hasPower) return;
        context.save();
        context.translate(tool.x, y);
        context.rotate(tool.state === "flying" ? -Math.atan2(tool.vy, tool.vx) : tool.state === "held" ? -0.95 * g.player.face : 0);
        context.drawImage(tubeSprite(stick), -30, -24);
        context.restore();
    }

    function draw(g, preview, time, dt, instant, equipped = { helmet: "standard", stick: "standard" }) {
        if (layoutDirty) {
            resize();
            instant = true;
        }
        const desired = g.highest.y - (height < 180 ? height * 0.24 : height * 0.34);
        bottom = instant || g.score === 0 || Math.abs(desired - bottom) < 0.25 ? desired :
            bottom + (desired - bottom) * Math.min(1, dt * 10);
        bricks();
        for (const p of g.platforms) deck(p, g.hasCharger(p));
        for (const coin of g.coins) {
            const y = Math.round(screen(coin.ledge.y + 17));
            if (!coin.collected && y > -6 && y < height + 6) {
                context.drawImage(coinSprite, Math.round(coin.ledge.x + coin.offset) - 5, y - 6);
            }
        }
        scout(g, preview !== null, time, equipped.helmet);
        overlayLight(g, equipped.stick);
        if (preview) {
            for (const p of preview.points) {
                line(context, p.x - 1, screen(p.y) - 1, 3, 3, "#a2ddcc");
            }
            const end = preview.points.at(-1);
            if (end && preview.hit) {
                context.strokeStyle = preview.hit.kind === "socket" ? "#8effbc" : "#ffcf82";
                context.lineWidth = 2;
                context.strokeRect(Math.round(end.x) - 4, Math.round(screen(end.y)) - 4, 8, 8);
            }
        }
        return bottom !== desired;
    }

    return {
        draw,
        ready,
        canSee(ledge) {
            return ledge.y >= bottom - 28 && ledge.y <= bottom + height + 28;
        },
        point(clientX, clientY) {
            const rect = canvas.getBoundingClientRect();
            return {
                x: (clientX - rect.left) * WIDTH / Math.max(1, rect.width),
                y: bottom + (rect.bottom - clientY) * height / Math.max(1, rect.height),
            };
        },
        pull(dx, dy) {
            if (layoutDirty) resize();
            return [dx * pullX, dy * pullY];
        },
    };
}
