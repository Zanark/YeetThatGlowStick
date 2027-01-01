import { DIFFICULTIES, WIDTH } from "./engine.mjs";

const trim = ["#79d9b6", "#cac2ed", "#e99973", "#99cdf5"];
const stone = ["#54706b", "#67648a", "#8a685c", "#567998"];
const positions = [0, 5, 5, 0];
const spans = [48, 40, 42, 42];

function atlas() {
    const image = new Image();
    image.src = new URL("./atlas.png", import.meta.url).href;
    return image;
}

export function view(canvas, invalidate = () => {}) {
    const context = canvas.getContext("2d", { alpha: false });
    const mask = document.createElement("canvas");
    const darkness = mask.getContext("2d");
    const masonry = document.createElement("canvas");
    const wallpaper = masonry.getContext("2d", { alpha: false });
    const art = atlas();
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
    const tubeSprite = document.createElement("canvas");
    tubeSprite.width = 60;
    tubeSprite.height = 48;
    const tubePaint = tubeSprite.getContext("2d");
    tubePaint.shadowColor = "#62ef9f";
    tubePaint.shadowBlur = 14;
    tubePaint.fillStyle = "#a8f7b2";
    tubePaint.fillRect(21, 22, 18, 4);
    tubePaint.shadowBlur = 0;
    tubePaint.fillStyle = "#eaffee";
    tubePaint.fillRect(23, 23, 14, 2);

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
            if (charger) {
                line(ctx, center - 8, y - 15, 16, 12, "#152d28");
                line(ctx, center - 6, y - 14, 12, 2, "#83ebae");
                line(ctx, center - 1, y - 12, 3, 6, "#b7ffd0");
                line(ctx, center - 3, y - 10, 7, 2, "#b7ffd0");
            }
        }
        return image;
    }

    function scout(g, aiming, time) {
        const p = g.player;
        const x = Math.round(p.x);
        const y = Math.round(screen(p.y));
        const frame = aiming ? 11 : !p.grounded ? (p.vy > 30 ? 9 : 10) :
            Math.abs(p.vx) > 20 ? Math.floor(time * 10) % 8 : 8;
        if (art.naturalWidth) {
            context.save();
            context.translate(x, y);
            context.scale(p.face, 1);
            context.drawImage(art, frame * 32, 0, 32, 32, -21, -35, 42, 42);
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
        return [Math.round(p.x + Math.min(p.width * 0.35, 45) * (p.level % 2 ? 1 : -1)),
            Math.round(screen(p.y + 35))];
    }

    function overlayLight(g) {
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
        context.drawImage(tubeSprite, -30, -24);
        context.restore();
    }

    function draw(g, preview, time, dt, instant) {
        if (layoutDirty) {
            resize();
            instant = true;
        }
        const desired = g.highest.y - (height < 180 ? height * 0.24 : height * 0.34);
        bottom = instant || g.score === 0 || Math.abs(desired - bottom) < 0.25 ? desired :
            bottom + (desired - bottom) * Math.min(1, dt * 10);
        bricks();
        for (const p of g.platforms) deck(p, g.hasCharger(p));
        scout(g, preview !== null, time);
        overlayLight(g);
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
