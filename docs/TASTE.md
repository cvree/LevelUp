# Taste

How LevelUp should look, sound, move and read. The improvement agent reads this before every change.
Seeded from the approved "Ready Check" visual direction (`docs/design/visual-direction.html`). The owner's own
examples and every lasting review comment get added below; **their words win over anything seeded here.**

## The feel

- **A game lobby, not a productivity app.** It should feel like the moment before a match: focused, a little
  electric, confident. Never like a to-do list or a wellness app.
- **Earned, not nagged.** The app celebrates what you did; it never guilt-trips what you didn't.
- **Quiet until it matters.** Calm during focus, energy during move, one brief, satisfying moment at the end.
- **Fun is in the details:** the count tick, the pulse on a clean rep, READY widening, light crossing the Launch
  button once. Juice should be short (under ~1 s), skippable, and never block input.

## Visual rules

- Dark theme. Palette: ink, slate, paper text; one tint per phase: moonlight (Focus) → ember (Move) → gold (Play).
  Neon magenta is reserved for hype moments (see the owner's examples).
- Type: Anybody (display, uses the width axis for drama), Instrument Sans (UI), IBM Plex Mono (Diagnostics only).
- Signature: the ready-check bar, three slots. Only slot *edges* slant; text, numerals, icons, buttons and camera
  overlays stay level.
- One primary action per screen, and it's the biggest thing on it. Generous space; no dashboards of widgets.
- Contrast at least WCAG AA. Focus rings follow the real rectangle.

## Motion and sound

- Completion moment ≤ 1.1 s full motion, ≤ 0.4 s reduced motion, identical information in both.
- Reduced motion follows Windows' setting and an in-app toggle. It is a designed version, not "animations off".
- Sound off by default. When on: crisp, short, musical; never alarm-like.

## Words

- Short, specific, second person. "Move the camera back about a step", not "Positioning suboptimal".
- Encourage, never scold: "Go a little lower", not "Rep failed".
- Honest: "camera-counted", "you marked it done". Never overclaim what the app knows.
- No exclamation-mark spam, no emoji in UI copy, no corporate filler ("Seamlessly…", "Unlock your potential").

## The owner's examples

_Not filled in yet. Paste here: apps, games, menus and sites they love or hate, with one line on why;
summaries of their taste from other chats; screenshots described in words._

- Love:
  - 2026-12-16 · **The chosen look: a mix of "Ready Check" and "Neon Arcade"** (picked in the look playground,
    https://claude.ai/artifact/CFp761nssJUS3EN4iqQ77r). Look code: `LU1 hue42 punch90 glow70 motion70 space95
    round11 slant15 Wide Ink Hype Scanlines`.
    - Gold (hue 42) stays the brand accent on the ink base, with Anybody Wide display type.
    - Neon magenta (`hsl(312 100% 68%)`) is a second accent, used **only for hype moments**: combo chips, XP gains,
      level-ups and stream overlay alerts.
    - Glow is strong and visible, motion is punchy, slot slant about 15°, corners about 11px.
    - A faint scanline texture goes only on camera and overlay surfaces.
  - cv: "stick figure and real camera view is perfect." A glowing pose skeleton drawn over the live camera feed,
    with a giant pulsing count, is the signature of the Move screen.
  - cv wants a fighter avatar that "slowly develops more muscles based on what you do over time".
- Hate:

## Taste log

Lasting preferences from PR reviews, newest first. Format: `YYYY-MM-DD · rule · (PR link)`.

_Empty so far._
