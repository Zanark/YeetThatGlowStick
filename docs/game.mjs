import { BEST_KEY, Climb, STEP, pullVelocity, recordStore } from "./engine.mjs";
import { view } from "./view.mjs";

export async function startGame(host) {
    const byId = id => document.getElementById(id);
    const canvas = byId("game");
    const run = new Climb();
    const records = host.records;
    const keys = new Set();
    const buttons = new Map();
    const overlay = byId("overlay");
    const pause = byId("pause");
    const touchInput = matchMedia("(pointer: coarse)");
    let mode = "climb";
    let aim = null;
    let aimDirty = false;
    let preview = null;
    let previous = 0;
    let accumulator = 0;
    let animation = 0;
    let snap = true;
    let frameId = null;
    let needsPaint = true;
    let cameraMoving = false;
    let hostPaused = false;
    let started = false;
    let best = 0;
    let lastToolState;
    let personalRecord = false;
    let audio = null;
    let master = null;
    let sound = host.soundEnabled();
    const toss = byId("toss");
    const drawing = view(canvas, () => {
        aimDirty = true;
        redraw();
    });
    const notes = { jump: [191, 285], toss: [411, 218], unlock: [365, 665], score: [292, 418], hit: [158, 89], fall: [224, 58] };

    function updateAudio() {
        if (master) master.gain.setValueAtTime(Number(sound && !hostPaused), audio.currentTime);
    }

    function wakeSound() {
        if (!sound || hostPaused) return;
        try {
            if (!audio) {
                audio = new AudioContext();
                master = audio.createGain();
                master.connect(audio.destination);
                updateAudio();
            }
            if (audio.state !== "running") audio.resume().catch(() => {});
        } catch {
            // Audio is optional on hardware that cannot open an output device.
        }
    }

    function cue(event) {
        if (!sound || hostPaused || !audio || audio.state !== "running" || !notes[event]) return;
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
        level.connect(master);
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
        lastToolState = run.tube.state;
        toss.textContent = held ? "Throw" : "Recall";
        toss.setAttribute("aria-label", held ? "Throw glowstick" : "Recall glowstick");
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
        aimDirty = true;
        accumulator = 0;
    }

    function setMode(next, focusOverlay = false) {
        mode = next;
        clearInput();
        overlay.hidden = next === "climb";
        pause.setAttribute("aria-expanded", String(next !== "climb"));
        pause.setAttribute("aria-label", next === "pause" ? "Resume game" : "Pause game");
        pause.disabled = next === "over";
        if (host.load) pause.textContent = next === "pause" ? "Resume" : "Pause";
        redraw();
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
        if (hostPaused) return;
        run.restart();
        personalRecord = false;
        best = records.read();
        snap = true;
        setMode("climb");
        showScore();
    }

    function action() {
        if (hostPaused || mode !== "climb") return;
        wakeSound();
        aim = null;
        aimDirty = true;
        if (run.tube.state === "held") run.quickToss();
        else run.retrieve();
        showTool();
        redraw();
    }

    function direction() {
        let left = keys.has("ArrowLeft") || keys.has("KeyA");
        let right = keys.has("ArrowRight") || keys.has("KeyD");
        for (const sign of buttons.values()) {
            if (sign < 0) left = true;
            else right = true;
        }
        return Number(right) - Number(left);
    }

    function aimVelocity() {
        if (!aim) return null;
        return pullVelocity(...drawing.pull(aim.dx, aim.dy));
    }

    function moving(move) {
        const p = run.player;
        return mode === "climb" && (cameraMoving || move || p.vx || !p.grounded || p.buffer > 0 ||
            run.tube.state === "flying" || run.tube.state === "returning");
    }

    function queueFrame() {
        if (started && !hostPaused && frameId === null) frameId = requestAnimationFrame(frame);
    }

    function redraw() {
        needsPaint = true;
        queueFrame();
    }

    function jump() {
        if (hostPaused || mode !== "climb") return;
        wakeSound();
        run.jump();
        redraw();
    }

    function frame(now) {
        frameId = null;
        if (hostPaused) return;
        const dt = previous ? Math.min(0.067, (now - previous) / 1000) : 0;
        previous = now;
        const move = direction();
        if (mode === "climb" && moving(move)) {
            accumulator += dt;
            while (accumulator >= STEP && !run.dead) {
                run.tick(move);
                accumulator -= STEP;
                animation += STEP;
                needsPaint = aimDirty = true;
            }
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
        if (run.dead && mode !== "over") setMode("over", true);
        if (run.tube.state !== lastToolState) showTool();
        if (needsPaint || cameraMoving && mode === "climb") {
            if (aimDirty) preview = aim ? run.guide(aimVelocity()) : null;
            cameraMoving = drawing.draw(run, preview, animation, mode === "climb" ? dt : 0, snap);
            needsPaint = aimDirty = snap = false;
        }
        if (moving(move)) queueFrame();
        if (frameId === null) previous = accumulator = 0;
    }

    function bindHold(id, sign) {
        const button = byId(id);
        button.addEventListener("pointerdown", event => {
            if (hostPaused || mode !== "climb" || event.button !== 0) return;
            event.preventDefault();
            wakeSound();
            button.setPointerCapture(event.pointerId);
            buttons.set(event.pointerId, sign);
            button.classList.add("active");
            redraw();
        });
        for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
            button.addEventListener(name, event => {
                buttons.delete(event.pointerId);
                if (![...buttons.values()].includes(sign)) button.classList.remove("active");
                redraw();
            });
        }
    }

    bindHold("left", -1);
    bindHold("right", 1);
    byId("jump").addEventListener("pointerdown", event => {
        if (mode === "climb" && event.button === 0) {
            event.preventDefault();
            jump();
        }
    });
    byId("jump").addEventListener("click", event => {
        if (event.detail === 0) jump();
    });
    toss.addEventListener("click", action);
    pause.addEventListener("click", () => setMode(mode === "climb" ? "pause" : "climb", true));
    byId("primary").addEventListener("click", () => mode === "over" ? restart() : setMode("climb"));
    byId("secondary").addEventListener("click", restart);
    if (host.load) byId("sound").hidden = true;
    else {
        byId("sound").addEventListener("click", () => {
            sound = !sound;
            if (sound) wakeSound();
            const unavailable = sound && !master;
            if (unavailable) sound = false;
            updateAudio();
            byId("sound").textContent = unavailable ? "Sound unavailable" : sound ? "Sound on" : "Sound off";
            byId("sound").setAttribute("aria-pressed", String(sound));
        });
    }

    canvas.addEventListener("pointerdown", event => {
        if (hostPaused || mode !== "climb" || event.button !== 0 || aim || run.tube.state !== "held") return;
        wakeSound();
        canvas.setPointerCapture(event.pointerId);
        aim = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
        aimDirty = true;
        showTool();
        redraw();
    });
    canvas.addEventListener("pointermove", event => {
        if (aim?.id !== event.pointerId) return;
        aim.dx = event.clientX - aim.x;
        aim.dy = event.clientY - aim.y;
        aimDirty = true;
        redraw();
    });
    canvas.addEventListener("pointerup", event => {
        if (aim?.id !== event.pointerId) return;
        aim.dx = event.clientX - aim.x;
        aim.dy = event.clientY - aim.y;
        run.toss(aimVelocity());
        aim = null;
        aimDirty = true;
        showTool();
        redraw();
    });
    for (const name of ["pointercancel", "lostpointercapture"]) {
        canvas.addEventListener(name, event => {
            if (aim?.id === event.pointerId) {
                aim = null;
                aimDirty = true;
                showTool();
                redraw();
            }
        });
    }

    const jumpKeys = new Set(["Space", "KeyW", "ArrowUp"]);
    const moveKeys = new Set(["ArrowLeft", "ArrowRight", "KeyA", "KeyD"]);
    addEventListener("keydown", event => {
        const { code, repeat } = event;
        if (hostPaused || event.metaKey || event.ctrlKey || event.altKey) return;
        if (event.target instanceof HTMLButtonElement && (code === "Space" || code === "Enter")) return;
        if (jumpKeys.has(code) || moveKeys.has(code)) event.preventDefault();
        if (moveKeys.has(code) && mode === "climb") {
            if (!repeat) wakeSound();
            keys.add(code);
            redraw();
        }
        if (repeat) return;
        if (code === "KeyR" || (mode === "over" && (jumpKeys.has(code) || code === "Enter"))) {
            restart();
        } else if (code === "Escape" || code === "KeyP") {
            if (aim) {
                aim = null;
                aimDirty = true;
                showTool();
                redraw();
            } else if (mode !== "over") setMode(mode === "climb" ? "pause" : "climb", true);
        } else if (mode === "climb") {
            if (jumpKeys.has(code)) jump();
            if (code === "KeyX") action();
            if (code === "KeyE") {
                wakeSound();
                run.retrieve();
                showTool();
                redraw();
            }
        }
    });
    addEventListener("keyup", event => {
        if (keys.delete(event.code)) redraw();
    });
    host.connect({
        audio(enabled) {
            sound = enabled;
            updateAudio();
        },
        pause() {
            hostPaused = true;
            byId("cabinet").inert = true;
            clearInput();
            previous = 0;
            if (frameId !== null) cancelAnimationFrame(frameId);
            frameId = null;
            updateAudio();
            if (audio?.state === "running") audio.suspend().catch(() => {});
        },
        resume() {
            hostPaused = false;
            updateAudio();
            if (audio) wakeSound();
            if (started) byId("cabinet").inert = false;
            redraw();
        },
        score() { showScore(); },
        blur() {
            clearInput();
            if (mode === "climb") setMode("pause");
        },
        readBest() {
            best = records.read();
            showScore();
        },
    });
    function updateHelp() {
        byId("help").textContent = touchInput.matches ?
            "Hold arrows to move. Drag the shaft to aim." : "A/D move \u00b7 Space jump \u00b7 X throw \u00b7 E recall";
    }
    touchInput.addEventListener("change", updateHelp);
    updateHelp();
    if (host.load) await Promise.all([drawing.ready, host.load()]);
    while (hostPaused) await host.whenActive();
    best = records.read();
    showScore();
    showTool();
    cameraMoving = drawing.draw(run, null, animation, 0, true);
    needsPaint = aimDirty = snap = false;
    started = true;
    if (host.load && !hostPaused) {
        byId("cabinet").inert = false;
        wakeSound();
    }
}

// Browser and Android entry; excluded from the YouTube build.
startGame({
    records: recordStore(() => window.localStorage),
    soundEnabled: () => false,
    connect(client) {
        addEventListener("blur", client.blur);
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) client.blur();
        });
        addEventListener("storage", event => {
            if (event.key === BEST_KEY) client.readBest();
        });
    },
});
