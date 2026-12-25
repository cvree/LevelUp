# How LevelUp is built

LevelUp counts exercise reps through a webcam and turns them into a game. The hard part is being right: a count people
don't trust is worse than no count. This page covers the decisions that came out of that, where to find them in the
code, and what is still weak.

[Try the counter in your browser](https://cvree.github.io/LevelUp/try/) to see most of this page working.

## The shape of it

```
 webcam or phone
       │ video frames (memory only)
       ▼
 pose worker ── MediaPipe, WebAssembly or GPU, off the UI thread
       │ 33 body points per frame
       ▼
 PoseStabilizer ── drops movement a body can't make
       │
       ▼
 RepCounter ── one joint angle, position checks, a state machine
       │ counted / rejected + reason
       ▼
 session ── XP, rank, fighter ──► screens, stream widget, Discord, phone
```

Everything from the stabilizer down lives in `packages/`: plain TypeScript with no Electron, Node, DOM or React. ESLint,
a compiler config without those types, and [a test](../test/boundaries.test.ts) all enforce it. That boundary pays off
twice. The counting logic is tested without a camera, and the website runs the same code as the desktop app. The
[home page](https://cvree.github.io/LevelUp/) uses it for the push-ups at the top, the ranks and the fighter, and shows the real stream widget.

## Counting one rep once

A first attempt at a rep counter is ten lines: bend past 100°, straighten past 142°, add one. It breaks in ways you can
[watch](https://cvree.github.io/LevelUp/try/):

| Problem | What happens | What LevelUp does |
|---|---|---|
| The model glitches and throws an elbow across the picture | A fake "top" in the middle of a rep, so it counts twice | Holds any joint that moves faster than 14 torso lengths a second, for up to 3 frames ([`stabilize.ts`](../packages/exercise/src/stabilize.ts)) |
| One noisy frame crosses a line | A false top or bottom | A line must hold for 2 frames in a row ([`counter.ts`](../packages/exercise/src/counter.ts)) |
| Standing arm curls have push-up elbow angles | Counts reps nobody did | Checks body line, incline and knees before anything can count |
| From the front, an elbow bending toward the camera looks almost straight | Full reps look like half ones | Combines the joint in the picture, the joint in the model's 3D pose and how far your body dropped ([`lift.ts`](../packages/exercise/src/lift.ts)) |
| Knee push-ups move the elbow the same way | Counts them as full push-ups | Checks the knees in 3D and offers to switch exercise |
| Somebody on the couch behind you | Counts their body, not yours | Finds the person in position, then hides everyone else from the model ([`person-lock.ts`](../packages/exercise/src/person-lock.ts)) |
| A fast rep looks like a joint jumping | Real reps are thrown away | A joint held back gets as much room as the time it was held ([`stabilize.ts`](../packages/exercise/src/stabilize.ts)) |
| One hand lifts in a plank | Looks like that arm did a push-up | When the far arm is clearly seen, it has to bend too |
| Tracking drops out mid-rep | Two halves join into a rep | The rep is voided, and you're told why |

Speed is measured in torso lengths rather than pixels, so the limit is the same whether you're near the camera or far
from it. Your full height is learned only in position with nearly straight joints, so pumping half reps teaches it nothing.

Every attempt that doesn't count carries a reason code, and each reason has a sentence about what to do next. "Go a
little lower. Your elbows reached 120°; aim for 100° or less" is a feature. A silent miss is a bug.

## Testing a camera app without a camera

Real footage of people doesn't belong in a public repository, and [a check](../scripts/check-repo.mjs) fails the build
if any appears. So [`packages/sim`](../packages/sim/src) generates movement instead: a jointed body, projected to the
same 33 points the pose model returns, with noise, hidden limbs, dropouts, swapped sides and teleporting joints. Seeds
make every run repeatable.

Simulated bodies aren't real ones, though. In December 2026 the counting rules were re-measured on 130 clips of real people
with known rep counts, from public research datasets. Full details and before-and-after numbers are in
[PR 29](https://github.com/cvree/LevelUp/pull/29). The clips themselves stay out of the repository.

- **Unit tests** feed those scenarios to the counter and check the exact count and the exact reasons.
- **End-to-end tests** drive the real Electron app with Playwright: first run, a full ready check by keyboard alone,
  crash recovery, camera failures, and an accessibility audit of each screen.
- **CI** runs them on Linux and Windows for every push, then builds the installers.

Dataset labels say a rep happened, not that it was a full one, so 65 more clips were labelled rep by rep: full, half or
can't tell. Of the full push-ups facing the camera, 95 of 117 count (7 of the rest are knee push-ups, a separate exercise),
and none of the 16 half ones do. Sit-ups seen from the front or an angle are still the weak spot
([PR 35](https://github.com/cvree/LevelUp/pull/35)).

The clips cover some bodies, rooms and cameras, not all of them, and the counting rules were tuned on the same clips. A
fresh set of footage would be the fairer test.

## Privacy as something you can test

"Your video stays on your PC" is easy to write, so the build checks it:

- [One test](../e2e/offline-pipeline.spec.ts) records Chromium's network log across every process while the camera runs,
  and fails on any remote address.
- [Another](../e2e/privacy-export.spec.ts) searches the app's data folder after a session for anything that looks like
  a picture or a video.
- Highlight videos are the one feature that films, and only when switched on. [Its test](../e2e/highlights.spec.ts) checks
  that the clips on disk are encrypted; the same privacy test above fails if anything is filmed while it's off.
- The interface is sandboxed, with context isolation and a content security policy that names no remote origin.
  Integrations live in the main process, behind typed messages validated with zod.
- The pose model and runtime ship with the app and are checked against [pinned hashes](../assets.lock.json).

Using a phone as the camera was the hardest case. Browsers only allow camera access over HTTPS, and a home PC has no
certificate. LevelUp [makes its own](../src/main/phone-cert.ts) with `node:crypto`, pairs through a QR code, and
connects phone to PC over WebRTC with no outside servers, so the video can't leave the home network. The cost is a
one-time browser warning on the phone.

## Knowing when a match ends

An alarm in the middle of a match would get the app uninstalled, and Overwatch 2 offers no local way to ask. LevelUp
glances at a small in-memory picture of the screen every 2.5 seconds and looks for the
[result word](../packages/session/src/match-screen.ts): gold or red, centred, made of letter-like strokes, seen more
than once. It has to tell VICTORY from sunlit wood and DEFEAT from a row of health bars. It runs with no machine
learning model and never reads the game's memory.

Sound tells it when to look harder. Overwatch's fight noise drops away just before the word appears, so
[that drop](../packages/session/src/match-sound.ts) speeds the glances up to one every 0.4 seconds for six seconds. The
drop alone never ends a match. The sound rule is tested against loudness numbers taken from real victory clips. Real
defeat clips haven't been tested yet.

## Staying light

LevelUp sits in the tray while you play, so it has a budget. [A test](../e2e/idle-budget.spec.ts) fails if the idle app
uses more than 5% CPU, if its window passes 220 MB, or if the pose model is loaded before a ready check needs it.

## What's still weak

As of December 2026:

- Facing the camera, squats count well, but only about a quarter of the push-ups in our real clips did. Many of those are
  very fast sets with half lockouts. From the side it's about two thirds, and most misses we looked at are too shallow.
- Sit-ups need a side view. Filmed at an angle, few count.
- Sit-ups are marked Beta.
- The installer isn't code-signed, so Windows warns before running it. [The download page](https://cvree.github.io/LevelUp/get/)
  shows what to press. PCs that only run signed apps can't install it yet.
- Someone holding your feet, or exercising right beside you, can still take over the tracking.

## How it was made

LevelUp is built with AI coding agents working to written rules. [CLAUDE.md](../CLAUDE.md) holds the product principles
and the definition of done, [TASTE.md](TASTE.md) records design decisions as they're made, and
[ROADMAP.md](ROADMAP.md) is the queue. The owner sets direction, tests on real hardware and decides what merges. Every
change goes through a pull request with the full test run.
