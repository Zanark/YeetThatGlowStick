import { Climb, DEFAULT_SETTINGS, STEP, hopDirection, isDifficulty, normalizeSettings, pullVelocity } from "./engine.mjs";
import { titleView, view } from "./view.mjs";

const jumpKeys = new Set(["Space", "KeyW", "ArrowUp"]);
const moveKeys = new Set(["ArrowLeft", "ArrowRight", "KeyA", "KeyD"]);
const descriptions = {
    easy: "More light, unlimited charge, slow ledges.",
    normal: "Moving ledges. Regular chargers.",
    hard: "Fast, narrow ledges. Fewer chargers.",
};
const notes = {
    move: [[276, 360, .055, .042, "sine"]],
    confirm: [[330, 480, .092, .07, "triangle"], [571, 730, .10, .038, "sine", .052]],
    start: [[180, 365, .15, .064, "triangle"], [427, 760, .16, .05, "sine", .10]],
    back: [[405, 243, .093, .04, "triangle"]],
    jump: [[191, 285, .12, .09, "sine"]],
    toss: [[411, 218, .12, .09, "sine"]],
    unlock: [[365, 665, .13, .09, "sine"], [646, 810, .15, .048, "triangle", .07]],
    score: [[292, 418, .11, .065, "sine"]],
    hit: [[158, 89, .10, .065, "triangle"]],
    fall: [[224, 58, .18, .09, "triangle"]],
    recharge: [[440, 770, .14, .08, "sine"]],
    rail: [[142, 80, .07, .052, "triangle"]],
};

function soundboard(enabled) {
    let audio;
    let master;
    let allowed = enabled;
    let paused = false;
    let volume = DEFAULT_SETTINGS.volume;
    const gain = () => {
        if (master) master.gain.setValueAtTime(allowed && !paused ? volume / 100 : 0, audio.currentTime);
    };
    function wake() {
        if (paused || !allowed || volume === 0) return;
        try {
            if (!audio) {
                const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
                if (!Audio) return;
                audio = new Audio();
                master = audio.createGain();
                master.connect(audio.destination);
                gain();
            }
            if (audio.state !== "running") audio.resume().catch(() => {});
        } catch {
            // Keep the game usable when Web Audio is unavailable.
        }
    }
    return {
        volume(value) { volume = value; gain(); },
        allowed(value) { allowed = value; gain(); if (audio && allowed) wake(); },
        pause() { paused = true; gain(); if (audio?.state === "running") audio.suspend().catch(() => {}); },
        resume() { paused = false; gain(); if (audio) wake(); },
        wake,
        cue(event) {
            if (!allowed || paused || volume === 0 || !master || audio.state !== "running") return;
            for (const [from, to, duration, level, shape, delay = 0] of notes[event] ?? []) {
                const at = audio.currentTime + delay;
                const node = audio.createOscillator();
                const envelope = audio.createGain();
                node.type = shape;
                node.frequency.setValueAtTime(from, at);
                node.frequency.exponentialRampToValueAtTime(to, at + duration * .78);
                envelope.gain.setValueAtTime(.0001, at);
                envelope.gain.exponentialRampToValueAtTime(level, at + .012);
                envelope.gain.exponentialRampToValueAtTime(.0001, at + duration);
                node.connect(envelope);
                envelope.connect(master);
                node.addEventListener("ended", () => { node.disconnect(); envelope.disconnect(); }, { once: true });
                node.start(at);
                node.stop(at + duration);
            }
        },
    };
}

export async function startGame(host) {
    const byId = id => document.getElementById(id);
    const canvas = byId("game");
    const cabinet = byId("cabinet");
    const front = byId("front");
    const overlay = byId("overlay");
    const scoreReadout = byId("score-readout");
    const tip = byId("tip");
    const volume = byId("volume");
    const motion = byId("reduce-motion");
    const hints = byId("show-hints");
    const records = host.records;
    const inPlayables = Boolean(host.load);
    const preferLess = matchMedia("(prefers-reduced-motion: reduce)");
    const sounds = soundboard(host.soundEnabled());
    const run = new Climb();
    const keys = new Set();
    const openingFocus = () => byId("start-run").focus({ preventScroll: true });
    let screen = "menu";
    let selected = "normal";
    let settings = { ...DEFAULT_SETTINGS };
    let gesture = null;
    let hopTarget = null;
    let preview = null;
    let aimDirty = false;
    let inputHinted = false;
    let lockHinted = false;
    let recallHinted = false;
    let railHinted = false;
    let previous = null;
    let accumulator = 0;
    let frameId = null;
    let needsPaint = true;
    let cameraMoving = false;
    let snap = true;
    let titleClock = 0;
    let titleFrame = -1;
    let displayedCharge = -1;
    let hostPaused = false;
    let started = false;
    let best = 0;
    let personalRecord = false;
    const drawing = view(canvas, () => { aimDirty = true; redraw(); });
    const art = titleView(byId("title-art"), byId("wordmark"), redraw);

    const isFront = state => state === "menu" || state === "settings" || state === "help";
    const reduced = () => settings.reduceMotion || preferLess.matches;

    function showMenuStats() {
        byId("menu-best").value = String(records.read(selected));
        byId("mode-detail").textContent = descriptions[selected];
        byId("menu-warning").hidden = records.persistent;
    }

    function showHud() {
        byId("score").value = String(run.score);
        byId("best").value = String(best);
        byId("charge").value = `${run.charge}%`;
        displayedCharge = run.charge;
        byId("charge").toggleAttribute("data-low", run.charge <= 20);
        byId("charge-readout").hidden = run.hasInfiniteCharge;
        scoreReadout.setAttribute("aria-label", `${run.score} ledges. Open run menu`);
        byId("storage").hidden = isFront(screen) || records.persistent;
    }

    function updateHint() {
        const next = run.target;
        tip.textContent = !settings.hints ? "" :
            !run.canPowerSocket && next.locked ? "Low power. Find a green charger or retry." :
            !inputHinted ? "Tap a ledge to jump. Pull back to throw." :
            next.locked && !lockHinted ? "Tap the amber lock or throw into it." :
            lockHinted && !recallHinted && run.tube.state !== "held" ? "Drag to recall your light." :
            next.motion && !railHinted ? "Rail ahead. Lead the moving ledge, or wait for it." : "";
    }

    function syncSettings() {
        volume.value = String(settings.volume);
        byId("volume-value").value = `${settings.volume}%`;
        motion.checked = settings.reduceMotion;
        hints.checked = settings.hints;
        byId("volume-row").hidden = inPlayables;
        byId("host-audio").hidden = !inPlayables;
        cabinet.toggleAttribute("data-reduced", reduced());
        sounds.volume(inPlayables ? 70 : settings.volume);
        updateHint();
        titleFrame = -1;
        redraw();
    }

    function clearInput() {
        keys.clear();
        if (gesture && canvas.hasPointerCapture(gesture.id)) canvas.releasePointerCapture(gesture.id);
        gesture = null;
        hopTarget = null;
        aimDirty = true;
        accumulator = 0;
        previous = null;
    }

    function setScreen(next, focus = true) {
        screen = next;
        clearInput();
        front.hidden = !isFront(next);
        byId("main-menu").hidden = next !== "menu";
        byId("settings").hidden = next !== "settings";
        byId("how-to").hidden = next !== "help";
        byId("hud").hidden = isFront(next);
        tip.hidden = next !== "climb";
        overlay.hidden = next !== "over" && next !== "pause";
        byId("abandon").hidden = next !== "abandon";
        canvas.inert = next !== "climb";
        scoreReadout.inert = next !== "climb";
        if (next === "menu") showMenuStats();
        if (!overlay.hidden) {
            const fell = next === "over";
            byId("overlay-title").textContent = fell ? (personalRecord ? "New personal best" : "Run over") : "Climb paused";
            byId("summary").textContent = `${run.score} ledges / ${run.difficulty}`;
            byId("continue-run").textContent = fell ? "Retry climb" : "Resume climb";
        }
        showHud();
        redraw();
        if (!focus || hostPaused) return;
        if (next === "menu") openingFocus();
        else if (next === "settings") (inPlayables ? motion : volume).focus({ preventScroll: true });
        else if (next === "help") byId("help-back").focus({ preventScroll: true });
        else if (next === "climb") canvas.focus({ preventScroll: true });
        else if (next === "abandon") byId("keep-climbing").focus({ preventScroll: true });
        else byId("continue-run").focus({ preventScroll: true });
    }

    function restart(difficulty) {
        run.restart(difficulty);
        best = records.read(run.difficulty);
        personalRecord = false;
        snap = true;
        updateHint();
        setScreen("climb");
    }

    function recall() {
        if (run.retrieve()) { recallHinted = true; sounds.cue("move"); }
        updateHint();
        redraw();
    }

    function action() {
        sounds.wake();
        gesture = null;
        aimDirty = true;
        if (run.tube.state !== "held") recall();
        else { run.quickToss(); redraw(); }
    }

    function jump(target = null) {
        sounds.wake();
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

    function activeMotion(move) {
        const p = run.player;
        return move || p.vx || !p.grounded || p.buffer > 0 ||
            run.tube.state === "flying" || run.tube.state === "returning";
    }

    function railMotion() {
        return run.platforms.some(ledge => ledge.motion && drawing.canSee(ledge));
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
        const dt = previous === null ? 0 : Math.min(.067, (now - previous) / 1000);
        previous = now;
        if (isFront(screen)) {
            const animate = screen === "menu" && !reduced();
            if (animate) titleClock += dt;
            const titleTick = animate ? Math.floor(titleClock * 20) : 0;
            if (titleTick !== titleFrame || needsPaint) {
                art.draw(titleTick / 20);
                titleFrame = titleTick;
                needsPaint = false;
            }
            if (animate) queueFrame();
        } else {
            const moving = screen === "climb";
            if (moving && (activeMotion(direction()) || railMotion() || cameraMoving)) {
                accumulator += dt;
                while (accumulator >= STEP && !run.dead) {
                    const move = direction();
                    run.tick(move, gesture?.dragged, Boolean(activeMotion(move)));
                    if (run.player.grounded && run.player.buffer <= 0) hopTarget = null;
                    accumulator -= STEP;
                    needsPaint = aimDirty = true;
                }
            }
            if (displayedCharge !== run.charge) { showHud(); updateHint(); }
            for (const event of run.events) {
                sounds.cue(event);
                if (event === "score") {
                    const earlierBest = records.read(run.difficulty);
                    best = records.save(run.score, run.difficulty);
                    personalRecord ||= best > earlierBest;
                    railHinted ||= Boolean(run.highest.motion);
                    showHud();
                }
                if (event === "unlock") lockHinted = true;
                if (event === "unlock" || event === "score") updateHint();
            }
            run.events.length = 0;
            if (run.dead && screen === "climb") setScreen("over");
            if (needsPaint || cameraMoving && moving) {
                if (aimDirty) {
                    const aim = aimVelocity();
                    preview = aim ? run.guide(aim) : null;
                }
                cameraMoving = drawing.draw(run, preview, run.ticks * STEP, moving ? dt : 0, snap || reduced());
                needsPaint = aimDirty = snap = false;
            }
            if (screen === "climb" && (activeMotion(direction()) || railMotion() || cameraMoving)) queueFrame();
        }
        if (frameId === null) { previous = null; accumulator = 0; }
    }

    function tap(x, y) {
        const point = drawing.point(x, y);
        const target = run.target;
        if (target.locked && Math.abs(point.x - target.x) < 37 && Math.abs(point.y - target.y - 12) < 33) action();
        else jump(point.x);
    }

    canvas.addEventListener("pointerdown", event => {
        if (hostPaused || screen !== "climb" || event.button !== 0 || gesture) return;
        event.preventDefault();
        sounds.wake();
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
        if (!sampleGesture(event) || !gesture.dragged || run.tube.state !== "held") return;
        aimDirty = true;
        redraw();
    });
    canvas.addEventListener("pointerup", event => {
        if (!sampleGesture(event)) return;
        const { dragged } = gesture;
        const aim = aimVelocity();
        gesture = null;
        aimDirty = true;
        if (!dragged) tap(event.clientX, event.clientY);
        else if (run.tube.state !== "held") recall();
        else { run.toss(aim); redraw(); }
    });
    for (const name of ["pointercancel", "lostpointercapture"]) {
        canvas.addEventListener(name, event => {
            if (gesture?.id !== event.pointerId) return;
            gesture = null;
            aimDirty = true;
            redraw();
        });
    }

    function click(id, from, cue, act) {
        byId(id).addEventListener("click", () => {
            if (hostPaused || !from.includes(screen)) return;
            sounds.wake();
            sounds.cue(cue);
            act();
        });
    }
    click("start-run", ["menu"], "start", () => restart(selected));
    click("open-settings", ["menu"], "confirm", () => setScreen("settings"));
    click("open-help", ["menu"], "confirm", () => setScreen("help"));
    click("settings-back", ["settings"], "back", () => setScreen("menu"));
    click("help-back", ["help"], "back", () => setScreen("menu"));
    click("continue-run", ["pause", "over"], "start", () => {
        if (screen === "over") restart(run.difficulty);
        else setScreen("climb");
    });
    click("back-to-menu", ["pause", "over"], "back", () => {
        setScreen(screen === "over" ? "menu" : "abandon");
    });
    click("keep-climbing", ["abandon"], "back", () => setScreen("pause"));
    click("end-run", ["abandon"], "confirm", () => setScreen("menu"));

    const choices = [...front.querySelectorAll('input[name="difficulty"]')];
    for (const radio of choices) {
        radio.addEventListener("change", () => {
            if (hostPaused || screen !== "menu" || !radio.checked || !isDifficulty(radio.value)) return;
            selected = radio.value;
            sounds.wake();
            sounds.cue("move");
            showMenuStats();
        });
    }
    function saveSettings() {
        if (hostPaused || screen !== "settings") return;
        settings = normalizeSettings({ volume: Number(volume.value), reduceMotion: motion.checked, hints: hints.checked });
        records.saveSettings(settings);
        syncSettings();
        sounds.wake();
        sounds.cue("move");
    }
    for (const control of [volume, motion, hints]) control.addEventListener("change", saveSettings);
    volume.addEventListener("input", () => {
        if (screen !== "settings" || hostPaused || inPlayables) return;
        byId("volume-value").value = `${volume.value}%`;
        sounds.volume(Number(volume.value));
    });
    preferLess.addEventListener("change", () => {
        if (!hostPaused) syncSettings();
    });

    scoreReadout.classList.add("interactive");
    scoreReadout.tabIndex = 0;
    scoreReadout.setAttribute("role", "button");
    click("score-readout", ["climb"], "back", () => setScreen("pause"));
    scoreReadout.addEventListener("keydown", event => {
        if (event.code === "Enter" || event.code === "Space") {
            event.preventDefault();
            if (!event.repeat) scoreReadout.click();
        }
    });

    addEventListener("keydown", event => {
        const { code, repeat } = event;
        if (hostPaused || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
        if (code === "Escape" || code === "KeyP") {
            if (repeat) return;
            if (screen === "settings" || screen === "help") setScreen("menu");
            else if (screen === "abandon") setScreen("pause");
            else if (screen === "pause") setScreen("climb");
            else if (screen === "climb") {
                if (code === "Escape" && gesture) { clearInput(); redraw(); }
                else if (code === "KeyP" || !inPlayables) setScreen("pause");
            }
            return;
        }
        if (screen !== "climb" || event.target.closest?.("button, input, [role=button]")) return;
        if (jumpKeys.has(code) || moveKeys.has(code)) event.preventDefault();
        if (moveKeys.has(code)) {
            if (!repeat) sounds.wake();
            hopTarget = null;
            keys.add(code);
            redraw();
        }
        if (repeat) return;
        if (jumpKeys.has(code)) jump();
        if (code === "KeyX") action();
        if (code === "KeyE") { sounds.wake(); recall(); }
    });
    addEventListener("keyup", event => {
        if (keys.delete(event.code)) redraw();
    });
    host.connect({
        audio: sounds.allowed,
        pause() {
            hostPaused = true;
            cabinet.inert = true;
            clearInput();
            if (frameId !== null) cancelAnimationFrame(frameId);
            frameId = null;
            sounds.pause();
        },
        resume() {
            hostPaused = false;
            syncSettings();
            sounds.resume();
            if (started) cabinet.inert = false;
            redraw();
        },
        score() { showHud(); if (screen === "menu") showMenuStats(); },
        blur() { if (screen === "climb") setScreen("pause", false); },
        readBest() {
            best = records.read(run.difficulty);
            if (screen === "menu") showMenuStats();
            showHud();
        },
    });

    if (inPlayables) await Promise.all([drawing.ready, art.ready, host.load()]);
    while (hostPaused) await host.whenActive();
    for (const radio of choices) radio.checked = radio.value === "normal";
    settings = normalizeSettings(records.readSettings());
    syncSettings();
    setScreen("menu", false);
    art.draw(0);
    started = true;
    if (inPlayables) {
        cabinet.inert = false;
        sounds.wake();
    }
    redraw();
}

// Browser and Android entry; excluded from the YouTube build.
import { BEST_KEY, recordStore } from "./engine.mjs";

startGame({
    records: recordStore(() => window.localStorage),
    soundEnabled: () => true,
    connect(client) {
        addEventListener("blur", client.blur);
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) client.blur();
        });
        addEventListener("storage", event => {
            if (event.key === null || event.key === BEST_KEY || event.key.startsWith(`${BEST_KEY}.`)) client.readBest();
        });
    },
});
