# LevelUp

**Earn your game.** LevelUp is a Windows app that puts a ready check in front of gaming: a short exercise set your webcam counts, then your game's Launch button unlocks.

### [Do three push-ups in your browser](https://cvree.github.io/LevelUp/) · [Download for Windows](https://github.com/cvree/LevelUp/releases/latest/download/LevelUp-Setup-x64.exe) · [How it's built](docs/ENGINEERING.md)

<p align="center"><img src="docs/media/level-up.gif" width="720" alt="Finishing a set: the counter hits 10 of 10, LEVEL UP slams onto the screen with LV 10 and new gear, then the Ready screen."></p>

1. **Move.** Push-ups, knee push-ups, squats or sit-ups. You see yourself with your bones drawn on in neon. Every rep that doesn't count tells you why.
2. **Play.** Press Enter and your game opens.

## Try to cheat it

The website runs the app's own counter next to the one you'd write first: bend past one angle, straighten past another, count one. Here it is on standing arm curls.

<p align="center"><img src="docs/media/rep-lab.gif" width="820" alt="The Rep Lab. A skeleton does standing arm curls: LevelUp counts 0 and asks for a push-up position while the simple counter counts 5. Then half reps: LevelUp counts 0 and says to go lower."></p>

| Movement | Fair count | LevelUp | Simple counter |
|---|---|---|---|
| Clean push-ups | 10 | 10 | 10 |
| Half reps | 0 | 0, with a reason each time | 0 |
| Sagging hips | 0 | 0 | 10 |
| Arm curls, standing up (5) | 0 | 0 | 5 |
| Joints jumping around in 8% of frames | 10 | 10 | 13 |
| Push-ups on the knees, set to full ones | 0 | 0 | 10 |

These are simulated movements, and a [test](web/test/lab.test.ts) keeps the table true. On 130 clips of real people (about 2,400 labelled reps), LevelUp finds 88% of side-on squats and 65% of side-on push-ups, with no double counts found. Most of the misses we looked at are reps it refuses on purpose, like shallow ones.

## What's in it

<p align="center"><img src="docs/media/bones.gif" width="720" alt="The Move screen filling the window: a bold neon skeleton tracks a push-up, the measured arm glows orange with its elbow angle, and the count ring fills."></p>

- **A fighter made of your reps.** It starts as a bare stick figure and grows part by part. Miss days and it shrinks. Come back and it rebuilds twice as fast.
- **Gym rank.** Every ready check is a ranked match, on the same tiers as Overwatch, Bronze 5 to Champion 1.
- **Sets between games.** An alarm after your matches, never during one. In Overwatch 2 and Marvel Rivals it reads VICTORY or DEFEAT from the screen, and a loss means a bigger set.
- **FPS lock (opt-in).** Overwatch 2 stays capped until you finish a set, then your own limit comes back.
- **Your phone as the camera, no app.** Scan a code and it streams over your home Wi-Fi. [Step by step](docs/PHONE-CAMERA.md).
- **Made for streams.** An OBS and Streamlabs widget, Discord status, and push-up challenges from Twitch chat.

<p align="center"><img src="docs/media/fighter.gif" width="720" alt="The home screen: a glowing stick-figure fighter at LV 25 breathes and flexes, wearing a halo, headband, sparks and an aura earned from real reps."></p>

## Install

1. [Download the installer](https://github.com/cvree/LevelUp/releases/latest/download/LevelUp-Setup-x64.exe) and open it. It isn't code-signed yet, so Windows asks first: **More info → Run anyway**. [What that looks like, and how to check the file](https://cvree.github.io/LevelUp/get/).
2. It installs in seconds, with no admin rights, and opens by itself.
3. Press Enter through setup. It ends with five reps, counted live.

For Windows 10 and 11. There's an [arm64 version](https://github.com/cvree/LevelUp/releases/latest/download/LevelUp-Setup-arm64.exe) for Snapdragon and Copilot+ PCs, and [all releases](https://github.com/cvree/LevelUp/releases) are on GitHub. New versions install by themselves while LevelUp waits in the tray (Settings → Updates switches that off). Uninstall from **Settings → Apps → Installed apps**; your settings and history stay for next time.

## Privacy

- **Video never leaves your home network, and nothing is saved unless you ask.** Frames are read in memory and dropped. Switch on highlight videos and LevelUp keeps the last three reps of each set, encrypted on your PC, to cut your weekly and monthly video. The only video that travels is from your own phone to your own PC, if you use it as the camera.
- **No account and no telemetry.** Your history is a file on your PC.
- **Integrations are off until you switch them on**, and each one says what it sends. The one exception is the update check, which asks GitHub for new versions and sends nothing about you.

The full list is in [docs/PRIVACY.md](docs/PRIVACY.md). How it's enforced and tested is in [docs/ENGINEERING.md](docs/ENGINEERING.md#privacy-as-something-you-can-test).

## The camera

- **Picks the right camera.** On a first run it skips infrared (Windows Hello) and virtual cameras that sit next to the real webcam; after that it remembers your choice, by name if Windows hands out a new ID.
- **Looks after itself.** Reconnects when the camera is plugged back in, starts when you plug one in on the "no camera" screen, restarts a frozen camera, and doesn't cry wolf while the window is minimised. A driver that never answers gets a clear message instead of an endless spinner.
- **Readable from the floor.** A status line says whether it is tracking you; the count sits on the picture with a progress ring; the frame pulses green for a counted rep and amber for one that didn't count. A click tells you you're deep enough, each counted rep lands with a hit that grows through the set, and the last one drops into the finish (Settings has the switch, the volume and a sound board where you can use your own files).
- **Hands-free start.** During a ready check, once every setup check is green, hold the position for 3 seconds and the set starts by itself.
- **Keys on the picture:** `F` fills the window (count and coaching line enlarge), `M` mirrors, `C` switches camera, `Esc` goes back.
- **Your phone as the camera, no app.** Scan a QR code, tap Start camera, and the phone streams to LevelUp over your home Wi-Fi. Portrait or landscape, and it falls back to the webcam when you stop. Step by step: [docs/PHONE-CAMERA.md](docs/PHONE-CAMERA.md).

## Stream widget (Streamlabs / OBS)

Settings → **Stream widget** → switch it on, then add a **Browser Source** in Streamlabs Desktop or OBS with
the address it shows (`http://127.0.0.1:47820/widget`), 960 × 240, transparent background. It shows your phase,
rep count with a glowing ring, level and XP, streak, today's quota and your fighter, with hype alerts for
level-ups, smashed quotas and READY. It's served only on this PC and never carries video.

## Run it from source

Install [Node.js 22.12 or newer](https://nodejs.org), then double-click **`Start LevelUp.cmd`** or run `npm start`. The first run installs and builds for a few minutes; after that it opens in seconds and rebuilds when the source changed. Development also works on macOS and Linux.

## Commands

| Command | What it does |
|---|---|
| `npm ci` | Install dependencies. Electron 44 downloads its binary the first time it runs |
| `npm start` | Install if needed, build if stale, open the app (what `Start LevelUp.cmd` runs) |
| `npm run dev` | Run the app with hot reload |
| `npm run typecheck` | Strict TypeScript checks. Pure packages compile with no DOM or Node types |
| `npm run lint` | ESLint, including the pure-package import boundary |
| `npm test` | Repository media check + unit and synthetic-movement tests (Vitest) |
| `npm run test:e2e` | Build, then drive the real Electron app with Playwright and Chromium's fake camera |
| `npm run test:e2e:linux` | Same, under `xvfb-run` for Linux machines without a display |
| CI (`.github/workflows/ci.yml`) | Linux checks + end-to-end, Windows end-to-end, unsigned installers as artifacts |
| `npm run site` | Build the website into `dist/site`: the home page, the download page at `/get/` and the Rep Lab at `/try/` |
| `npm run dist:win` | Build unsigned Windows installers (x64 and arm64) into `release/` |
| `npm run assets` | Fetch and hash-check the bundled MediaPipe runtime and pose models (runs automatically before `dev` and `build`) |

Building Windows installers on Linux needs Wine (32-bit and 64-bit), because NSIS generates the uninstaller by running part of the installer.

## Layout

```
packages/pose-types   33-landmark pose types (no DOM, no Node)
packages/exercise     geometry, smoothing, side selection, position checks, rep state machine
packages/sim          synthetic skeleton generator and named movement presets
packages/session      sessions, XP, ranks, fighter, set coach, match-end reading
src/main              Electron main process: security, app:// protocol, settings, logs, system info
src/preload           the only bridge between UI and main (typed, minimal)
src/renderer          screens, session controller, camera service, pose worker (MediaPipe), engine
e2e                   end-to-end tests against the built app
web                   the website: a playable home page, the download page (/get/) and the Rep Lab (/try/), both on the app's own code
site                  pictures and fonts for the website
scripts               asset preparation, notices, repository checks, icon
```

## Releases and the website

GitHub → Actions → **Release** → **Run workflow** picks the next version, tests, builds and publishes the installers with their update files. The download links above always get the newest one. Every push also attaches installers to its CI run. Microsoft Store packaging is in [docs/STORE.md](docs/STORE.md).

The website deploys to https://cvree.github.io/LevelUp/ through `.github/workflows/pages.yml`.

## Licenses

Third-party components and their licenses are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) (generated by `scripts/notices.mjs`), which also ships inside the app.
