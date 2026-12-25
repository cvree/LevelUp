# CLAUDE.md

How to work on this repo. Read this, `docs/TASTE.md` and `docs/ROADMAP.md` before changing anything.

## What this is

**LevelUp** (being renamed from Ready Up) is a Windows desktop app that turns exercise into a
**ready check** before gaming: **Move** (camera-counted reps) → **Play**
(launch your game). The owner wants it to become their dream project: extremely tasteful, fun to use,
connected (phone, Discord, Twitch, Arduino) without giving up privacy.

`docs/PLAN.md` is the original build plan and the source of truth for decisions already made.
`docs/ROADMAP.md` is what happens next. `docs/TASTE.md` is how it should feel.

## Product principles (non-negotiable)

1. The next action is always the biggest thing on screen, reachable with Enter.
2. Encourage, never scold. Feedback says what to change next.
3. Every rep that doesn't count gets a reason.
4. Quiet until set time, energy during move, one brief moment at the end. There is no study or focus timer (cv, 2026-12-24:
   "this focus stuff has to go"); old study time stays readable in history.
5. Honest records: only the camera counts reps. There is no way to type, nudge or override a count (cv, 2026-12-21:
   "self input not allowed"); the only way past Move without the camera is "Skip this set", which claims 0 reps,
   costs gym SR, and leaves the set owed after the next game. Corrections and overrides saved by older versions stay in history, shown apart, and count for
   nothing. XP, ranks and the fighter follow the same rule. One rep is one count: guard against double counts first.
6. **Local by default.** No network at runtime unless the user switches an integration on. Each integration
   says exactly what it sends, talks only to the hosts it names, and lives in the main process behind typed IPC.
   Video never leaves the user's network and is never written to disk, with one exception below. Twitch/Discord only ever receive text.
   Highlight videos (cv, 2026-12-25: "auto record ... turn off or on") may film the last reps of a set, only while the user has
   switched them on: off by default, a visible Filming mark, no sound, encrypted clips deleted once used, never uploaded.
   One owner-approved exception (2026-12-18): auto-update is on by default. It talks only to GitHub Releases,
   sends nothing about the user, and is switched off in Settings → Updates.

## Code conventions

- Strict TypeScript everywhere. No `any` in `packages/`.
- `packages/*` are pure: no Electron, Node built-ins, DOM or React (enforced by ESLint and `test/boundaries.test.ts`).
- Renderer never imports `src/main`. All cross-process traffic goes through `src/preload` and the channels in
  `src/shared/channels.ts`, validated with zod.
- Electron hardening stays: `contextIsolation`, `sandbox`, no `nodeIntegration`, strict CSP with no remote
  origins, navigation and new windows blocked. Don't loosen it to make a feature easier; route through main.
- Storage is versioned JSON with atomic writes and zod schemas. A schema change needs a migration and a test.
- Design tokens live in `src/renderer/src/styles/tokens.css`. Use tokens, not raw colors or font stacks.
- Every new user-facing state needs copy, a keyboard path, and a reduced-motion version.
- Don't commit video, images of people, or pose data (`scripts/check-repo.mjs` fails the build).

## Commands

| Command | Use |
|---|---|
| `npm ci` | Install |
| `npm run typecheck` | Strict types (all four tsconfigs) |
| `npm run lint` | ESLint incl. pure-package boundary |
| `npm test` | Repo media check + Vitest unit and synthetic tests |
| `npm run build` | Production build (fetches pose assets first) |
| `npm run test:e2e:linux` | Build, then Playwright drives the real Electron app under xvfb with a fake camera |

## Definition of done for a change

1. `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass. Run `npm run test:e2e:linux`
   when the change touches a screen, the camera, storage, IPC or security.
2. New logic has unit tests; new flows have an end-to-end test.
3. Screens you changed: take before/after screenshots with Playwright (deviceScaleFactor 1), look at them
   yourself against `docs/TASTE.md`, and describe the visual change in the PR. Check both full and reduced
   motion. Don't commit the screenshots.
4. Copy is short, specific and kind (see `docs/TASTE.md`).
5. `docs/ROADMAP.md` is updated: item marked `[~]` (in review) with the PR link.

## Working as the improvement agent

- One roadmap item per PR. Aim for under ~400 changed lines; split bigger items.
- Branch from the latest `main` as `claude/<short-topic>`. Open a PR against `main`; never push to `main`,
  never merge, never tag or publish a release, never turn on a network feature by default.
- Only one open agent PR at a time. If one is already open and waiting on review, don't start another.
- Skip items tagged `needs-cv` (they need the owner's hands: real camera, hardware, accounts, releases).
- If checks fail twice on the same problem, stop and open a draft PR that explains what's stuck.
- When the owner's review states a lasting preference, add it to the **Taste log** in `docs/TASTE.md` in the
  same PR, in their words where possible.
- PR description: what changed and why in plain language, the visual changes, how it was tested, and what the owner
  should look at.

Note: `docs/PLAN.md` §0 #11 ("no pull requests") predates the agent workflow. The owner chose PR-based review
for the improvement agent in December 2026; that supersedes it.
