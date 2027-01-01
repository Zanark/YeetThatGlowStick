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
With Microsoft Edge and Python Playwright installed, run
`python -B tests\browser_smoke.py --web-url http://127.0.0.1:8000/` against the server.

### The climb

The first two jumps and the introductory lock are fixed. Beyond that, each run gets a
new seeded course with varied heights, widths, and sides. Rise and horizontal shifts are
bounded while landing widths narrow up to the difficulty cap. The physics solver uses a
120 Hz fixed step. It counts a ledge only on downward contact, not by height in midair.
Only the last five and next nine ledges are kept around the high point. Rails move horizontally
on the simulation clock, carrying supported players and the resting stick. A jump checks the
moving contact point when it crosses the ledge height. The first rail is ledge 4 on Normal
and Hard; Easy first introduces one at ledge 8. Hard rails are narrower, faster, and more
frequent. Locks and chargers stay fixed. Route bounds leave room for sideways travel at landing.
The pull preview uses the rail's predicted position on each tick and ends at first contact.
On Normal and Hard the resting glowstick stays where it landed until picked up nearby.
If it falls out of reach below the shaft or gets left behind when its platform retires, the run ends.
Easy still supports remote recall.

`engine.mjs` owns rules and storage, `view.mjs` paints the game with the transferable light,
and `game.mjs` handles inputs, pause, sound and pacing. Original game art in `docs/atlas.png`
contains eight scout walk frames, four action poses and four ledge textures. The shaft, UI
and sound cues are procedural; there are no campaign voice or music assets in the payload.
Touch and mouse use the same pointer controls: tap a destination to steer a jump, pull back
to aim a throw, and tap the stick or drag again to retrieve it. In play the HUD shows ledges,
best, coins after the first pickup, and a percentage if charge is limited. The title screen always starts on Normal. Only the
main menu can change difficulty; retry preserves the active difficulty. Settings persist
independently from difficulty and scores. The previous unlimited-charge record is kept under
Easy, separate from Normal and Hard. Earlier cloud records migrate with scores and settings intact.

Coins appear on selected ledges, including an introductory row at ledge 2. Later rows sit off-center
and move with their rail. A coin can only be picked up once in a run; it is immediately added to
the wallet, including on a later failed run. The Locker tracks the best single-run haul and uses
earned coins to unlock and equip cosmetics. Skins never affect light radius, charge or physics.
Cloud save v4 carries the wallet, unlocks and selections alongside existing records and settings.

| Difficulty | Route lamps | Glowstick | Chargers |
| --- | --- | --- | --- |
| Easy | Every 5 ledges | No drain | Not needed |
| Normal | Every 8 ledges | 5% per throw, 1% per 15 active seconds | Every 6 ledges |
| Hard | Every 11 ledges | 6% per throw, 2% per 15 active seconds | Every 12 ledges |

Idle, aim and pause don't consume charge even while a visible rail moves. Landing with the stick (or picking it up there)
refills a green charger. A powered throw is still required to open a lock. The white contact
edge uses the platform's lighting: it appears only on landable surfaces within light.

The renderer caches masonry courses, ledge art, light masks and the glowstick bloom. The
120 Hz simulation advances during movement and visible rail motion, but animation parks when
still or paused. New input, an image load or resize can wake it. The animated title uses the
same scout atlas and cached backdrops. Reduced motion skips decorative UI animation and
eased camera movements, not the gameplay rails. Sound is synthesized after interaction.

## Build for YouTube Playables

```powershell
python -B playables\export.py Endless-YouTube-Playables.zip
```

Use a fresh filename. The export has `index.html` at the root and loads the official
YouTube SDK before the game. It uses the same gameplay, YouTube cloud storage for the
personal best, and YouTube's mute and pause controls. The Playables settings page defers
volume to YouTube while reduced motion and hints use the existing cloud save. The Pages and Android versions
keep their own local record. Extract the ZIP to an empty directory, serve it over HTTP,
and load `index.html` in the [Playables Test Suite](https://developers.google.com/youtube/gaming/playables/test_suite).

Use the [Developer Portal](https://www.youtube.com/playables_portal) to upload the ZIP if
your channel has access. Select `index.html`, add the listing images separately, complete
the IARC questionnaire, and test the portal preview on desktop, mobile web, Android and
iOS before submitting. A local SDK test is not YouTube certification or portal approval.
The browser smoke also accepts `--playables-zip` with the exported file;
add `--official` to run against the real SDK Test Suite rather than the mock host.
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
