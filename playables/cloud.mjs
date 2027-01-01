function isScore(n) {
    return Number.isSafeInteger(n) && n >= 0;
}

export function savedBest(raw) {
    try {
        const value = JSON.parse(raw);
        const best = typeof value === "number" ? value : value?.best;
        return isScore(best) ? best : 0;
    } catch {
        return 0;
    }
}

export function cloudRecord(game, changed = () => {}) {
    let best = 0;
    let synced = 0;
    let loading;
    let loaded = false;
    let paused = false;
    let pending = null;
    let failed = false;

    function flush(onPause = false) {
        if (!loaded || pending || paused && !onPause || best <= synced) return pending;
        const saving = best;
        pending = (async () => {
            try {
                await game.saveData(JSON.stringify({ version: 1, best: saving }));
                synced = saving;
                failed = false;
            } catch {
                failed = true;
            }
        })().finally(() => {
            pending = null;
            if (paused) return;
            changed();
            if (!failed && best > synced) flush();
        });
        return pending;
    }

    function load() {
        loading ??= (async () => {
            try {
                const stored = savedBest(await game.loadData());
                synced = stored;
                best = Math.max(best, stored);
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
        read: () => best,
        save(score) {
            if (isScore(score) && score > best) {
                best = score;
                flush();
            }
            return best;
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
