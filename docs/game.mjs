import { BEST_KEY, Climb, STEP, pullVelocity, recordStore } from "./engine.mjs";
import { view } from "./view.mjs";

const byId = id => document.getElementById(id);
const canvas = byId("game");
const drawing = view(canvas);
const run = new Climb();
const records = recordStore(() => window.localStorage);
const keys = new Set();
const buttons = new Map();
const overlay = byId("overlay");
const touchInput = matchMedia("(pointer: coarse)");
let mode = "climb";
let aim = null;
let previous = 0;
let accumulator = 0;
let animation = 0;
let snap = true;
let best = records.read();
let personalRecord = false;
let audio = null;
let sound = false;
const notes = { jump: [191, 285], toss: [411, 218], unlock: [365, 665], score: [292, 418], hit: [158, 89], fall: [224, 58] };

function cue(event) {
    if (!sound || !audio || audio.state !== "running" || !notes[event]) return;
    const at = audio.currentTime;
    const node = audio.createOscillator();
    const level = audio.createGain();
    const [start, end] = notes[event];
    node.type = event === "fall" ? "triangle" : "sine";
    node.frequency.setValueAtTime(start, at);
    node.frequency.exponentialRampToValueAtTime(end, at + 0.08);
    level.gain.setValueAtTime(0.0001, at);
    level.gain.exponentialRampToValueAtTime(0.09, at + 0.012);
    level.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
    node.connect(level);
    level.connect(audio.destination);
    node.start(at);
    node.stop(at + 0.12);
}

function showScore() {
    byId("score").value = String(run.score);
    byId("best").value = String(best);
    byId("status").textContent = personalRecord ? "New personal best" : "Beat your best";
    byId("storage").hidden = records.persistent;
}

function showTool() {
    const held = run.tube.state === "held";
    const button = byId("toss");
    button.textContent = held ? "Throw" : "Recall";
    button.setAttribute("aria-label", held ? "Throw glowstick" : "Recall glowstick");
    const message = run.target.locked ?
        (held ? "Throw into the amber lock to open the next ledge." : "Recall the glowstick to try another throw.") :
        (run.score < 2 ? "Climb the ledges. Aim at amber locks." : "");
    byId("tip").textContent = aim ? "Pull back, then release." : message;
}

function clearInput() {
    keys.clear();
    buttons.clear();
    byId("left").classList.remove("active");
    byId("right").classList.remove("active");
    aim = null;
    accumulator = 0;
}

function setMode(next, focusOverlay = false) {
    mode = next;
    clearInput();
    overlay.hidden = next === "climb";
    byId("pause").setAttribute("aria-expanded", String(next !== "climb"));
    byId("pause").setAttribute("aria-label", next === "pause" ? "Resume game" : "Pause game");
    byId("pause").disabled = next === "over";
    if (next === "climb") {
        if (overlay.contains(document.activeElement)) canvas.focus({ preventScroll: true });
        showTool();
        return;
    }
    const fell = next === "over";
    byId("overlay-title").textContent = fell ? "Run over" : "Paused";
    byId("summary").textContent = fell ?
        `${run.score} ${run.score === 1 ? "ledge" : "ledges"}. ${personalRecord ? "New best!" : `Best: ${best}.`}` :
        "The climb will wait.";
    byId("primary").textContent = fell ? "Try again" : "Resume";
    byId("secondary").hidden = fell;
    if (focusOverlay && !touchInput.matches) byId("primary").focus({ preventScroll: true });
}

function restart() {
    run.restart();
    personalRecord = false;
    best = records.read();
    snap = true;
    setMode("climb");
    showScore();
}

function action() {
    if (mode !== "climb") return;
    aim = null;
    if (run.tube.state === "held") run.quickToss();
    else run.retrieve();
    showTool();
}

function direction() {
    const left = keys.has("ArrowLeft") || keys.has("KeyA") || [...buttons.values()].includes(-1);
    const right = keys.has("ArrowRight") || keys.has("KeyD") || [...buttons.values()].includes(1);
    return Number(right) - Number(left);
}

function aimVelocity() {
    if (!aim) return null;
    return pullVelocity(...drawing.pull(aim.dx, aim.dy));
}

function frame(now) {
    const dt = previous ? Math.min(0.067, (now - previous) / 1000) : 0;
    previous = now;
    if (mode === "climb") {
        accumulator += dt;
        const move = direction();
        while (accumulator >= STEP && !run.dead) {
            run.tick(move);
            accumulator -= STEP;
            animation += STEP;
        }
        for (const event of run.events) {
            cue(event);
            if (event === "score") {
                const earlierBest = records.read();
                best = records.save(run.score);
                personalRecord ||= best > earlierBest;
                showScore();
            }
            if (event === "unlock" || event === "score") showTool();
        }
        run.events.length = 0;
        if (run.dead) setMode("over", true);
        if (run.tube.state === "held" && byId("toss").textContent !== "Throw") showTool();
    }
    drawing.draw(run, aim ? run.guide(aimVelocity()) : null, animation, dt, snap);
    snap = false;
    requestAnimationFrame(frame);
}

function bindHold(id, sign) {
    const button = byId(id);
    button.addEventListener("pointerdown", event => {
        if (mode !== "climb" || event.button !== 0) return;
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        buttons.set(event.pointerId, sign);
        button.classList.add("active");
    });
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
        button.addEventListener(name, event => {
            buttons.delete(event.pointerId);
            if (![...buttons.values()].includes(sign)) button.classList.remove("active");
        });
    }
}

bindHold("left", -1);
bindHold("right", 1);
byId("jump").addEventListener("pointerdown", event => {
    if (mode === "climb" && event.button === 0) {
        event.preventDefault();
        run.jump();
    }
});
byId("jump").addEventListener("click", event => {
    if (event.detail === 0 && mode === "climb") run.jump();
});
byId("toss").addEventListener("click", action);
byId("pause").addEventListener("click", () => setMode(mode === "climb" ? "pause" : "climb", true));
byId("primary").addEventListener("click", () => mode === "over" ? restart() : setMode("climb"));
byId("secondary").addEventListener("click", restart);
byId("sound").addEventListener("click", async () => {
    if (!sound) {
        try {
            audio ??= new AudioContext();
            await audio.resume();
        } catch {
            byId("sound").textContent = "Sound unavailable";
            return;
        }
    }
    sound = !sound;
    byId("sound").textContent = sound ? "Sound on" : "Sound off";
    byId("sound").setAttribute("aria-pressed", String(sound));
});

canvas.addEventListener("pointerdown", event => {
    if (mode !== "climb" || event.button !== 0 || aim || run.tube.state !== "held") return;
    canvas.setPointerCapture(event.pointerId);
    aim = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
    showTool();
});
canvas.addEventListener("pointermove", event => {
    if (aim?.id !== event.pointerId) return;
    aim.dx = event.clientX - aim.x;
    aim.dy = event.clientY - aim.y;
});
canvas.addEventListener("pointerup", event => {
    if (aim?.id !== event.pointerId) return;
    aim.dx = event.clientX - aim.x;
    aim.dy = event.clientY - aim.y;
    run.toss(aimVelocity());
    aim = null;
    showTool();
});
for (const name of ["pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(name, event => {
        if (aim?.id === event.pointerId) {
            aim = null;
            showTool();
        }
    });
}

const jumpKeys = new Set(["Space", "KeyW", "ArrowUp"]);
const moveKeys = new Set(["ArrowLeft", "ArrowRight", "KeyA", "KeyD"]);
addEventListener("keydown", event => {
    const { code, repeat } = event;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target instanceof HTMLButtonElement && (code === "Space" || code === "Enter")) return;
    if (jumpKeys.has(code) || moveKeys.has(code) || code === "Escape") event.preventDefault();
    if (moveKeys.has(code) && mode === "climb") keys.add(code);
    if (repeat) return;
    if (code === "KeyR" || (mode === "over" && (jumpKeys.has(code) || code === "Enter"))) {
        restart();
    } else if (code === "Escape" || code === "KeyP") {
        if (aim) { aim = null; showTool(); }
        else if (mode !== "over") setMode(mode === "climb" ? "pause" : "climb", true);
    } else if (mode === "climb") {
        if (jumpKeys.has(code)) run.jump();
        if (code === "KeyX") action();
        if (code === "KeyE") { run.retrieve(); showTool(); }
    }
});
addEventListener("keyup", event => keys.delete(event.code));
function suspend() {
    clearInput();
    if (mode === "climb") setMode("pause");
}
addEventListener("blur", suspend);
document.addEventListener("visibilitychange", () => { if (document.hidden) suspend(); });
addEventListener("storage", event => {
    if (event.key === BEST_KEY) { best = records.read(); showScore(); }
});
function updateHelp() {
    byId("help").textContent = touchInput.matches ?
        "Hold arrows to move. Drag the shaft to aim." : "A/D move \u00b7 Space jump \u00b7 X throw \u00b7 E recall";
}
touchInput.addEventListener("change", updateHelp);
updateHelp();
showScore();
showTool();
requestAnimationFrame(frame);
