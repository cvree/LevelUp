# Roadmap

What happens next, in order. The improvement agent takes the **first unchecked item without `needs-cv`**
in the earliest phase that has one, builds it in one PR, and marks it `[~]` with the PR link.

**Sprint until Thursday 17 Dec 2026:** an hourly run adds one item per commit to PR 1 instead of opening a
new PR per item, so the queue doesn't stall on review.
The owner moves items, adds items and ticks `[x]` when a PR merges.

Legend: `[ ]` to do · `[~]` in review (PR link) · `[x]` done · `needs-cv` = needs the owner's hands (agent skips it)
· Size: S (under a day), M (1–3 days), L (split before starting).

Full reasoning: the "LevelUp roadmap and improvement agent" plan (December 2026).

## Phase 0: Real and renamed

- [~] **Fix stale docs.** ([PR 1](https://github.com/cvree/ReadyUp/pull/1)) `docs/PLAN.md` says v0.3.0 is published as a GitHub Release; no release or tag exists
  yet. Correct the wording and the README status line. (S)
  _Done when:_ no doc claims a release that doesn't exist.
- [~] **Rename to LevelUp: user-facing.** ([PR 1](https://github.com/cvree/ReadyUp/pull/1); data still read from `%APPDATA%\Ready Up` until the migration item) Product name, window title, wordmark, onboarding and screen copy,
  README, landing page (`site/`), installer artifact names (`LevelUp-Setup-x64.exe`, `-arm64.exe`), download
  links. Keep "ready check" as the name of the core mechanic. (M)
  _Done when:_ `grep -ri "ready up"` only finds historical docs and the migration code.
- [~] **Rename to LevelUp: data migration.** ([PR 1](https://github.com/cvree/ReadyUp/pull/1)) First launch
  copies settings, history, the active session and window state from `%APPDATA%\Ready Up` into
  `%APPDATA%\LevelUp`, verifies every byte, then writes a marker; the old folder is never touched, and on any
  failure the app keeps using it. `appId` stays the same on purpose so the new installer upgrades the old one in
  place. Unit tests plus an end-to-end upgrade test.
- [ ] `needs-cv` **Enable GitHub Pages** (repo Settings → Pages → Source: GitHub Actions) and re-run the
  "Landing page" workflow.
- [ ] `needs-cv` **Rename the GitHub repository** to `LevelUp` (GitHub redirects old URLs), then the agent
  updates links in a follow-up PR.
- [ ] `needs-cv` **Publish the first public release** (push a version tag) once the rename has merged.
- [ ] `needs-cv` **Real-camera session** (~20 min, script in `docs/milestones/M2-M7.md`). Send counts and
  Diagnostics numbers; the agent tunes thresholds from them.

## Phase 1: Make it feel like a game

- [ ] **Growing avatar, model ("your fighter").** High priority: cv asked for it directly. A stick-figure
  avatar that slowly builds visible muscle from what you actually do. Pure growth model in `packages/session`
  with unit tests: each muscle group grows on a slow log curve from its own camera-counted reps (squats → quads,
  glutes, calves; push-ups and knee push-ups → chest, triceps, shoulders; sit-ups and later plank → core).
  Never shrinks: earned, not nagged. Overrides and corrections add nothing. (S)
- [ ] **Growing avatar, UI.** Draw the fighter (glowing stick figure in the chosen look) on the Lobby; a growth
  moment on Ready in the same brief style as the level-up moment (full and reduced motion). A small version on
  the stream overlay comes with Phase 4. Visual reference: "05 · Your fighter grows with you" in the look
  playground. (M)
- [ ] **Apply the chosen look.** Tokens for the second accent (magenta, hype moments only), stronger glow,
  ~15° slot slant, ~11px corners, scanlines on camera surfaces only; Move screen gets the glowing skeleton
  over the live camera with a giant pulsing count. (M)
- [ ] **XP model in `packages/session`.** Pure functions: XP from measured focus minutes and camera-counted
  reps only (overrides and corrections earn none), level curve, unit tests. No UI yet. (S)
- [ ] **XP and level in the UI.** Level badge on the Lobby, XP gain shown on Ready, level-up moment in the same
  brief gold style as READY (full and reduced motion). (M)
- [ ] **Streaks.** Consecutive days with a completed ready check, shown on the Lobby in one quiet line;
  a missed day is never scolded. (S)
- [ ] **Daily and weekly quests.** 1–3 small goals ("3 ready checks this week", "50 squats"), generated from
  the user's routine, shown without clutter. (M)
- [ ] **Rep juice.** Combo pulse on clean consecutive reps, a stronger last-rep moment, refined tick sound.
  Under ~300 ms each, never blocks input. (S)
- [ ] **Unlockables.** Accent themes and sound packs unlocked by level, chosen in Settings. Dark stays the
  base. (M)

## Phase 2: Every camera, plus a phone view

- [ ] **Frame-source layer.** Refactor `CameraService` so the pose worker takes frames from any source
  (webcam, phone stream, MJPEG URL, test video) behind one interface. No behaviour change; tests prove it. (M)
- [ ] **Device placement guides.** Desktop webcam vs laptop-on-the-floor vs phone, with angle hints per
  exercise, remembered per camera. (M)
- [ ] **Phone pairing spike.** Short design doc in `docs/` comparing: local HTTPS page + WebRTC with a
  self-generated certificate pinned through the QR code, vs other options. Decide with the owner. (S)
- [ ] **Phone as a camera.** QR code in camera setup; phone opens LevelUp's local page on the same Wi-Fi and
  streams its camera to the PC. Off until used; nothing leaves the local network. (L, split after the spike)
- [ ] **Phone view (remote).** The same pairing shows a big count, timer, start/pause and the Ready moment on
  the phone. (M)
- [ ] `needs-cv` Test phone camera and phone view on the owner's phone.

## Phase 3: Discord

- [ ] **Rich Presence.** Opt-in setting. Shows phase, timer/count and level through the local Discord app
  (IPC, no account linking). Off by default; test that nothing is sent while off. (M)
- [ ] **Level-up / streak webhook.** Opt-in: post a styled card to a Discord channel webhook the user pastes. (S)
- [ ] **Squad ready check spike.** Design doc: friends' checks go gold together before queueing; compare a
  small relay vs Discord Social SDK lobbies. (S)
- [ ] `needs-cv` Create the Discord application and share its client ID.

## Phase 4: Twitch

- [ ] **OBS overlay.** Local browser source on `localhost` showing the ready-check bar, count and XP, styled
  to match. Opt-in, bound to 127.0.0.1 only. (M)
- [ ] **Twitch sign-in.** Device-code OAuth (no password typed into LevelUp), token stored with Electron
  `safeStorage`. (M)
- [ ] **Viewer challenges.** EventSub WebSocket: channel-point redemptions and `!pushups N` queue a Move set,
  with cooldowns, max reps and a pause-all switch. (L, split)
- [ ] `needs-cv` Register the Twitch application and test on a real stream.

## Phase 5: Arduino

- [ ] **ESP32-CAM firmware.** Arduino sketch in `hardware/esp32-cam/` streaming MJPEG on Wi-Fi, with a
  README (board, wiring, flashing). (M)
- [ ] **ESP32-CAM source.** Add it as a frame source (Phase 2 layer) with discovery or a pasted address. (M)
- [ ] **Ready-check LED strip and button.** Optional USB-serial board: LEDs follow moonlight → ember → gold,
  button starts focus or confirms Launch. Sketch in `hardware/ready-light/`. (M)
- [ ] `needs-cv` Flash and test on real hardware.

## Phase 6: Ship it properly

- [ ] `needs-cv` Code signing certificate.
- [ ] Opt-in auto-update.
- [ ] macOS build.
- [ ] New exercises: plank (timed), jumping jacks, burpees (each separate, Beta first).
- [ ] More game presets.
