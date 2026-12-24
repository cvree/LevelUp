# LevelUp privacy policy

_Last updated: 24 December 2026_

LevelUp runs on your PC. It has no account, no servers of its own, no analytics and no ads. Nothing about you is
sold or shared, because nothing about you is collected.

## What stays on your PC

- **Camera.** LevelUp uses your webcam to count reps. Video is read in memory, frame by frame, and thrown away. It is
  never saved, never recorded and never sent anywhere.
- **Your progress.** Settings, ready-check history, XP, streaks and your fighter are saved as files in LevelUp's own
  folder on your PC.
- **Flex check photos (off unless you switch them on).** Encrypted on your PC with a key Windows protects for your
  account. Delete one from the timeline, or all of them in Settings.
- **Match end.** While Overwatch 2 or Marvel Rivals runs, LevelUp looks at small screen thumbnails and the loudness of
  your PC's sound to notice when a match ends. Both stay in memory. The only thing kept is a short list of loudness
  numbers per game (no audio, no pictures).
- **Your own sounds.** If you pick sound files for the sound board, LevelUp keeps a copy of them in its folder. They are only
  ever played on your PC.
- **Games.** LevelUp reads which games are installed (Steam's lists, shortcuts, Windows' installed apps). If you switch
  on the FPS lock for a game, it edits that game's frame-rate setting and puts your own value back afterwards.

Settings → Delete all data removes all of it. Uninstalling the Microsoft Store copy removes it too (the GitHub installer keeps it, so reinstalling picks up where you left off).

## What leaves your PC, and only if you switch it on

| Feature | Off by default? | Talks to | Sends |
|---|---|---|---|
| Twitch viewer challenges | Yes | `id.twitch.tv`, `api.twitch.tv`, `eventsub.wss.twitch.tv` | Your Twitch sign-in, to receive your channel's redeems and cheers |
| Discord status | Yes | The Discord app on your PC (local pipe) | Text only: phase, rep count, level, streak |
| Stream widget | Yes | Only your own PC (`127.0.0.1`), for OBS or Streamlabs | Text and the fighter drawing |
| Phone view | Yes | Only phones on your home network that scanned the pairing QR code (the phone asks your PC; nothing goes to the internet) | Text only: phase, reps, quota, streak, level, fighter sizes |
| Phone camera | Yes | Only a phone on your home network that scanned the camera QR code. HTTPS with a certificate LevelUp makes on your PC; video goes phone to PC directly (WebRTC, no STUN/TURN servers, so it can't leave your network) | Your PC receives the phone's camera picture, used live for counting and never saved. The PC sends back only the connection handshake |
| Updates (GitHub installer only) | No (switch off in Settings → Updates) | `github.com` | Nothing about you: it asks whether there's a newer version |

The Microsoft Store copy is updated by the Store and never checks GitHub. Share cards are drawn on your PC and only go
where you paste or save them. Video never leaves your PC, and Twitch and Discord only ever receive text.

## Children

LevelUp doesn't collect personal information from anyone, including children under 13.

## Changes and contact

If this policy changes, the new version is published here with a new date. Questions: open an issue at
https://github.com/cvree/LevelUp/issues.
