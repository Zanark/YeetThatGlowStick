# Endless development

The public game is a dependency-free Canvas arcade version. It doesn't include the Unity campaign
or use its save. `docs/` is the GitHub Pages root, with no backend, fonts or CDN assets.
The Android wrapper serves the very same files inside an offline WebView.

## Run the web edition

```powershell
python -m http.server 8000 --bind 127.0.0.1 --directory docs
```

Open `http://127.0.0.1:8000/`. Use a browser with ES modules, Pointer Events, Canvas and local
storage. If storage is blocked, the current page still tracks a temporary best. The record is
written as soon as each new personal best lands, not just at the game-over screen.

Run `node --test tests/engine.test.mjs` with Node 20 or newer. Tests follow the seeded route for
250 ledges, verify that a locked ledge needs a glowstick, compare the aim preview with the
physical catch, and cover scoring, restart and storage failure.

### The climb

The same course is generated from the ledge number each run. Rise and horizontal shifts are
bounded while landing widths narrow up to the difficulty cap. The physics solver uses a
120 Hz fixed step. It counts a ledge only on downward contact, not by height in midair.
Only the last five and next nine ledges are kept around the high point. The stick can be
recalled, even after a missed throw. Amber sockets interrupt the flight; the pull preview uses
the same step and ends at the first contact.

`engine.mjs` owns rules and storage, `view.mjs` paints the game with the transferable light,
and `game.mjs` handles inputs, pause, sound and pacing. Original game art in `docs/atlas.png`
contains eight scout walk frames, four action poses and four ledge textures. The shaft, UI
and sound cues are procedural; there are no campaign voice or music assets in the payload.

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
