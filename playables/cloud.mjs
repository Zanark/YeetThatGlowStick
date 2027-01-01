import { DEFAULT_SETTINGS, difficultyOf, normalizeLocker, normalizeSettings } from "../docs/engine.mjs";

function isScore(n) {
    return Number.isSafeInteger(n) && n >= 0;
}

export function savedBest(raw) {
    return decode(raw).scores.easy;
}

function decode(raw) {
    const scores = { easy: 0, normal: 0, hard: 0 };
    let settings = { ...DEFAULT_SETTINGS };
    let locker = normalizeLocker();
    try {
        const value = JSON.parse(raw);
        if (value?.version === 2 || value?.version === 3 || value?.version === 4) {
            for (const mode of Object.keys(scores)) {
                if (isScore(value.scores?.[mode])) scores[mode] = value.scores[mode];
            }
            if (value.version >= 3) settings = normalizeSettings(value.settings);
            if (value.version === 4) locker = normalizeLocker(value.locker);
        } else {
            const best = typeof value === "number" ? value : value?.best;
            if (isScore(best)) scores.easy = best;
        }
    } catch { /* A malformed save supplies no record. */ }
    return { scores, settings, locker };
}

export function cloudRecord(game, changed = () => {}) {
    let best = { easy: 0, normal: 0, hard: 0 };
    let settings = { ...DEFAULT_SETTINGS };
    let settingsChanged = false;
    let locker = normalizeLocker();
    let lockerChanged = false;
    let revision = 0;
    let synced = 0;
    let loading;
    let loaded = false;
    let paused = false;
    let pending = null;
    let failed = false;

    function flush(onPause = false) {
        if (!loaded || pending || paused && !onPause || revision <= synced) return pending;
        const saving = revision;
        const data = JSON.stringify({ version: 4, scores: best, settings, locker });
        pending = (async () => {
            try {
                await game.saveData(data);
                synced = saving;
                failed = false;
            } catch {
                failed = true;
            }
        })().finally(() => {
            pending = null;
            if (paused) return;
            changed();
            if (!failed && revision > synced) flush();
        });
        return pending;
    }

    function load() {
        loading ??= (async () => {
            try {
                const stored = decode(await game.loadData());
                for (const mode of Object.keys(best)) {
                    best[mode] = Math.max(best[mode], stored.scores[mode]);
                }
                if (!settingsChanged) settings = stored.settings;
                if (!lockerChanged) locker = stored.locker;
                if (Object.keys(settings).every(key => settings[key] === stored.settings[key]) &&
                    Object.keys(best).every(mode => best[mode] === stored.scores[mode]) &&
                    JSON.stringify(locker) === JSON.stringify(stored.locker)) {
                    synced = revision;
                }
                loaded = true;
                flush();
            } catch {
                failed = true;
            }
        })();
        return loading;
    }

    return {
        load,
        read: (mode = "easy") => best[difficultyOf(mode)],
        save(score, mode = "easy") {
            mode = difficultyOf(mode);
            if (isScore(score) && score > best[mode]) {
                best[mode] = score;
                revision++;
                flush();
            }
            return best[mode];
        },
        readSettings: () => ({ ...settings }),
        saveSettings(next) {
            next = normalizeSettings(next);
            if (Object.keys(next).some(key => next[key] !== settings[key])) {
                settings = next;
                settingsChanged = true;
                revision++;
                flush();
            }
        },
        readLocker: () => normalizeLocker(locker),
        saveLocker(next) {
            next = normalizeLocker(next);
            if (JSON.stringify(locker) === JSON.stringify(next)) return;
            locker = next;
            lockerChanged = true;
            revision++;
            flush();
        },
        pause() {
            paused = true;
            flush(true);
        },
        resume() {
            paused = false;
            changed();
            flush();
        },
        get persistent() { return loaded && !failed; },
    };
}
