# Highlight videos

cv (25 Dec 2026): "YES auto record get a fun video at the end of week / month. turn off or on."

The weekly recap clip is about your fighter. This one is about you: LevelUp films the end of each set by itself, and when
the week or the month is over it cuts them into one vertical video.

## What gets filmed

- Nothing, until it's switched on: once on Home after a set, or any time in Settings → Camera and phone.
- The last three reps of each set. That is the hard part, it ends on the finish, and it keeps clips small.
- The picture with your bones on it, or only the bones ("Only my bones") for people who don't want to be on camera.
- Never sound. A mark on the camera picture says "Films the last 3", then "Filming".
- A set you skip or leave keeps nothing. A clip that runs past 25 seconds starts over.

## Where it lives

- Clips: `highlights/*.luhc` in the app's data folder, AES-256-GCM, key protected by Windows. Same scheme as flex photos
  (`src/main/seal.ts`). If the PC can't protect the key, it doesn't film.
- A clip goes as soon as no video needs it. The best four of each week wait for the month. Nothing waits longer than 45
  days, and all clips together stay under 1 GB.
- Finished videos: ordinary files in `Videos\LevelUp`, such as `levelup-week-2026-12-14.mp4`. Never overwritten, and never
  deleted by LevelUp.
- Nothing is uploaded. There is no network code in this feature.

## When it gets made

Weeks run Monday to Sunday; months are calendar months. A finished one is cut at a quiet moment: no game open, no set due or
under way. It stops if a game opens and tries again later. Home then offers "Watch it" (V). "Make this week's so far" makes
one early without using up the real one.

## The video

1080×1920, 120 BPM, about 14 to 35 seconds.

| Part | What you see | What you hear |
|---|---|---|
| Title | "WEEK 51" and the camera-counted reps counting up | Ticks, then the slam |
| One shot per set (8 a week, 12 a month) | Your last reps with bones; the final rep lands on the beat and the running total jumps. FLAWLESS, TILT PAID and VICTORY LAP chips | LevelUp's own rep sound, one step higher each set |
| Fighter | Before, then now, with new parts | Riser, then the hit |
| Verdict | A spray tag and three numbers | Spray can, impact |
| Outro | Wordmark, "camera-counted reps only" | The chord resolves |

Only LevelUp's own sounds are used. Your sound board stays out of it, because those files may not be yours to publish.

## Still to try on a real PC

The Windows video format (H.264 is asked for; the Linux test machine makes VP9), how it sounds, filming with a real webcam and
phone, and whether filming slows counting on a weak PC.
