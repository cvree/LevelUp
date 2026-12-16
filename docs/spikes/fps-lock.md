# Spike: FPS lock ("skip your set, lose your frames")

Status: design, December 2026. Decide with cv before building. Owner wording: "If you don't do the stuff it caps
your FPS to 15-30. Then sets it back to the original number."

## What the user sees

1. Opt-in per game, in Games: "Lag me if I skip my set" with a plain warning: LevelUp changes your graphics
   driver's frame limit for this game only, and puts it back when you finish your set, quit LevelUp, or restart.
2. If you launch a locked game without a finished ready check (from LevelUp, or LevelUp sees the game's process
   start), LevelUp applies a cap (default 20 FPS, choice 15–30) and says so with one notification:
   "Overwatch 2 is capped at 20 FPS until you do your 10 push-ups."
3. Do the set (the app jumps straight to Move): the original limit comes back within a second, and the stream
   widget shows the unlock.
4. Nothing ever touches game files or game memory, so anti-cheat has nothing to see. Only driver or limiter
   settings that the user could change by hand in the vendor's own control panel.

## Routes, in order of preference

| Route | How | Scope | Needs | Notes |
|---|---|---|---|---|
| NVIDIA driver profile | NVAPI DRS: find or create the app's profile, set `FRL_FPS_ID` (`0x10835002`, "Frame Rate Limiter") to the cap, `NvAPI_DRS_SaveSettings` | Per game (exe) | NVIDIA GPU, admin not required for DRS on most systems (verify) | Most games pick up a profile change on next launch; some apply it live. Spike must measure which. Read and store the previous value (or "not set") first. |
| AMD Radeon Chill | ADLX `IADLX3DChill` (`SetEnabled`, `SetMinFPS`, `SetMaxFPS`, `GetFPSRange`) | Per GPU (global) in ADLX, not per game: verify | AMD GPU, Adrenalin | Global scope means the cap must be removed whenever the game isn't running. Chill min/max range may not reach 15; read `GetFPSRange`. |
| RTSS profile | RivaTuner Statistics Server per-app profile `FramerateLimit` (as the MIT/unknown-license `rtss-cli` tool does via RTSS's hooks) | Per game | RTSS installed and running (often elevated) | Works on every vendor and applies live. Only used if the user already has RTSS. |
| Fallback | No route found | — | — | Say so honestly: "Your GPU doesn't let LevelUp cap frames. The ready check still works." |

All of it lives in the main process behind one typed IPC channel, in a small native helper (`fps-lock.exe`,
C++, signed with the app) so Node never loads vendor DLLs directly. The helper takes one JSON command on stdin
(`read`, `apply`, `restore`) and answers on stdout. It has no network access.

## Never stuck at 20 FPS: the restore journal

The dangerous failure is leaving someone's game capped after a crash. So:

1. Before applying, write `fps-lock-journal.json` (atomic) with the route, the exe, the original value and
   `appliedAt`. Only then apply.
2. Restore on: set finished, game exit, LevelUp quit (`before-quit`), Windows shutdown/logoff
   (`powerMonitor` `shutdown`), and **at every LevelUp start** if a journal exists.
3. After a successful restore, verify by reading the value back, then delete the journal.
4. A hard safety net: if the journal is older than 12 hours, restore without asking.
5. Settings has "Restore my frame limits now" which replays the journal.
6. Built already: the pure part (what to restore, when a journal is stale, how to merge two games' journals) is in
   `packages/session/src/fps-lock.ts` with unit tests; the helper only does `read` / `apply` / `restore`.

## Detecting "skipped"

- Launched from LevelUp's Launch button: you finished, no cap.
- Launched any other way (Steam, desktop): main watches for the game's exe (WMI process start events, or a
  2 s poll of the process list only while a locked game exists and no ready check is done today). If today's
  ready check isn't done, cap.
- "Not now" on the Ready screen is not a skip; skipping is starting the game without the set.

## Open questions for cv

1. Default cap: 20 FPS? (Range 15–30.)
2. Should a partial set lift the cap proportionally (5/10 reps → 25 FPS) or only a full set?
3. One free skip per week (like a streak freeze)?
4. Which games and GPU do you play on? The first route gets tested on your machine (`needs-cv`).

## Done when (for the build items that follow)

- Unit tests for the journal logic; an e2e with a fake helper proving restore after a simulated crash.
- Tested by cv on a real GPU with each game they lock.
- No change to the strict CSP, sandbox or IPC rules; the helper is the only new binary and it's documented in
  the README and THIRD_PARTY_NOTICES.
