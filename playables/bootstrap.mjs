import { startGame } from "./game.mjs";
import { cloudRecord } from "./cloud.mjs";

const sdk = globalThis.ytgame;
const screen = document.getElementById("playables-loading");

async function boot() {
    if (!sdk?.game || !sdk.system) {
        screen.textContent = "Unable to load YouTube Playables. Open the game again.";
        return;
    }
    sdk.game.firstFrameReady();

    let client;
    let paused = false;
    let unpause;
    let sound = sdk.system.isAudioEnabled();
    const records = cloudRecord(sdk.game, () => client?.score());
    sdk.system.onPause(() => {
        paused = true;
        client?.pause();
        records.pause();
    });
    sdk.system.onResume(() => {
        paused = false;
        records.resume();
        client?.resume();
        unpause?.();
        unpause = undefined;
    });
    sdk.system.onAudioEnabledChange(enabled => {
        sound = enabled;
        client?.audio(enabled);
    });

    await startGame({
        records,
        load: records.load,
        soundEnabled: () => sound,
        whenActive: () => paused ? new Promise(resolve => { unpause = resolve; }) : Promise.resolve(),
        connect(callbacks) {
            client = callbacks;
            if (paused) client.pause();
        },
    });
    screen.hidden = true;
    sdk.game.gameReady();
}

boot().catch(() => {
    screen.textContent = "Unable to start Endless. Open the game again.";
    sdk?.health?.logError();
});
