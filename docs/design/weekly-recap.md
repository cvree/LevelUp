# Weekly recap clip

A 10-second vertical video of your week, made on your PC in one key press, ready for TikTok, YouTube Shorts and
Reels. cv (18 Dec 2026): "an auto-made video of your fighter's growth plus your stats ... free marketing every week.
make the video shorter 10 seconds. make plans to make it fun."

## Why 10 seconds works

Short clips get watched to the end and replayed, and the replay is what the feeds reward. So the clip is built to
loop: the last frame is the first frame, and the music is exactly five bars at 120 BPM, so the loop lands on the
downbeat and most people won't notice where it restarts.

## The five beats

| Time | Scene | What you see | What you hear |
|---|---|---|---|
| 0.0–1.5 s | **Hook** | The hook line up top ("I can't open my game until I do this."), then the week's camera-counted reps count up from 0 and slam at 1.0 s. | Hi-hats and fast ticks, **no kick**: tension. Impact on the slam. |
| 1.5–4.5 s | **Glow-up** | Last week's fighter on the left, labelled BEFORE. At 3.0 s it flashes and becomes this week's fighter, labelled NOW, with "LV 4 → LV 6". Each new body part pops in as a chip ("NEW: FOREARMS"). | The beat drops. A riser builds into the change, a sparkle per new part. |
| 4.5–7.5 s | **Stats** | Seven day bars rise one after another (quota days glow), then three stat cards slam in on the beat: quota days, focus time, and wins-losses or streak. | A tick per bar, an impact per card. |
| 7.5–9.0 s | **Verdict** | A spray-painted Street tag sprays on left to right: PERFECT WEEK, LEVEL UP, COMEBACK, LOCKED IN, DAY ONE, WENT SOFT or REST WEEK. One line under it. | Spray-can hiss, then an impact. |
| 9.0–10 s | **Outro** | The LevelUp wordmark and "camera-counted reps only", then it fades back to the hook frame. | A sparkle; the bass resolves to the root for the loop. |

## What makes it fun

- **A story, not a dashboard.** Every week gets an arc picked from your data (`weeklyRecap` in
  `packages/session/src/recap.ts`): a first week is an origin story, a perfect week is a flex, a comeback after a soft
  patch is the best story of all, and an empty week still gets a clip, with a grin ("my fighter is begging").
- **The fighter is the star.** The before/after morph is the screenshot moment, and it's real: built from the same
  camera-counted reps as the app.
- **The hook sells the idea in one line.** "I can't open my game until I do this" is the whole product in eight words.
  Hooks rotate by week so a feed of your recaps doesn't repeat.
- **Sound that hits.** All synthesized in the app (no samples, no licences): kick, snare, hats, a bass line, ticks,
  a riser, impacts, a spray hiss. Every sound is on a 1/8-beat grid, and every visual slam lands on a sound.
- **Ready to post.** One key makes it, one saves it, and "Copy caption" gives a caption with the honest number and
  hashtags.

## Rules it keeps

- **Honest.** The hook number is camera-counted reps only. Corrections and overrides never count. The clip says
  "camera-counted reps only" on screen.
- **Private.** Text and the fighter only, never a camera frame. Made on this PC, saved where you choose, never
  uploaded. Main checks the file is a real MP4 or WebM before writing it.
- **Taste.** Street look (spray tag, concrete wall) because it's a marketing moment; numbers stay in Chakra Petch.
  In the app, reduced motion shows a still poster while it records; the exported video keeps its motion because
  that's the point of it.

## Next ideas (not in this PR)

- A Sunday-evening nudge: "Your week 52 recap is ready" (opt-in, one a week, like the evening nudge).
- Versus recaps: your fighter next to a friend's, once leagues exist.
- Clip themes: Neon, Street, Daylight.
- Post-match moments from the loss-reps rule: "Lost 3, did 45 push-ups about it."
- A 3-second "LEVEL UP" sticker clip for Discord.
