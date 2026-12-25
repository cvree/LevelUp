# Roadmap

What happens next, in order. The improvement agent takes the **first unchecked item without `needs-cv`**
in the earliest phase that has one, builds it in one PR, and marks it `[~]` with the PR link.

**Sprint until Thursday 17 Dec 2026:** an hourly run adds one item per commit to PR 1 instead of opening a
new PR per item, so the queue doesn't stall on review.
The owner moves items, adds items and ticks `[x]` when a PR merges.

Legend: `[ ]` to do · `[~]` in review (PR link) · `[x]` done · `needs-cv` = needs the owner's hands (agent skips it)
· Size: S (under a day), M (1–3 days), L (split before starting).

Full reasoning: the "LevelUp roadmap and improvement agent" plan (December 2026).

**Direction update, 16 Dec 2026 (cv):** integrations first, app second. LevelUp should be extremely
lightweight and run almost entirely through Streamlabs/OBS and Discord, with the desktop app as the hub.
Skipping your set caps your game's FPS. You can lose levels. Compare, compete and share with friends.
The phases below are ordered for that.

## Phase 0: Real and renamed

- [~] **Fix stale docs.** ([PR 1](https://github.com/cvree/LevelUp/pull/1)) `docs/PLAN.md` says v0.3.0 is published as a GitHub Release; no release or tag exists
  yet. Correct the wording and the README status line. (S)
  _Done when:_ no doc claims a release that doesn't exist.
- [~] **Rename to LevelUp: user-facing.** ([PR 1](https://github.com/cvree/LevelUp/pull/1); data still read from `%APPDATA%\Ready Up` until the migration item) Product name, window title, wordmark, onboarding and screen copy,
  README, landing page (`site/`), installer artifact names (`LevelUp-Setup-x64.exe`, `-arm64.exe`), download
  links. Keep "ready check" as the name of the core mechanic. (M)
  _Done when:_ `grep -ri "ready up"` only finds historical docs and the migration code.
- [~] **Rename to LevelUp: data migration.** ([PR 1](https://github.com/cvree/LevelUp/pull/1)) First launch
  copies settings, history, the active session and window state from `%APPDATA%\Ready Up` into
  `%APPDATA%\LevelUp`, verifies every byte, then writes a marker; the old folder is never touched, and on any
  failure the app keeps using it. `appId` stays the same on purpose so the new installer upgrades the old one in
  place. Unit tests plus an end-to-end upgrade test.
- [ ] `needs-cv` **Enable GitHub Pages** (repo Settings → Pages → Source: GitHub Actions) and re-run the
  "Landing page" workflow.
- [~] **Rename the GitHub repository** to `LevelUp` (done by cv 2026-12-20; GitHub redirects old URLs). Links, update feed and
  site point at `cvree/LevelUp` in the follow-up PR ([PR 19](https://github.com/cvree/LevelUp/pull/19)). Internal names (`@readyup/*`, `READYUP_*`) stay.
- [ ] `needs-cv` **Publish the first public release:** Actions → Release → Run workflow (one click, once the auto-update PR has merged).
- [ ] `needs-cv` **Real-camera session** (~20 min, script in `docs/milestones/M2-M7.md`). Send counts and
  Diagnostics numbers; the agent tunes thresholds from them.

## Phase 1: Make it feel like a game

- [~] **Growing avatar, model ("your fighter").** ([PR 1](https://github.com/cvree/LevelUp/pull/1); fade: ramps from 2% to 6% per missed day in a row, floor 25% of best, see "Decay you can see") cv asked for it directly. Pure model in `packages/session`
  with unit tests. Each muscle group grows from its own camera-counted reps:
  `growth = min(1, ln(1 + reps/1200) / ln(1 + 8000/1200))`, group level `1 + floor(growth × 20)`.
  Squats → legs (quads, glutes, calves); push-ups and knee push-ups → arms and chest; sit-ups, and plank later
  (counted at 3× its reps) → core. Overrides and corrections add nothing. **Muscles fade slowly** when you stop
  (cv: "LOSE levels"): decay per missed day, tuned so a week off costs a little and a month off costs a lot,
  never to zero. (S)
- [~] **Growing avatar, UI.** ([PR 1](https://github.com/cvree/LevelUp/pull/1)) Double-bicep-flex stick figure: acid-green bones, cyan (hype) muscle glow whose size
  and opacity scale with growth, bone stroke thickening slightly. On the Lobby, plus a growth (or fade) moment
  on Ready in the same brief style as level-up, full and reduced motion. Reference: "05 · Your fighter grows"
  at the bottom of the look playground, https://claude.ai/artifact/CFp761nssJUS3EN4iqQ77r (M)
- [~] **Living fighter, gear and the LEVEL UP moment.** (PR 6) cv asked for "visuals, assets, gifs" to be impressed.
  The fighter breathes and flexes for 5 s on arrival or hover, then rests (idle budget stays under 1% CPU). Gear by
  player LV: headband 3, wraps 6, aura 10, sparks 15, halo 25. Levelling up gets a ~2 s full-screen Street "LEVEL UP"
  takeover with the new LV and any new gear; reduced motion skips it. README hero GIFs and a 1280×640 social card. (M)
- [~] **See yourself with bones.** (PR 6) cv: "ensure the user can see themselves... key and core". Move shows your live
  camera with a bold neon skeleton: under-stroke for contrast, widths scale with the picture, head ring and neck, joints
  ringed, display-only smoothing (counting reads raw frames). Camera column widened to ~70% of the screen. (S)
- [~] **XP, levels and losing them.** ([PR 1](https://github.com/cvree/LevelUp/pull/1)) XP from measured focus and camera-counted reps; a missed daily quota
  costs XP and can drop a level. Copy is fun, not cruel ("Your fighter got a little soft. Win it back."). (M)
- [~] **Daily quota, auto-counted (Duolingo-style).** ([PR 1](https://github.com/cvree/LevelUp/pull/1); evening nudge done: opt-in, one a day after a chosen hour, copy in `packages/session/src/nudge.ts`) Confirmed by cv. Set reps per day once; the camera counts
  toward it across every session. Lobby shows the quota ring and streak flame; a missed quota breaks the streak
  and fades the fighter (pure logic in `packages/session` first, then UI). Cheeky Windows nudges in the evening
  if the quota isn't done, opt-in, never more than one a day. Streak freeze earned by overshooting. (M)
- [~] **Flex check: body progress photos, asked for inside a ready check.** ([PR 1](https://github.com/cvree/LevelUp/pull/1), reworked in [PR 9](https://github.com/cvree/LevelUp/pull/9)) Opt-in only (Settings v4, off by default).
  No surprise time. Once a day it asks for one specific shot (face, bicep, front, side, back or legs check) and comes
  up at random either just before the set or right after the last rep, with two minutes to take it. "Not now"
  carries on and it asks again on the next set that day; taking it later from the timeline marks it late. One a day.
  Photos are AES-256-GCM encrypted with a random key that Electron `safeStorage` (DPAPI) protects, stored as `.lufx`
  ciphertext in `flex-check/` only (file name holds time, late, shot), and shown as a timeline with the shot and
  fighter level. Delete one from the timeline; deleting all lives in Settings behind a typed phrase. e2e proves
  nothing is written while off, files hold no image bytes, and the camera stops when the view closes.
  `needs-cv`: try it on Windows (DPAPI) with the real camera. (M)
- [~] **Apply the chosen look (Neon).** ([PR 1](https://github.com/cvree/LevelUp/pull/1)) New tokens from the final look in `docs/TASTE.md`: acid-green accent,
  cyan hype accent, green-tinted ink, Chakra Petch display (bundle the font, OFL, add to notices), 6px corners,
  3° slot slant, glow and grain. Move screen: glowing skeleton over the live camera with a giant pulsing count.
  Check contrast with axe. (M)
- [~] **Street layer for marketing.** ([PR 1](https://github.com/cvree/LevelUp/pull/1); share cards, stream alerts and the new landing page in `site/` done) Landing page, share cards and stream alerts in the Street style
  (Sedgwick Ave Display bundled, spray texture). Never on core app screens. Sedgwick's numerals read badly, so
  numbers stay in Chakra Petch and the Street font is for words only. (M)
- [~] **Idle budget.** ([PR 1](https://github.com/cvree/LevelUp/pull/1)) Measure idle CPU and RAM of the app in the tray; add a check that fails if idle CPU or
  memory grows past the budget in `docs/TASTE.md`. (S)

- [~] **Decay you can see, and the comeback.** ([PR 15](https://github.com/cvree/LevelUp/pull/15)) cv (2026-12-18): "DEFINITELY ADD DECAY. THAT IS SO FUN AND
  COOL." Decay ramps: the first missed day in a row costs 2%, each next one a point more, up to 6% (a week ≈ a quarter, a
  month hits the 25% floor). Parts can disappear ("Lost: six-pack"). Muscle memory: below your best, camera-counted reps
  rebuild double until you're back (lifetime, quota and XP still count each rep once). Home shows the shrink once a day
  (muscles flash ember as they deflate), a dashed ghost of your best, what tonight costs, and the way back; Ready says
  "Comeback" and "All the way back".
- [~] **Hands-free camera setup and a fighter that grows part by part.** (PR 7) cv (2026-12-17): setup was "so so hard" and
  "I'm set" needed a mouse from a push-up position. Setup is now never stricter than the counter: only an unseen joint, no head or
  facing the camera blocks; framing, distance and light are advice. Holding still for 2 s passes setup everywhere, no click.
  Fighter: level 1 is bones only; 12 body parts unlock at rep milestones per group and fill out (`FIGHTER_PARTS`).
  Bones are clipped to the picture for users; joints predicted off-picture only show in Diagnostics (cv 12-17).

- [~] **Highlight videos that make themselves.** ([PR 49](https://github.com/cvree/LevelUp/pull/49)) cv (2026-12-25): "YES auto record get a fun video at the end of week /
  month. turn off or on." With the switch on, LevelUp films the last three reps of each set and cuts one vertical video per week and
  per month, saved in the Videos folder. Off by default, no sound recorded, clips encrypted and deleted once used, or bones only.
  Plan: `docs/design/highlight-videos.md`.
- [ ] `needs-cv` **Try highlight videos on Windows:** real webcam and phone, the finished video's format, how it sounds, and that
  counting stays quick while it films.

- [~] **The site on any device, and an easy way in.** ([PR 34](https://github.com/cvree/LevelUp/pull/34)) cv (2026-12-24): "Getting friends to install it is hard ... it hasn't been tried in
  Safari or on a real phone." The camera demo waited forever in Safari's engine when workers had no WebGL (Safari 16); it now
  tracks on the page there. Touch, notch, sideways and small-screen fixes on the home page. New `/get/` page: starts the right
  installer and shows what to press when Windows asks, or gets the link from a phone to the PC. Still `needs-cv`: a real iPhone, a
  real Android phone and a real SmartScreen prompt.

- [x] **A website you play.** ([PR 31](https://github.com/cvree/LevelUp/pull/31)) cv (2026-12-23): make "the site undeniably good, usable, interesting, powerful". The home page
  (`web/index.html`) is a ready check: hold a button for three push-ups, judged by the app's own `RepCounter`, and the page turns
  acid green with READY. Below it: six tricks next to a simple counter, a match won, lost or skipped on the real stream widget, and
  two sliders that run the app's fighter, level and gym-rank code over days shown up and days skipped. `web/test/model.test.ts` and
  `e2e/site.spec.ts` hold the page to the app. Goes live once cv sets Settings → Pages → Source to GitHub Actions.

- [x] **First impressions.** ([PR 27](https://github.com/cvree/LevelUp/pull/27)) cv (2026-12-23): "Make it something that will impress my friends to use. Impressive for a
  resume portfolio as well." Setup now ends in a real five-rep set instead of a 25-minute timer, with its own moment and the
  fighter's first muscle; backing out of it leaves no mark. The **Rep Lab** (`web/`, at `/try/` on the website) runs the app's own
  counter in the browser: six ways to cheat it next to a simple counter, a push-up you drive yourself, or your own camera.
  README and landing page rewritten to match what's built, plus `docs/ENGINEERING.md`.

## Phase 1b: Honest, accurate counting (cv's 2026-12-21 recording)

cv recorded a full set with the phone camera on the floor and asked for these as "the next major steps".

- [~] **Camera only: no overrides, no self input.** ([PR 24](https://github.com/cvree/LevelUp/pull/24)) The +1/−1 buttons, their keys and the override sheet
  (reason + "I'll enter my own count") are gone. "Skip this set" (S) is the only way past Move without the camera: 0 reps,
  unranked, game capped if the FPS lock is on. Old corrections/overrides stay in history and count for nothing.
- [~] **No double counts.** ([PR 24](https://github.com/cvree/LevelUp/pull/24)) The counter reads a steadied pose (`PoseStabilizer`): joints that jump faster than a
  body can are held for up to 3 frames, and a whole-body jump voids the rep in progress. Tops and bottoms need 2 frames in
  a row. Minimum rep times: push-ups 0.4 s, squats 0.5 s, sit-ups 0.6 s. Synthetic glitch presets prove it (the old counter
  turned glitchy half reps into 2–3 counts).
- [~] **Push-ups from a low camera.** ([PR 24](https://github.com/cvree/LevelUp/pull/24)) The recording's straight arms read 136–146°, under the fixed 150° top, so 5
  clean push-ups counted 0. The top now follows your own still plank (never below 135°), and "looks like a knee push-up"
  only fires when the knee is clearly bent and down.
- [~] **Steadier bones.** ([PR 24](https://github.com/cvree/LevelUp/pull/24)) The bones draw the counter's steadied pose, One-Euro smoothed for the eye, fade over
  0.3 s on a dropout instead of blinking, and the highlighted limb is the one being measured (the leg for squats, not the arm).
- [x] **Skips cost something, tiny sets earn little.** ([PR 26](https://github.com/cvree/LevelUp/pull/26), merged) A skipped set costs 15 SR and the win streak, plays no fanfare, and stays owed:
  the alarm rings again after the next game, still as a defeat set if you lost. Placements aren't used up by a skip. Sets under 8 reps
  earn their share of the SR, so a 1-rep routine can't farm the ladder.
- [x] **Coach out loud.** ([PR 28](https://github.com/cvree/LevelUp/pull/28)) The count and short fixes ("Lower.", "Lock out.") are spoken with the PC's own voice, on by default, V to
  mute. On-device voices only; tones when there is none. The same correction isn't repeated within 4 s.
- [x] **Blame the camera when it's the camera.** ([PR 28](https://github.com/cvree/LevelUp/pull/28)) Turned about 40° or more from side-on, full push-ups look like half ones. LevelUp
  now says "turn your side to the camera" instead of "go lower", live and in setup. It doesn't count more from there: guessing depth
  would break honest counting. Next, with real footage: try the model's 3D joints.
- [x] **No double counts on slow cameras.** ([PR 28](https://github.com/cvree/LevelUp/pull/28)) Tests only ran at 30 fps; at 15 fps glitchy tracking could add a rep. A rep on a joint that
  jumped, or with no way up seen, is voided. 0 extra reps in 9,600 simulated glitchy sets from 12 to 30 fps.
- [x] **Tuned on real people, and any camera angle.** ([PR 29](https://github.com/cvree/LevelUp/pull/29)) Checked against 130 clips of real people with known rep
  counts instead of simulated ones. Depth now comes from the joint in the picture, the joint in the model's 3D pose, and how far
  your body dropped compared with your own top (`packages/exercise/src/lift.ts`), so a turned or low camera no longer hides a
  full rep. Body position is judged in 3D. Sit-ups read the tilt of the back. Bones follow about twice as closely. Replaces the
  "still plank" top line from PR 24. Known gap: very fast half lockouts don't count.
- [x] **Stay with the right person.** ([PR 29](https://github.com/cvree/LevelUp/pull/29)) The pose model follows one person and often picks a bystander. `PersonLock` hides the
  person being followed for a few frames before the set to see whether somebody else is in position, then hides everything outside
  the space you move in. Squats: anybody standing is "in position", so it follows the first person and checks again if they never
  start a rep. Still open: a second person exercising right beside you, or holding your feet.
- [x] **Weak angles, checked rep by rep.** ([PR 35](https://github.com/cvree/LevelUp/pull/35)) 65 more real clips, each rep judged full or half by looking at
  it. Push-ups facing the camera: 95 of 117 full reps counted, none of the 16 half ones, and lifting a hand in a plank no longer
  fakes one. Sit-ups learn how the camera is tilted from how you lie down (`packages/exercise/src/floor.ts`), so a camera at an
  angle or up on a desk works; most angled clips still fail when part of you leaves the picture or a helper is nearer. Known
  leniency: a sit-up that stops with the shoulders just off the floor can count.
- [~] **Fast reps no longer read as glitches.** ([PR 48](https://github.com/cvree/LevelUp/pull/48)) A joint that was held back is now given as much
  room as the time it was held, so quick real reps count; a pose that is still jumping can't teach your height or end a rep; and
  lifting one hand in a plank is not a push-up. Straight legs only count as standing with the back upright, so push-ups can't
  pass as squats. Same 130 clips, before and after: sit-ups at an angle 16% to 33%, push-ups at an
  angle 66% to 71%, side squats 86% to 89%. Still open: sit-ups where you leave the picture or a helper is nearer, and reps
  under about 0.7 s.
- [ ] `needs-cv` Record another set on the new build (push-ups, squats, sit-ups) so thresholds can be checked on a clean recording.
- [ ] **Replay a recording in Diagnostics.** Load an exported pose log and run it through the counter, so a real set can
  become a regression test without storing video.

## Phase 1c: From "match over" to "set done" with nothing in the way

cv (2026-12-23): "Think about how to cut the friction of doing things ... Plays Overwatch has this installed. Says fk it might as well
do them or rank up. Or it is for streamers, held accountable my chat ... All reps must be real."

- [x] **Hands-free sets.** ([PR 30](https://github.com/cvree/LevelUp/pull/30)) Opt-in, offered once after a set. The alarm shows you on camera and the set starts
  once you're in the exercise's own starting position for a second. The camera switches off after 3 minutes with nobody there. Camera
  screens hand the stream over instead of restarting it.
- [x] **The finish.** ([PR 30](https://github.com/cvree/LevelUp/pull/30)) LevelUp used to minimize the instant a set between games ended, so nobody saw the reward. Now: TILT PAID / LAP DONE /
  SET DONE, SR and why, the fighter growing, then the game comes back by itself after 8 s.
- [x] **Clean streak.** ([PR 30](https://github.com/cvree/LevelUp/pull/30)) Counted reps in a row without a form miss, across sets (`packages/session/src/clean.ts`). Quality, never
  speed. A flawless full set earns 4 SR. Lost tracking, a turned camera and warm-up never break it. The rep note climbs a scale to the last rep.
- [x] **Chat sees the debt.** ([PR 30](https://github.com/cvree/LevelUp/pull/30)) The stream widget shows the set owed, how long it has waited and the snoozes, then PAID, FLAWLESS or DODGED.
  A viewer's challenge joins the set you owe: their exercise, the higher count.
- [x] **Just a set.** ([PR 30](https://github.com/cvree/LevelUp/pull/30)) From Home (D) without a focus block; Home's main action while a game is open.
- [~] **Every rep hits harder.** ([PR 47](https://github.com/cvree/LevelUp/pull/47)) cv (2026-12-25): "give the user maximum dopamine with the sfx and visual experience ... lot of room for audio
  improvement." LevelUp's sounds are redrawn in stereo, with a room around them. A click says you're deep enough, the hit lands when the rep counts, and
  each rep adds layers as the set and your clean run go on. One rep to go starts a rise that the last rep cuts off, then the finish drops. The picture's
  edge glows with the same heat, a ring leaves the count on every counted rep, and the SR ticks as it counts up. The sound board plays a whole set.
- [x] **Sound effects.** ([PR 43](https://github.com/cvree/LevelUp/pull/43)) cv (2026-12-24): "the site needs some audio effects that are fun ... add to my joy. add to the fun." Seventeen moments have a
  sound: set time (a loss has its own), snooze, the camera seeing you, back to your game, a chat challenge, switches, changing screens, set start, each rep (the notes climb), five clean in a row, a rep that didn't count, set done, rank up, game launch,
  a skipped set and the quit hold (a heartbeat). LevelUp draws them all itself. On by default, one switch, one volume. The sound board in Settings plays
  each one and takes your own files for any moment (up to four take turns), or a whole pack (`.levelup-sounds`).
- [~] **No more focus timer.** ([PR 44](https://github.com/cvree/LevelUp/pull/44)) cv (2026-12-24): "this focus stuff has to go. terrible. not intuitive." The study timer, the
  "What are you studying?" field and the did-you-finish question are gone from the app, the widget, the phone page, Discord and the website. Home is one
  big set; with a game picked it ends in Launch. Old study time, XP and SR stay in history; a study session left open by an older version opens at its
  set. Setup asks to start with your PC, and "Only when I open it" sits under "Other ways to start".
- [~] **Feels finished.** ([PR 41](https://github.com/cvree/LevelUp/pull/41)) cv (2026-12-24): "be a finished project that amazes me". A polish pass over the whole app.
  Settings is six short tabs (1 to 6) instead of one 4,300 px page. History is a match history: lifetime reps, twelve weeks of days, and each
  set with its Victory or Defeat, reps and SR. Rank is in the main navigation. Home leads with a set you owe, or with the set when your last three
  sessions had no focus block (F brings focus back). Fixed: the alarm never took over the Rank screen, and an alarm that started during camera setup was
  lost; skipped sets were labelled "override"; the share card showed two different levels; Enter on a session's details logged a win.
- [~] **First run with demos.** ([PR 38](https://github.com/cvree/LevelUp/pull/38)) cv (2026-12-24): "when user uses app first time they must get utterly onboarded.
  super easy to follow videos extremely short ... 2-8 seconds max each. Attached with instructions and user choices." Six steps, each
  with a 6 to 7 second looping demo, one instruction and one choice (number keys pick, Enter moves on), ending in the real 5-rep set.
  The demos are drawn live (`src/renderer/src/ui/demo/`), so they follow the exercise, game and timer picked, and the rep demo is judged by the
  real counter. Reduced motion shows a still per instruction. Settings → Your data → "Play the intro again".
- [~] **Alarms only while a game is open, and a play timer.** ([PR 37](https://github.com/cvree/LevelUp/pull/37)) cv (2026-12-24): "If a game is not opened do not run the
  alarm by default. If opened let's get timers going on the user setup." The work loop is off unless switched on
  (`coach.ringWithoutGame`; the old always-on value is dropped). New choice "On a play timer" (`ringOn: 'time'`, 45 min default):
  runs only while a game is open, and the set comes at the next match end. Opening and closing a game within 3 minutes owes nothing.
- [ ] `needs-cv` Try a hands-free set from the real desk: does it wait while you're sitting, and start once you're down?
- [ ] **Friend rivalries.** Clean streak and gym rank against friends (with the Discord bot, Phase 2).

## Phase 2: Integrations first (Streamlabs/OBS, Discord)

- [~] **Stream widget.** ([PR 1](https://github.com/cvree/LevelUp/pull/1)) Local browser source on `127.0.0.1` for Streamlabs Desktop and OBS: ready-check bar,
  live count, XP, fighter, hype alerts in magenta. Opt-in, off by default. (M)
- [~] **Discord Rich Presence.** Opt-in; phase, count, level and streak via the local Discord pipe (no network from LevelUp itself). Built, off by default. Application ID built in (`DISCORD_CLIENT_ID` in `src/main/discord.ts`). (M) [PR 1](https://github.com/cvree/LevelUp/pull/1)
- [~] **Discord bot spike.** ([PR 1](https://github.com/cvree/LevelUp/pull/1), [docs/spikes/discord-bot.md](spikes/discord-bot.md); waiting on cv's decisions) A bot needs to be online, so it needs a small hosted service. Design doc: hosting,
  what data leaves the PC (counts, levels, streaks only), slash commands (`/levelup stats`, `/levelup
  leaderboard`, `/levelup challenge @friend`), daily quota pings, opt-in account linking. Decide with cv. (S)
- [ ] **Discord bot.** Built from the spike, in slices. (L, split after the spike)
- [~] **Share cards.** ([PR 1](https://github.com/cvree/LevelUp/pull/1)) 1200×630 Street-style cards for level-ups, streak milestones, smashed quotas and ready checks,
  drawn locally on a canvas (text and fighter only, never camera). Copy image to paste into Discord, or save PNG.
  From Ready (S) and the Lobby fighter card. (M)
- [~] **Weekly recap clip.** ([PR 14](https://github.com/cvree/LevelUp/pull/14)) cv (2026-12-18): "an auto-made video of your fighter's growth plus your stats ...
  free marketing every week. make the video shorter 10 seconds." A 10 s, 1080×1920 clip made on the PC from history
  (`packages/session/src/recap.ts`): hook line + rep count, before/after fighter glow-up, day bars and three stat slams, a
  Street verdict tag (COMEBACK, PERFECT WEEK, LEVEL UP …), then a seamless loop. Synthesized 120 BPM soundtrack, every hit on
  the beat. Home → "Weekly recap clip" (R), Enter records, Enter saves; "Copy caption". Plan: `docs/design/weekly-recap.md`.
- [ ] `needs-cv` Post a recap from Windows: check the file is H.264 there (Linux Electron records VP9 in MP4) and that
  TikTok, Shorts and Reels all take it.
- [ ] **Compete with friends.** Weekly leagues and head-to-head rep battles, through the bot. (L, split)
- [x] `needs-cv` Create the Discord application and share its client ID. (Done 2026-12-16, built in.)

## Phase 3: FPS lock (skip your set, lose your frames)

- [~] **FPS lock spike.** ([PR 1](https://github.com/cvree/LevelUp/pull/1), [docs/spikes/fps-lock.md](spikes/fps-lock.md); waiting on cv's decisions) Design doc. If you skip your set, cap the chosen game to 15–30 FPS; finish it and the
  original cap comes back. Routes in order: NVIDIA driver profile frame limiter (NVAPI DRS), AMD Radeon Chill /
  frame target, then RTSS profiles if installed. Driver and limiter settings only, never game memory, so
  anti-cheat isn't touched. Read and save the original value first; restore on completion, on app exit and at
  startup after a crash. Opt-in per game with a clear warning. (S)
- [~] **One game per ready check.** (Overwatch first, with the FPS lock below) cv (2026-12-16): "after you play a game you should have to unlock the next
  game." When the launched game closes, the ready check resets: the next launch needs a new set.
  LevelUp notices the game exiting (process watch, no admin) and shows "Game over. Earn the next one." Skipping
  the set still lets you play, with the FPS cap once it exists. (M)
- [~] **FPS lock, no-admin route, slice 1: settings-file editors.** ([PR 1](https://github.com/cvree/LevelUp/pull/1))
  cv chose no admin and no RivaTuner (2026-12-16; RivaTuner's license forbids bundling and it needs admin).
  `packages/session/src/fps-config.ts` reads and rewrites each game's own frame-rate limit, keeping every other
  line: Overwatch 2, VALORANT, Marvel Rivals (cv's games), plus Fortnite, Minecraft, CS2. (S)
- [~] **FPS lock, slice 2: apply at launch (Overwatch).** Built as a standing lock: Overwatch stays capped while closed; an earned launch restores the player's limit for that session. If the set was skipped, write the cap (with the original in the
  journal) just before LevelUp launches the game; restore when the game closes, on app start after a crash, and
  from a "Restore my settings" button. Per-game opt-in with a plain warning. (M)
- [~] **Find my games, start with Windows, no default game.** (PR 8) cv (2026-12-17): "auto detect user games. auto launch on
  startup. if no game is attached do not show me this play overwatch 2". First run adds installed games from Steam's
  manifests, Start Menu/desktop shortcuts and Windows' installed apps list (local, read-only, `packages/session/src/games.ts`);
  nothing becomes the default until you pick it. LevelUp starts minimized at sign-in (on by default, switch in Settings) and
  closing the window keeps it in the tray.
- [~] **Sets between games (set coach).** (PR 8) cv (2026-12-17): "if im playing i do not want the timer to go off during my
  gameplay ... after every game. after every other ... start beeping and make me get up". Never mid-match. VALORANT's match
  phase comes from the Riot Client's own loopback API (127.0.0.1 only); Overwatch 2 and Marvel Rivals share nothing, so a game
  counts when it closes or when you press Ctrl+Alt+M. With no game open, a work loop (45 min default). Strict square-wave alarm
  until you start the set (two 5-minute snoozes), arcade fanfare on completion. Pure rules in `packages/session/src/coach.ts`.
- [~] **Match end for Overwatch 2 and Marvel Rivals, slice 1: the screen.** ([PR 10](https://github.com/cvree/LevelUp/pull/10)) cv (2026-12-18): "I like 1 & 4
  [screen and sound]. Then you have a timer that alt tabs you ... make it utterly seamless." While either game runs,
  LevelUp reads a 256 px thumbnail of each display every 1.5 s (memory only, ~20 ms each) for a wide gold or red result
  word across the middle (`packages/session/src/match-screen.ts`); two hits in a row count, once per two minutes. Then a
  "GG" countdown (10 s default) and LevelUp takes the front like Alt+Tab. "Still in a match" (M) takes it back.
  Ctrl+Alt+M and closing the game still count. Tuned on synthetic frames only so far.
- [~] **Match end, slice 2: the sound.** ([PR 11](https://github.com/cvree/LevelUp/pull/11)) While either game runs, the page hears the PC's own output
  (loopback, granted only while the coach listens; the screen track is dropped) as 24 band-loudness numbers ten times a
  second, last 12 s in memory. Each screen-confirmed end keeps the loudest new 2 s as a "sound print" for that game
  (`packages/session/src/match-sound.ts`, `sound-prints.json`, no audio). After two matches agree, the sound alone ends
  a match, which covers exclusive full screen. Delete everything removes the prints.
- [~] **Loss = more reps.** ([PR 15](https://github.com/cvree/LevelUp/pull/15)) cv (2026-12-18): "A loss costs 15 pushups and a win costs 8. Tilt turns into
  gains." The end screen's gold VICTORY or red DEFEAT picks the set after the match (`coachSet` in
  `packages/session/src/coach.ts`); any loss since your last set makes it a defeat set. Unknown results (hotkey, game closed,
  sound alone, VALORANT) keep your usual set, and the alarm offers "I lost" (L) (no "I won" since match end v2). The result is kept on the
  record, marked "end screen" or "you said". Numbers in Settings, on by default.
- [~] **Hidden until needed.** ([PR 36](https://github.com/cvree/LevelUp/pull/36)) cv (2026-12-24): "Launch on startup but be hidden, I don't want to see it on startup,
  I want to forget." A window last closed maximized no longer pops up at sign-in. Quit always asks and takes a 2-second hold on Q
  (3 with a game open). After an alarm or a kept quit, LevelUp returns to the tray if it came from there. Until setup is done it
  always shows. `needs-cv`: check a real Windows sign-in and the tray after an alarm.
- [~] **Match end v2: read the word, every loss, harder to quit, an hour after start-up.** ([PR 23](https://github.com/cvree/LevelUp/pull/23)) cv (2026-12-21): "THE NEXT
  UTTER BIGGEST ROI is making the overwatch thing happen on victory or defeat. currently the system is really innacurate".
  The screen reader now reads the result *word*, not a coloured band: 384 px frames once a second, pale-to-orange gold and red,
  letter strokes and upright or italic stems, centred, a gold word brighter than its gaps, outside the HUD and objective text.
  Two reads of the same colour within 5 s count (a miss between them no longer resets it); nothing counts in the first three
  minutes of a game or after an end. Checked on 208 synthetic end screens (sizes, heights, slants, touching letters, glow,
  other languages) and 224 look-alikes (health bars, red edges, kill feed, a red wall, wood), plus cv's own 2-minute recording
  (no false end). "After every loss" joins every / every other / every third game (wins are free; three games without a loss
  still ring once). Quitting from the tray or closing without one while a game is open asks first and takes a 3-second hold
  on Q; with no game open it just quits. The first work-loop set comes 60 minutes after the PC starts, then every 45. The
  alarm no longer offers "I won" (a self-claimed smaller set); "I lost" stays. `scripts/match-screen-check.mjs <clip>` runs
  the reader over a recording.
- [x] **Match end v3: tuned on cv's real clips, sound-led and lighter.** ([PR 25](https://github.com/cvree/LevelUp/pull/25)) cv (2026-12-23) sent three Overwatch 2
  victories: "KEEP IN MIND some players will play with the in game music turned off. So it must be able to go solely off the
  victory defeat" and "Consider only checking the screen when the audio q prompts it". The screen reader caught all three
  VICTORY! words within 0.5 s and had one real false read (gold gunfire sparks), now blocked (gold needs 30% ink and 6
  strokes; two reads must sit at the same height). Sound: in every clip the fight's sound cuts out 1.2 to 2.8 s before the
  word (8 to 17 dB, the biggest drop in each clip), which happens with music off. That cue (`quietCue`) makes the screen check
  look every 0.4 s for 6 s; otherwise it glances every 2.5 s (was every 1 s), so it still works with no game audio. The
  cue never ends a match alone. Loudness numbers from the clips are a test fixture; no audio is in the repo.
- [~] **Match end v4: defeats as tested as victories.** ([PR 33](https://github.com/cvree/LevelUp/pull/33)) cv (2026-12-24):
  "Defeat detection is less tested than wins ... a defeat is when the app matters most." No OW2 defeat footage could be
  downloaded, so the reader was run on real Overwatch 1 end screens (public test samples of an open-source tracker) and on
  the real DEFEAT word laid over cv's real OW2 gameplay (3 sizes, dimmed or not, blurred or not, 1/2/10 reads a second).
  Fixed: a glowing 1080p DEFEAT was missed (red gets a second read with only its bright part as ink); the gold "NEXT MATCH"
  line after a defeat read as a win (the word must stand 5% of the screen; the real one is 11-13%); red trees on Kings Row
  read as red (red needs contrast, measured by its brightest channel). Real-size defeats: 72 of 72 runs counted once.
  Real OW2 defeats are still wanted.
- [~] **Match end v5: no silent misses.** ([PR 46](https://github.com/cvree/LevelUp/pull/46)) cv (2026-12-25): "UTTERLY NEED to fix any failure of detection."
  Three gaps in the path around the reader, fixed: (1) when the end sound or Ctrl+Alt+M came a moment before the word, the
  screen was blocked for 3 min, so the result stayed unknown and "after every loss" never rang for that defeat; now the
  screen looks closely for 15 s and fills the result in. (2) After one match was read, a later match the screen missed
  never counted, even when you closed the game; now play counts again 10 min after a counted end, so closing the game
  counts it. (3) If screen capture only sees black (exclusive full screen on some PCs), LevelUp says so once, with the fix
  (Borderless Windowed) or the hotkey. The glance is every 2 s (was 2.5 s): the word is up about 3.6 s.
- [ ] `needs-cv` **Tune match end on real games:** record a few more Overwatch 2 / Marvel Rivals match endings (three victories received 12-23; still need defeats, and one with music off,
  the last ~20 s each, OBS or Win+Alt+R) and drop them in the project files; the agent runs the check script and tunes.
- [~] **Rank-linked goals: "Gym rat to Grandmaster" (Overwatch).** ([PR 16](https://github.com/cvree/LevelUp/pull/16)) cv (2026-12-18): "is it okay to just
  do overwatch ranks for the rank linked goals". A season track with one rung per Overwatch tier (Bronze to Champion). Your
  real rank climbs one lane, camera-counted season reps climb the other, and the rung's gear (sweatbands, chain, kicks, pads,
  visor, gauntlets, cape, crown, belt) goes on the fighter only when both reach it. Rank is typed in, or read from your own
  public career profile on overwatch.blizzard.com (opt-in, that host only, BattleTag in the address is all it sends; never
  touches the game). Every reading says where it came from. The profile's season number starts a new track by itself.
  `needs-cv`: check the profile read against cv's real (public) BattleTag.
- [~] **Gym rank: the full rank system.** ([PR 18](https://github.com/cvree/LevelUp/pull/18)) cv (2026-12-19): "WORK on implementing the utter rank system. Make the site and
  app utterly fun." LevelUp's own ranked ladder on the Overwatch tiers, Bronze 5 to Champion 1, 100 SR a division
  (`packages/session/src/gym-rank.ts`, replayed from history, nothing stored). Every ready check is a ranked match: a full set
  wins SR (+ full focus, win streak, extra reps, the daily quota, and "tilt into gains" after a lost match), under half the set
  or an early end loses it, a missed day costs 25 (a streak freeze covers it), an override plays unranked. Five placements count
  double, then a "Placed" takeover; a new division gets "Rank up". Demotion protection stops the first drop at the line and a win
  recharges it. Ready shows the SR counting up with the reasons on chips; Home has the emblem; the season screen sets your gym rank
  against your Overwatch rank ("Overwatch says Diamond 4. The gym says Gold 2."). Stream widget (RANK UP / PLACED alerts),
  Discord status and the landing page show it too. Next: a soft reset each Overwatch season, and ranks between friends (Phase 2 leagues).
- [ ] `needs-cv` Tune the screen check against cv's real Victory/Defeat screens (a missed end logs the numbers it saw
  when you press Ctrl+Alt+M, never the picture).
- [ ] `needs-cv` Check each game honours the file: VALORANT settings may sync from Riot's cloud, Overwatch may
  rewrite the file on exit. Drop any game that ignores it.
- [ ] `needs-cv` Test on cv's GPU with each game.

## Phase 4: Twitch

- [~] **Twitch sign-in.** ([PR 1](https://github.com/cvree/LevelUp/pull/1)) Device-code OAuth against id.twitch.tv only, read-only scopes (redemptions, chat), token encrypted via `safeStorage`, never sent to the renderer; sign out revokes and deletes. Client ID built in (`TWITCH_CLIENT_ID` in `src/main/twitch.ts`). (M)
- [~] **Viewer challenges, slice 1: rules.** ([PR 1](https://github.com/cvree/LevelUp/pull/1)) Pure queue logic in `packages/session/src/challenges.ts`:
  `!pushups N` parsing, per-viewer and global cooldowns, per-challenge and per-stream rep caps (trimmed, not
  refused), queue size, allowed exercises, pause-all, friendly chat replies. Off by default. (S)
- [~] **Viewer challenges, slice 2: EventSub.** ([PR 1](https://github.com/cvree/LevelUp/pull/1)) WebSocket to Twitch EventSub
  (chat messages, channel-point redemptions) using the sign-in token, feeding slice 1. Connects only while signed in
  AND switched on; read-only, never posts. Settings for pause, allowed exercises, caps, skip and "new stream". (M)
- [~] **Viewer challenges, slice 3: on screen.** ([PR 2](https://github.com/cvree/LevelUp/pull/2)) Queue in the Lobby ("cvfan challenged you: 20 push-ups"),
  the head becomes the next Move set, and the stream widget shows the queue and who's up. (M)
- [~] `needs-cv` Register the Twitch application (done: "LevelUp Unlock", public client, built in) and test on a real stream.

## Phase 5: Every camera, plus a phone view

- [ ] **Frame-source layer.** One interface for webcam, phone stream, MJPEG URL and test video. (M)
- [ ] **Device placement guides.** Desktop webcam vs laptop on the floor vs phone, per exercise. (M)
- [x] **Phone pairing spike.** Local HTTPS + WebRTC with a self-made certificate: done as part of the phone camera.
  A certificate can't be pinned from a web page, so the phone shows a one-time "not private" warning; the secret
  pairing path is what keeps other devices out.
- [~] **Phone view, slice 1: watch on your home Wi-Fi.** ([PR 17](https://github.com/cvree/LevelUp/pull/17)) Settings → Phone shows a QR code;
  the phone opens a live page (phase, reps, quota, streak, level, fighter) and can be added to the iPhone Home Screen.
  Plain HTTP on the LAN, private addresses only, secret 192-bit pairing path, new code unpairs, text only. Chosen over
  paid app builders (Kloh, $99/month) and an Apple developer account (cv, 2026-12-19: "free iPhone companion is ideal").
- [ ] **Phone view, slice 2:** start/pause from the phone, and push reminders (needs HTTPS: see the spike above).
- [x] **Phone as a camera.** ([PR 20](https://github.com/cvree/LevelUp/pull/20), merged) Camera setup, "Use your phone as a camera", shows a QR code. The phone opens a page
  in Safari/Chrome (no app), taps Start camera, and streams to the PC over WebRTC on the home network; LevelUp switches to it
  and back to the webcam when it stops. HTTPS on port 47822 with a self-made certificate (node:crypto, no new dependency),
  same pairing code as the phone view. cv, 2026-12-20: "a way to use phone no app? scan qr code? phone and pc on same wifi?"
- [~] **Phone camera: portrait/landscape and clear instructions.** ([PR 21](https://github.com/cvree/LevelUp/pull/21)) The picture follows the phone when it turns
  and LevelUp follows the new shape; with rotation lock on, "Turn picture" turns it in 90° steps on the phone; a tall picture
  gets a hint. Step-by-step help on the phone page, the QR sheet ("Not connecting?") and docs/PHONE-CAMERA.md.
  cv, 2026-12-20: "have clear instructions for phone usage. auto rotate for horizontal vertical?"
- [~] **Phone camera: auto-upright and first-class.** ([PR 22](https://github.com/cvree/LevelUp/pull/22)) The phone's motion sensor keeps the picture upright
  all the time, rotation lock on or off ("Turn picture" adds quarter turns on top); the phone preview shows what
  the PC gets; a phone lying flat says so; the screen rests dark while streaming. "Phone camera (Wi-Fi)" is always
  in the camera list, P opens it from any camera screen, and the no-camera card offers it. cv, 2026-12-21: "THE WIFI
  SYNC WORKS WELL ... it should be listed as a camera option ... auto rotate the camera to fix the user orientation.
  ensure it constantly does this."
- [ ] `needs-cv` Test on cv's phone.

## Phase 6: Arduino

- [ ] **ESP32-CAM firmware** in `hardware/esp32-cam/`, streaming MJPEG on Wi-Fi. (M)
- [ ] **ESP32-CAM source** through the frame-source layer. (M)
- [ ] **Ready-check LED strip and button** over USB serial, sketch in `hardware/ready-light/`. (M)
- [ ] `needs-cv` Flash and test on real hardware.

## Phase 7: Ship it properly

- [~] **Security and safety check.** ([PR 40](https://github.com/cvree/LevelUp/pull/40)) cv (2026-12-24): "Check the security and safety. Improve". Delete everything now
  deletes everything; the FPS lock gives your frame rate back when switched off mid-game and on uninstall; the phone camera
  has its own pairing code; the privacy policy matches the app; Electron is current; the release job that runs third-party
  code no longer holds the Store secrets or write access; a health note sits in setup and Settings.
- [ ] `needs-cv` **Account safety**: two-factor sign-in on GitHub, branch protection on `main`, Dependabot alerts. The unsigned
  installer's updates are only as safe as the GitHub account.
- [ ] `needs-cv` **Register LevelUp with Riot** (developer.riotgames.com): Riot asks every VALORANT product to register.
- Don't build an FPS lock for Marvel Rivals. Its rules forbid editing the graphics `.ini` files, so players could be banned.

- [~] **Microsoft Store package (free signing, no SmartScreen).** ([PR 13](https://github.com/cvree/LevelUp/pull/13)) cv (2026-12-18): "i don't want to pay $10 a month ...
  yes go through microsoft store then". The Store signs and updates it. `scripts/store-package.mjs` builds an x64 + arm64
  bundle (`LevelUp-Store.msixupload`) in every release once the Partner Center identity is in repository variables, and
  skips cleanly until then; CI installs a test-identity build on Windows and starts it. Inside the Store copy LevelUp's
  updater is off and start-with-Windows is a manifest startup task (in the tray). Privacy policy in `docs/PRIVACY.md`,
  steps and listing copy in `docs/STORE.md`. The GitHub installer stays unsigned.
- [~] **Store-ready without cv's accounts.** ([PR 32](https://github.com/cvree/LevelUp/pull/32)) cv (2026-12-24): "Getting friends to install it is hard. The installer
  isn't signed". CI runs Microsoft's certification kit (WACK) on the Store package every push; the Partner Center identity
  and Store ID live in `build/store-identity.json` (public values) instead of repository variables; `docs/STORE.md` has a
  paste-ready submission kit. Re-checked 2026-12-24: the Store is still the only $0 route with no warning (Artifact
  Signing $9.99/month and still builds reputation; unsigned reputation resets every version).
- [~] **Store kit matches the finished app.** ([PR 39](https://github.com/cvree/LevelUp/pull/39)) cv (2026-12-24): "Give me all steps to get on Microsoft App Store".
  Certification notes describe the six-step first run, hidden start, tray and quit hold; description, features and
  system requirements cover game-only alarms and the camera need (Store policy 10.1.1). The Store copy now honours
  "Only when I open it" at sign-in (Store policy 10.2.8: consent for startup), and Windows shutdown or a Store update
  closes LevelUp instead of hiding it in the tray.
  Follow-up ([PR 45](https://github.com/cvree/LevelUp/pull/45)): certification notes point at the new Settings tabs (App and data → Diagnostics) and "Other ways
  to start"; Store screenshots retaken after the focus timer was removed.
- [ ] `needs-cv` **Store account and first submission** (`docs/STORE.md`, three sittings): register (free, ID + selfie),
  reserve the name, paste the Product identity page to Claude; then run Release, upload, paste the kit, submit. Then check
  on a real PC: starts in the tray at sign-in, camera prompt.
- [~] **One-click release and auto-update.** ([PR 12](https://github.com/cvree/LevelUp/pull/12)) cv (2026-12-18): "one click release with auto update ... utterly make
  the program so simple and easy to use." Actions → Release → Run workflow picks the next version, tests, builds both installers
  and publishes them with `latest.yml` / `arm64.yml`. Auto-update is on by default (cv chose it 2026-12-18; switch in Settings → Updates):
  it checks GitHub Releases every few hours, downloads in the background and installs at a quiet moment (in the tray, no ready check, game or alarm)
  or on Restart now. Its own session may reach only github.com and GitHub's download hosts.
- [ ] macOS build.
- [ ] New exercises: plank (timed), jumping jacks, burpees (each separate, Beta first).
- [ ] More game presets.
