# Endless development

The public game is a dependency-free Canvas arcade version. It doesn't include the Unity campaign
or use its save. `docs/` is the GitHub Pages root, with no backend, fonts or CDN assets.
The Android wrapper serves the same web files inside an offline WebView when rebuilt.

## Run the web edition

```powershell
python -m http.server 8000 --bind 127.0.0.1 --directory docs
```

Open `http://127.0.0.1:8000/`. Use a browser with ES modules, Pointer Events, Canvas and local
storage. If storage is blocked, the current page still tracks a temporary best. The record is
written as soon as each new personal best lands, not just at the game-over screen.

Run `node --test` with Node 20 or newer. Tests follow the seeded route for
250 ledges, verify that a locked ledge needs a glowstick, compare the aim preview with the
physical catch, and cover scoring, restart and local/cloud save failures.

### The climb

The first two jumps and the introductory lock are fixed. Beyond that, each run gets a
new seeded course with varied heights, widths, and sides. Rise and horizontal shifts are
bounded while landing widths narrow up to the difficulty cap. The physics solver uses a
120 Hz fixed step. It counts a ledge only on downward contact, not by height in midair.
Only the last five and next nine ledges are kept around the high point. The stick can be
recalled, even after a missed throw. Amber sockets interrupt the flight; the pull preview uses
the same step and ends at the first contact.

`engine.mjs` owns rules and storage, `view.mjs` paints the game with the transferable light,
and `game.mjs` handles inputs, pause, sound and pacing. Original game art in `docs/atlas.png`
contains eight scout walk frames, four action poses and four ledge textures. The shaft, UI
and sound cues are procedural; there are no campaign voice or music assets in the payload.
Touch and mouse use the same pointer controls: tap a destination to steer a jump, pull back
to aim a throw, and drag again to recall. In play the HUD has only ledges, best and (where
charge is limited) a small percentage. Difficulty controls appear only outside active play.
The previous unlimited-charge record is kept under Easy, separate from Normal and Hard.

| Difficulty | Route lamps | Glowstick | Chargers |
| --- | --- | --- | --- |
| Easy | Every 5 ledges | No drain | Not needed |
| Normal | Every 8 ledges | 5% per throw, 1% per 15 active seconds | Every 6 ledges |
| Hard | Every 11 ledges | 6% per throw, 2% per 15 active seconds | Every 12 ledges |

Idle, aim and pause don't consume charge; landing with the stick (or recalling it there)
refills a green charger. A powered throw is still required to open a lock. The white contact
edge uses the platform's lighting: it appears only on landable surfaces within light.

The renderer caches masonry courses, ledge art, light masks and the glowstick bloom. The
120 Hz simulation still advances during motion, but the animation loop parks when the scene
is still or paused. New input, an image load or a resize can wake it.

## Build for YouTube Playables

```powershell
python -B playables\export.py Endless-YouTube-Playables.zip
```

Use a fresh filename. The export has `index.html` at the root and loads the official
YouTube SDK before the game. It uses the same gameplay, YouTube cloud storage for the
personal best, and YouTube's mute and pause controls. The Pages and Android versions
keep their own local record. Extract the ZIP to an empty directory, serve it over HTTP,
and load `index.html` in the [Playables Test Suite](https://developers.google.com/youtube/gaming/playables/test_suite).

Use the [Developer Portal](https://www.youtube.com/playables_portal) to upload the ZIP if
your channel has access. Select `index.html`, add the listing images separately, complete
the IARC questionnaire, and test the portal preview on desktop, mobile web, Android and
iOS before submitting. A local SDK test is not YouTube certification or portal approval.
To regenerate the optional text-free listing art, run `python -B playables\make_thumbnail.py`
with an existing output directory and Pillow installed. The artwork stays outside the game ZIP.

## Build Android

The APK is sideloadable on Android 8.0 and newer with a current Android System WebView.
It's portrait-only and requires no network permission. Open the downloaded APK on the device
and allow installation from the source you used to open it, if prompted.

The Windows build script uses JDK 17, Android Platform 35 and SDK Build-Tools 35.0.0.
It doesn't download tools or generate a signing key. Use a private PKCS12 signing key and supply
its password to the build process as `ENDLESS_STORE_PASSWORD`. Don't commit the keystore or
password. The script copies only the seven runtime assets, compiles, aligns and verifies the APK.
Use the same signing identity for updates.

```powershell
.\android\build.ps1 -Jdk $jdk -BuildTools $buildTools `
  -PlatformJar $androidJar -KeyStore $keyStore -Alias endless `
  -Output .\YeetThatGlowStick-Endless-Android.apk
```

To check a build on an authorized emulator or device, install with `adb install <apk>`. Confirm
the first two jumps, amber socket unlock, fall and retry, then close and reopen the app and
check the best score. No user data is transferred between the browser and the installed app.
