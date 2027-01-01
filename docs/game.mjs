import { BEST_KEY, Climb, STEP, hopDirection, pullVelocity, recordStore } from "./engine.mjs";
import { view } from "./view.mjs";

const jumpKeys = new Set(["Space", "KeyW", "ArrowUp"]);
const leftKeys = ["ArrowLeft", "KeyA"];
const rightKeys = ["ArrowRight", "KeyD"];
const moveKeys = new Set([...leftKeys, ...rightKeys]);
const notes = { jump: [191, 285], toss: [411, 218], unlock: [365, 665], score: [292, 418], hit: [158, 89], fall: [224, 58] };

export async function startGame(host) {
    const byId = id => document.getElementById(id);
    const canvas = byId("game");
    const cabinet = byId("cabinet");
    const score = byId("score");
    const bestReadout = byId("best-readout");
    const scoreReadout = byId("score-readout");
    const bestOutput = byId("best");
    const storage = byId("storage");
    const tip = byId("tip");
    const overlay = byId("overlay");
    const records = host.records;
    const inPlayables = Boolean(host.load);
    const keys = new Set();
    let mode = "climb";
    let gesture = null;
    let hopTarget = null;
    let preview = null;
    let aimDirty = false;
    let inputHinted = false;
    let lockHinted = false;
    let recallHinted = false;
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
    let personalRecord = false;
    let audio;
    let master;
    let sound = host.soundEnabled();
    let noticeTimer;
    const run = new Climb();
    const drawing = view(canvas, () => {
        aimDirty = true;
        redraw();
    });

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
        if (!sound || hostPaused || !master || audio.state !== "running" || !notes[event]) return;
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
        score.value = String(run.score);
        bestOutput.value = String(best);
        storage.hidden = records.persistent;
        if (!inPlayables) {
            scoreReadout.setAttribute("aria-label", `${run.score} ledges. ${mode === "pause" ? "Resume" : "Pause"} game`);
            bestReadout.setAttribute("aria-label", `Personal best: ${best}. Sound`);
        }
    }

    function updateHint() {
        tip.textContent = !inputHinted ? "Tap a ledge to jump. Pull back to throw." :
            run.target.locked && !lockHinted ? "Tap the amber lock or throw into it." :
            lockHinted && !recallHinted && run.tube.state !== "held" ? "Drag to recall your light." : "";
    }

    function clearInput() {
        keys.clear();
        gesture = null;
        hopTarget = null;
        aimDirty = true;
        accumulator = 0;
    }

    function setMode(next) {
        mode = next;
        clearInput();
        overlay.hidden = next === "climb";
        tip.hidden = !overlay.hidden;
        if (!overlay.hidden) {
            const fell = next === "over";
            byId("overlay-title").textContent = fell ? (personalRecord ? "New best" : "Run over") : "Paused";
            byId("summary").textContent = fell ? "Tap or press Space to retry" : "Tap or press Space to resume";
        }
        if (!inPlayables) scoreReadout.setAttribute("aria-disabled", String(next === "over"));
        showScore();
        redraw();
    }

    function restart() {
        run.restart();
        personalRecord = false;
        best = records.read();
        snap = true;
        setMode("climb");
        updateHint();
    }

    function recall() {
        if (run.retrieve()) recallHinted = true;
        updateHint();
        redraw();
    }

    function action() {
        if (mode !== "climb") return;
        wakeSound();
        gesture = null;
        aimDirty = true;
        if (run.tube.state !== "held") {
            recall();
            return;
        }
        run.quickToss();
        redraw();
    }

    function jump(target = null) {
        wakeSound();
        inputHinted = true;
        hopTarget = target;
        run.jump();
        updateHint();
        redraw();
    }

    function direction() {
        const manual = Number(keys.has("ArrowRight") || keys.has("KeyD")) - Number(keys.has("ArrowLeft") || keys.has("KeyA"));
        return manual || (hopTarget !== null && !run.player.grounded ? hopDirection(run.player, hopTarget) : 0);
    }

    function aimVelocity() {
        if (!gesture?.dragged || run.tube.state !== "held") return null;
        return pullVelocity(...drawing.pull(gesture.dx, gesture.dy));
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

    function frame(now) {
        frameId = null;
        if (hostPaused) return;
        const dt = previous ? Math.min(0.067, (now - previous) / 1000) : 0;
        previous = now;
        if (moving(direction())) {
            accumulator += dt;
            while (accumulator >= STEP && !run.dead) {
                run.tick(direction());
                if (run.player.grounded && run.player.buffer <= 0) hopTarget = null;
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
            if (event === "unlock") lockHinted = true;
            if (event === "unlock" || event === "score") updateHint();
        }
        run.events.length = 0;
        if (run.dead && mode !== "over") setMode("over");
        if (needsPaint || cameraMoving && mode === "climb") {
            if (aimDirty) {
                const aim = aimVelocity();
                preview = aim ? run.guide(aim) : null;
            }
            cameraMoving = drawing.draw(run, preview, animation, mode === "climb" ? dt : 0, snap);
            needsPaint = aimDirty = snap = false;
        }
        if (moving(direction())) queueFrame();
        if (frameId === null) previous = accumulator = 0;
    }

    function tap(x, y) {
        if (mode === "over") {
            restart();
            return;
        }
        if (mode === "pause") {
            setMode("climb");
            return;
        }
        const point = drawing.point(x, y);
        const target = run.target;
        if (target.locked && Math.abs(point.x - target.x) < 37 && Math.abs(point.y - target.y - 12) < 33) {
            action();
            return;
        }
        jump(point.x);
    }

    canvas.addEventListener("pointerdown", event => {
        if (hostPaused || event.button !== 0 || gesture) return;
        event.preventDefault();
        wakeSound();
        canvas.setPointerCapture(event.pointerId);
        gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0, dragged: false };
    });

    function sampleGesture(event) {
        if (gesture?.id !== event.pointerId) return false;
        gesture.dx = event.clientX - gesture.x;
        gesture.dy = event.clientY - gesture.y;
        gesture.dragged ||= Math.hypot(gesture.dx, gesture.dy) >= 9;
        return true;
    }

    canvas.addEventListener("pointermove", event => {
        if (!sampleGesture(event) || !gesture.dragged || mode !== "climb" || run.tube.state !== "held") return;
        aimDirty = true;
        redraw();
    });
    canvas.addEventListener("pointerup", event => {
        if (!sampleGesture(event)) return;
        const { dragged } = gesture;
        const aim = aimVelocity();
        gesture = null;
        aimDirty = true;
        if (dragged && mode === "climb") {
            if (run.tube.state === "held") run.toss(aim);
            else recall();
            redraw();
        } else if (!dragged) {
            tap(event.clientX, event.clientY);
        }
    });
    for (const name of ["pointercancel", "lostpointercapture"]) {
        canvas.addEventListener(name, event => {
            if (gesture?.id !== event.pointerId) return;
            gesture = null;
            aimDirty = true;
            redraw();
        });
    }

    function bindReadout(element, title, trigger) {
        element.classList.add("interactive");
        element.tabIndex = 0;
        element.setAttribute("role", "button");
        element.title = title;
        element.addEventListener("click", trigger);
        element.addEventListener("keydown", event => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (event.code !== "Enter" && event.code !== "Space") return;
            event.preventDefault();
            if (!event.repeat) trigger();
        });
    }
    if (!inPlayables) {
        bindReadout(scoreReadout, "Pause or resume", () => {
            if (mode !== "over") setMode(mode === "climb" ? "pause" : "climb");
        });
        const notice = byId("notice");
        bindReadout(bestReadout, "Toggle sound", () => {
            sound = !sound;
            if (sound) wakeSound();
            const unavailable = sound && !master;
            if (unavailable) sound = false;
            updateAudio();
            bestReadout.setAttribute("aria-pressed", String(sound));
            notice.textContent = unavailable ? "Sound unavailable" : sound ? "Sound on" : "Sound off";
            notice.hidden = false;
            clearTimeout(noticeTimer);
            noticeTimer = setTimeout(() => { notice.hidden = true; }, 1000);
        });
        bestReadout.setAttribute("aria-pressed", "false");
    }

    addEventListener("keydown", event => {
        const { code, repeat } = event;
        if (hostPaused || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
        if (jumpKeys.has(code) || moveKeys.has(code)) event.preventDefault();
        if (moveKeys.has(code) && mode === "climb") {
            if (!repeat) wakeSound();
            hopTarget = null;
            keys.add(code);
            redraw();
        }
        if (repeat) return;
        if (code === "KeyR" || (mode === "over" && (jumpKeys.has(code) || code === "Enter"))) {
            restart();
        } else if (code === "Escape" || !inPlayables && code === "KeyP") {
            if (gesture) {
                gesture = null;
                aimDirty = true;
                redraw();
            } else if (!inPlayables && mode !== "over") setMode(mode === "climb" ? "pause" : "climb");
        } else if (mode === "pause" && (jumpKeys.has(code) || code === "Enter")) {
            setMode("climb");
        } else if (mode === "climb") {
            if (jumpKeys.has(code)) jump();
            if (code === "KeyX") action();
            if (code === "KeyE") {
                wakeSound();
                recall();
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
            if (enabled && audio) wakeSound();
        },
        pause() {
            hostPaused = true;
            cabinet.inert = true;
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
            if (started) cabinet.inert = false;
            redraw();
        },
        score() { showScore(); },
        blur() {
            if (mode === "climb") setMode("pause");
        },
        readBest() {
            best = records.read();
            showScore();
        },
    });
    if (inPlayables) await Promise.all([drawing.ready, host.load()]);
    while (hostPaused) await host.whenActive();
    best = records.read();
    showScore();
    updateHint();
    cameraMoving = drawing.draw(run, null, animation, 0, true);
    needsPaint = aimDirty = snap = false;
    started = true;
    if (inPlayables && !hostPaused) {
        cabinet.inert = false;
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
