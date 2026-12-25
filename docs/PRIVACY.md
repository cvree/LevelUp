# LevelUp privacy policy

_Last updated: 25 December 2026_

LevelUp runs on your PC. It has no account, no servers of its own, no analytics and no ads. Nothing about you is
sold or shared, because nothing about you is collected.

## What stays on your PC

- **Camera.** LevelUp uses your webcam to count reps, to take a flex check photo when you ask for one, and to notice you
  getting into position when an alarm rings (if hands-free is on). Video is read in memory, frame by frame, and thrown away. It is
  never sent anywhere. LevelUp keeps pictures or video only if you switch on highlight videos or flex check photos, below.
- **Highlight videos (off unless you switch them on).** While this is on, LevelUp films the last three reps of each set and
  makes you a video at the end of the week and the month. A mark on the camera picture shows when it films. It records no
  sound. You can choose to keep only the drawn bones, without the camera picture. The clips are encrypted on your PC with a
  key Windows protects for your account, and deleted once no coming video needs them: after 45 days at the latest, checked when
  LevelUp starts and when it saves a clip. You can also delete them in Settings. Finished videos are normal, unencrypted files in your Videos folder,
  under LevelUp. Nothing is uploaded; a video only goes somewhere if you share it.
- **Your progress.** Settings, ready-check history, XP, streaks and your fighter are saved as files in LevelUp's own
  folder on your PC.
- **Flex check photos (off unless you switch them on).** Encrypted on your PC with a key Windows protects for your
  account. Delete one from the timeline, or all of them in Settings.
- **Match end.** While Overwatch 2 or Marvel Rivals runs, LevelUp looks at small screen thumbnails and the loudness of
  your PC's sound to notice when a match ends. Both stay in memory. The only thing kept is a short list of loudness
  numbers per game (no audio, no pictures). For VALORANT, LevelUp asks the Riot Client on your own PC whether you're in a
  match. Its answer also lists your friends' status; LevelUp uses only yours and keeps none of it.
- **Your own sounds.** If you pick sound files for the sound board, LevelUp keeps a copy of them in its folder. They are only
  ever played on your PC.
- **Games.** LevelUp reads which games are installed (Steam's lists, shortcuts, Windows' installed apps), and
  checks the names of running programs to see when a game opens or closes. It never reads or changes a game's memory.
- **FPS lock (off unless you switch it on).** It edits the frame-rate limit in Overwatch's own settings file. Your own limit
  comes back when you switch the lock off, delete everything or uninstall (once Overwatch has closed, if it's open). Windows
  doesn't let the Microsoft Store copy tidy up as it's removed, so there, switch the lock off before you uninstall.
- **Diagnostics export (only when you press the button).** A file you save yourself: app and Windows version, hardware,
  settings and recent events. It leaves out video, pictures, your BattleTag, file paths and your camera's ID. Body-point
  numbers go in only if you tick them.

Settings → Delete everything removes all of it, signs LevelUp out of Twitch and unpairs your phones. Files you exported or
saved yourself stay where you put them, and finished highlight videos stay in your Videos folder. Uninstalling the Microsoft Store copy removes it too (the GitHub installer keeps it, so reinstalling picks up where you left off).

## What leaves your PC, and only if you switch it on

| Feature | Off by default? | Talks to | Sends |
|---|---|---|---|
| Twitch viewer challenges | Yes | `id.twitch.tv`, `api.twitch.tv`, `eventsub.wss.twitch.tv` | Your Twitch sign-in, to receive your channel's redeems and cheers |
| Discord status | Yes | The Discord app on your PC (local pipe) | Text only: phase, rep count, level, streak |
| Stream widget | Yes | Only your own PC (`127.0.0.1`), for OBS or Streamlabs | Text and the fighter drawing |
| Phone view | Yes | Only phones on your home network that scanned the pairing QR code (the phone asks your PC; nothing goes to the internet) | Text only: phase, reps, quota, streak, level, fighter sizes |
| Phone camera | Yes | Only a phone on your home network that scanned the camera's own QR code. HTTPS with a certificate LevelUp makes on your PC; video goes phone to PC directly (WebRTC, no STUN/TURN servers, so it can't leave your network) | Your PC receives the phone's camera picture, used live for counting and saved only by highlight videos, if you switch them on. The PC sends back only the connection handshake |
| Overwatch rank | Yes (you can pick your rank yourself instead) | `overwatch.blizzard.com` | Your BattleTag, to open your public career page |
| Updates (GitHub installer only) | No (switch off in Settings → Updates) | `github.com` | Nothing about you: it asks whether there's a newer version |

The Microsoft Store copy is updated by the Store and never checks GitHub. Share cards are drawn on your PC and only go
where you paste or save them. Video never leaves your home network, and Twitch and Discord only ever receive text.

## The website

`cvree.github.io/LevelUp` has no cookies, analytics or ads. GitHub hosts it, so GitHub sees your visit like any web host
does ([GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)).
If you try the camera there, counting runs inside your browser tab and the video never leaves it.

## Children

LevelUp doesn't collect personal information from anyone, including children under 13.

## Changes and contact

If this policy changes, the new version is published here with a new date. Questions: open an issue at
https://github.com/cvree/LevelUp/issues.
