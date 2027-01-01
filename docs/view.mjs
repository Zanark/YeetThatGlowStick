import { WIDTH } from "./engine.mjs";

const trim = ["#79d9b6", "#cac2ed", "#e99973", "#99cdf5"];
const stone = ["#54706b", "#67648a", "#8a685c", "#567998"];
const positions = [0, 5, 5, 0];
const spans = [48, 40, 42, 42];

function atlas() {
    const image = new Image();
    image.src = new URL("./atlas.png", import.meta.url).href;
    return image;
}

export function view(canvas) {
    const context = canvas.getContext("2d", { alpha: false });
    const mask = document.createElement("canvas");
    const darkness = mask.getContext("2d");
    const art = atlas();
    let height = 560;
    let bottom = -160;

    function resize() {
        const rect = canvas.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return;
        height = Math.max(225, Math.min(1600, Math.round(WIDTH * rect.height / rect.width)));
        if (canvas.width !== WIDTH || canvas.height !== height) {
            canvas.width = mask.width = WIDTH;
            canvas.height = mask.height = height;
        }
        context.imageSmoothingEnabled = false;
    }

    resize();
    new ResizeObserver(resize).observe(canvas);
    const line = (x, y, w, h, color) => {
        context.fillStyle = color;
        context.fillRect(Math.round(x), Math.round(y), w, h);
    };
    const screen = y => height - (y - bottom);

    function bricks() {
        context.fillStyle = "#263d3e";
        context.fillRect(0, 0, WIDTH, height);
        for (let row = Math.floor(bottom / 24); row * 24 < bottom + height + 24; row++) {
            const y = Math.round(screen(row * 24 + 24));
            for (let col = -1; col < 7; col++) {
                const x = col * 67 + (row % 2 ? 33 : 0);
                const shade = Math.abs((row * 197 ^ (col * 37)) % 3);
                line(x, y, 65, 21, ["#2e4749", "#344b4d", "#2b4547"][shade]);
                line(x, y + 1, 62, 2, "#3c5656");
                line(x, y + 16, 66, 5, "#263a3d");
                if (shade === 0) {
                    line(x + 17, y + 6, 24, 3, "#2a4246");
                    line(x + 36, y + 9, 19, 2, "#324e4c");
                }
            }
        }
        for (const x of [10, WIDTH - 23]) {
            line(x, 0, 13, height, "#14262b");
            line(x + 2, 0, 2, height, "#49615c");
            for (let row = Math.floor(bottom / 96); row * 96 < bottom + height; row++) {
                line(x - 3, screen(row * 96), 19, 5, "#435853");
            }
        }
    }

    function deck(p) {
        const y = Math.round(screen(p.y));
        if (y < -28 || y > height + 5) return;
        const x = Math.round(p.x - p.width / 2);
        const w = p.width;
        const color = trim[p.style];
        if (p.locked) {
            line(x, y, w, 13, "#3d312b");
            line(x, y + 1, w, 2, "#bb8c55");
            for (let i = 3; i < w - 5; i += 13) {
                line(x + i, y + 6, 6, 3, "#dd9e60");
            }
            line(p.x - 12, y - 14, 24, 14, "#554238");
            line(p.x - 10, y - 22, 20, 13, "#d99d65");
            line(p.x - 7, y - 19, 14, 8, "#242126");
        } else {
            if (art.naturalWidth) {
                context.drawImage(art, positions[p.style], 32 + 24 * p.style + 4, spans[p.style], 20, x, y, w, 24);
            } else {
                line(x, y, w, 17, stone[p.style]);
            }
            line(x, y, w, 2, color);
            line(x, y + 2, w, 3, "#254245");
            for (let i = 9; i < w - 3; i += 21 - p.style * 2) {
                line(x + i, y + 3, 2 + p.style, p.style === 3 ? 6 : 3, color);
            }
            line(x, y + 2, 2, 8, color);
            line(x + w - 2, y + 2, 2, 8, color);
        }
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
            line(x - 10, y - 24, 20, 21, "#84999a");
            line(x - 12, y - 30, 24, 10, "#f9bf59");
            line(x + p.face * 4 - 3, y - 18, 6, 4, "#ffeead");
            line(x - 10, y - 4, 7, 4, "#f5ad55");
            line(x + 3, y - 4, 7, 4, "#f5ad55");
        }
    }

    function light(x, y, radius, inner) {
        const hue = darkness.createRadialGradient(x, y, 0, x, y, radius);
        hue.addColorStop(0, `rgba(0,0,0,${inner})`);
        hue.addColorStop(0.42, "rgba(0,0,0,.69)");
        hue.addColorStop(1, "rgba(0,0,0,0)");
        darkness.fillStyle = hue;
        darkness.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }

    function overlayLight(g) {
        const tool = g.tube;
        const y = screen(tool.y);
        darkness.globalCompositeOperation = "source-over";
        darkness.clearRect(0, 0, WIDTH, height);
        darkness.fillStyle = "#010407";
        darkness.fillRect(0, 0, WIDTH, height);
        darkness.globalCompositeOperation = "destination-out";
        light(tool.x, y, tool.state === "held" ? 145 : 183, 0.99);
        context.drawImage(mask, 0, 0);
        context.save();
        context.translate(tool.x, y);
        context.rotate(tool.state === "flying" ? -Math.atan2(tool.vy, tool.vx) : tool.state === "held" ? -0.95 * g.player.face : 0);
        context.shadowColor = "#62ef9f";
        context.shadowBlur = 14;
        line(-9, -2, 18, 4, "#a8f7b2");
        context.shadowBlur = 0;
        line(-7, -1, 14, 2, "#eaffee");
        context.restore();
    }

    function draw(g, preview, time, dt, instant) {
        const desired = g.highest.y - height * 0.34;
        bottom = instant || g.score === 0 ? desired : bottom + (desired - bottom) * Math.min(1, dt * 10);
        bricks();
        for (const p of g.platforms) deck(p);
        scout(g, preview !== null, time);
        overlayLight(g);
        if (preview) {
            for (const p of preview.points) {
                line(p.x - 1, screen(p.y) - 1, 3, 3, "#a2ddcc");
            }
            const end = preview.points.at(-1);
            if (end && preview.hit) {
                context.strokeStyle = preview.hit.kind === "socket" ? "#8effbc" : "#ffcf82";
                context.lineWidth = 2;
                context.strokeRect(Math.round(end.x) - 4, Math.round(screen(end.y)) - 4, 8, 8);
            }
        }
    }

    return {
        draw,
        pull(dx, dy) {
            const bounds = canvas.getBoundingClientRect();
            return [dx * WIDTH / bounds.width, dy * height / bounds.height];
        },
    };
}
