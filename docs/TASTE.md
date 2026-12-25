# Taste

How LevelUp should look, sound, move and read. The improvement agent reads this before every change.
Seeded from the approved "Ready Check" visual direction (`docs/design/visual-direction.html`). The owner's own
examples and every lasting review comment get added below; **their words win over anything seeded here.**

## The feel

- **A game lobby, not a productivity app.** It should feel like the moment before a match: focused, a little
  electric, confident. Never like a to-do list or a wellness app.
- **Stakes, with a grin.** You can lose levels, your fighter can go soft, and skipping your set costs you
  frames. The copy stays fun and cheeky, never cruel or shaming (cv, 16 Dec 2026).
- **Integrations first, app second.** Most of the time LevelUp lives in Streamlabs/OBS and Discord; the
  desktop app is the hub, not a place you have to hang out.
- **Featherweight.** Idle it should be invisible: under 1% CPU, the renderer under ~200 MB, and the pose model
  not loaded until a ready check starts (`e2e/idle-budget.spec.ts` enforces 5% CPU and 220 MB as hard limits;
  measured 16 Dec 2026: 0.4% CPU, 138 MB).
- **Quiet until it matters.** Silent until set time, energy during move, one brief, satisfying moment at the end.
- **Fun is in the details:** the count tick, the pulse on a clean rep, READY widening, light crossing the Launch
  button once. Juice should be short (under ~1 s), skippable, and never block input.

## Visual rules

**Final look (cv, 16 Dec 2026): "a classy mix of the street and neon arcade… mostly the neon. But for things
like advertisements and fun, an edgy street vibe is great."** This replaces the original Ready Check palette.

**App UI = Neon.** Look code `LU1 hue113 hype180 punch98 glow71 motion47 space110 round6 slant3 Tech Tinted Hype Grain`.
- Accent: acid green `hsl(113 98% 68%)`. Hype accent: cyan `hsl(180 100% 68%)`, **only** for hype moments
  (combo, XP gain, level-up, alerts).
- Base: dark green-tinted ink: `hsl(113 40% 6%)`, `hsl(113 32% 9%)`, `hsl(113 24% 14%)`.
- Type: Chakra Petch 700 uppercase for display, Instrument Sans for body, IBM Plex Mono for labels and numbers.
  All bundled (OFL), never loaded from the web.
- Strong glow; smooth, not frantic, motion; airy spacing; 6px corners; nearly level 3° slot slant; a faint
  grain texture.
- Signature: the ready-check bar, three slots. Text, numerals, icons, buttons and camera overlays stay level.
- One primary action per screen, and it's the biggest thing on it. No dashboards of widgets.
- Contrast at least WCAG AA. Focus rings follow the real rectangle.

**Marketing and fun moments = Street.** Graffiti display type (Sedgwick Ave Display), spray texture, an
aggressive slant. An accent layer only: the landing page, ads, share cards, Streamlabs/OBS alerts (like "Level
down"), Discord embeds. **Never on core app screens.**

## Motion and sound

- Completion moment ≤ 1.1 s full motion, ≤ 0.4 s reduced motion, identical information in both.
- Reduced motion follows Windows' setting and an in-app toggle. It is a designed version, not "animations off".
- During a set the count and corrections are spoken, on by default (V switches it off): two or three words, always the next
  thing to do. You can't read a screen from a push-up. Sound effects are on by default
  (cv, 24 Dec 2026), with one switch and one volume: deep whooshes, bright notes that climb with the set, one big finish. The set builds:
  every counted rep adds a layer, and the last one drops into the finish. Only counted reps build it, and nothing is random: the reward is always the rep. Sound may ring on after a moment, but it never holds up a key press.
  Nothing sounds over your game or while LevelUp is in the background, except the alarm and the set itself.

## Words

- Short, specific, second person. "Move the camera back about a step", not "Positioning suboptimal".
- Encourage, never scold: "Go a little lower", not "Rep failed".
- Honest: "camera-counted", "you marked it done". Never overclaim what the app knows.
- No exclamation-mark spam, no emoji in UI copy, no corporate filler ("Seamlessly…", "Unlock your potential").

## The owner's examples

_Not filled in yet. Paste here: apps, games, menus and sites they love or hate, with one line on why;
summaries of their taste from other chats; screenshots described in words._

- Love:
  - 2026-12-16 · _(Superseded the same day by the final look under Visual rules.)_ **Earlier pick: a mix of "Ready Check" and "Neon Arcade"** (picked in the look playground,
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
  - 2026-12-16 · cv, in their words: "if you don't do the stuff it caps your fps to 15-30. then sets it back to
    the original number. extremely lightweight program interaction. possible to run almost exclusively through
    streamlabs. discord etc. also have an app. but main focus on the integrations. make it cool and fun. cool
    graffiti. h&m. lose levels. auto quote count. compare with friends. compete and share"
    - Graffiti: a street/graffiti direction is being explored in the look playground; look code to follow.
    - "h&m": meaning not confirmed yet.
  - 2026-12-16 · cv confirmed "auto quote count" = an auto-counted daily quota, **Duolingo-style** for the user:
    streaks, a daily goal the camera counts by itself, cheeky nudges, streak saves. And: "track body photos if
    permission turned on. think BeReal style." BeReal sends everyone one prompt at a random time each day and
    gives two minutes to snap front and back cameras at once, unfiltered
    ([Wikipedia](https://en.wikipedia.org/wiki/BeReal)). For LevelUp: a random daily "flex check" prompt, a
    short window, an honest unposed progress photo. Off by default, local unless the user shares it.
- Hate:

## Taste log

Lasting preferences from PR reviews, newest first. Format: `YYYY-MM-DD · rule · (PR link)`.

- 2026-12-25 · Your own sets become something to watch: "YES auto record get a fun video at the end of week / month. turn off or on." It makes itself, and one switch controls it. · ([PR 49](https://github.com/cvree/LevelUp/pull/49))
- 2026-12-25 · Sound carries the reward: "utterly give the user maximum dopamine with the sfx and visual experience. the visual experience is relatively satisfying. audio is not." Hits are layered, build through the set and land with the picture. · ([PR 47](https://github.com/cvree/LevelUp/pull/47))
- 2026-12-24 · Sound is part of the fun: "the site needs some audio effects that are fun. and enhance the user experience. add to my joy. add to the fun." Only sounds LevelUp made itself ship with it; anyone can swap in their own files. · ([PR 43](https://github.com/cvree/LevelUp/pull/43))
- 2026-12-24 · No study or focus timer: "this focus stuff has to go. terrible. not intuitive." Home is about sets and games. And one clear choice
  per setup step: "make the only when i open it option more hidden". · ([PR 44](https://github.com/cvree/LevelUp/pull/44))
- 2026-12-24 · First-time users get "utterly onboarded": every setup step has its own demo, "extremely short ... 2-8 seconds max each", paired with
  one plain instruction and the user's choices. "Super easy to follow." · ([PR 38](https://github.com/cvree/LevelUp/pull/38))
- 2026-12-24 · No game open, no alarm: "If a game is not opened do not run the alarm by default. If opened let's get timers going on the user setup." LevelUp is something you "forget" until you play. · ([PR 37](https://github.com/cvree/LevelUp/pull/37))
- 2026-12-24 · LevelUp is something you forget about: "Launch on startup but be hidden, I don't want to see it on startup, I want to forget. Still show in the hidden bar." No window unless you open it or a set is due, and it goes back to the tray afterwards. Quitting is "a little harder" even with no game open (replaces the 2026-12-21 "it just closes"). · ([PR 36](https://github.com/cvree/LevelUp/pull/36))
- 2026-12-23 · The website should be "undeniably good, usable, interesting, powerful": something you play, running the app's own code. · ([PR 31](https://github.com/cvree/LevelUp/pull/31))
- 2026-12-23 · Design for the Overwatch player with a PC and a phone who says "fk it might as well do them", and the streamer "held accountable
  by chat". Cut every step between the match and the set, and give "utter dopamine" while staying "tasteful, elegant & classy" and "utterly cool". Every rep
  is real: reward good reps in a row, never speed. · ([PR 30](https://github.com/cvree/LevelUp/pull/30))
- 2026-12-21 · Honest and tracked beats convenient: "the site needs people to be honest and tracked. it is 100% required. self input not allowed." Nothing the user types may shrink a set (owning a loss to take more reps is fine). While a game is open LevelUp should be harder to close; with no game open, "ok fair", it just closes. · ([PR 23](https://github.com/cvree/LevelUp/pull/23))
- 2026-12-21 · Camera-only counting: "remove any ability to override. the site needs people to be honest and tracked. it is
  100% required. self input not allowed." Reps must be "good high quality reps", and double counts matter more than a missed
  rep: "care more for counting double reps. have systems to prevent." The bones should be steady, not "disruptive and buggy
  to follow". · ([PR 24](https://github.com/cvree/LevelUp/pull/24))

- 2026-12-18 · Decay is a feature, not a punishment: "DEFINITELY ADD DECAY. THAT IS SO FUN AND COOL." Make the loss visible
  and dramatic, and always show the way back. Losses cost more reps than wins: "Tilt turns into gains, and that's the hook
  people will share." · ([PR 15](https://github.com/cvree/LevelUp/pull/15))
- 2026-12-18 · No subscriptions to ship LevelUp: "i don't want to pay $10 a month". Prefer free routes (the Microsoft Store signs it). · ([PR 13](https://github.com/cvree/LevelUp/pull/13))
- 2026-12-18 · "Utterly make the program so simple and easy to use." Shipping and updating must need no GitHub sign-in, no unzipping and no steps: one click to release, and installed copies update themselves at a quiet moment. Auto-update is on by default, not asked: cv picked "On by default, switch in Settings" over asking once. · ([PR 12](https://github.com/cvree/LevelUp/pull/12))
- 2026-12-17 · The flex check is not a surprise: "it should be randomly after or before" the reps, and it asks for specific shots, "like a face check bicep check". Destructive bulk actions are "slightly harder": tucked away and confirmed by typing, but still accessible. Single deletes stay easy. · ([PR 9](https://github.com/cvree/LevelUp/pull/9))
- 2026-12-17 · Nothing in the Move flow may need a mouse or keyboard once you're in position: "you need to be in a pushup position to hit the im set... terribly unpractical." Setup must never be stricter than the counter. · (PR 7)
- 2026-12-17 · The fighter starts as "a simple stick figure" and gains muscle "in the spots", incrementally, as you do more. · (PR 7)
