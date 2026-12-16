# Spike: Discord bot, leagues and challenges

Status: design, December 2026. Decide with cv before building. This is the first LevelUp feature that needs a
server, so it gets the strictest privacy rules in the project.

## What it does

- `/levelup stats [@user]`: level, streak, today's quota, fighter card (the same share card the app makes).
- `/levelup leaderboard`: this server's weekly league, by camera-counted reps.
- `/levelup challenge @friend reps:50 by:tonight`: head-to-head; the bot posts the result.
- Daily quota ping in a channel the server picks: "3 of 7 still need their reps today."
- Level-up and streak-milestone posts, opt-in per user.

## Why a server is needed

Rich Presence (done) talks to the Discord app on the same PC. A bot that answers slash commands and keeps a
leaderboard must be online when the user's PC isn't, so it needs a small hosted service.

## Data that leaves the PC (and nothing else)

Only after the user links their account, per server, and only:

- Discord user id (from the OAuth link), display name.
- Daily totals: camera-counted reps per exercise, focus minutes, quota met yes/no, streak, level, fighter level.
- Never: video, images, pose data, flex check photos, task names, game names, timestamps finer than a day.

The app shows the exact JSON before the first upload and in Settings any time. One switch stops it; one button
deletes everything on the server (and the bot confirms in a DM).

## Shape

- **Hosting:** one small service (Cloudflare Workers + D1, or Fly.io + SQLite). Interactions endpoint for slash
  commands (no gateway connection needed for commands; a gateway is only needed for scheduled channel posts,
  which can also be done with a cron trigger and the REST API).
- **Linking:** device-code style. The app shows a code; the user runs `/levelup link CODE` in Discord. No
  passwords, no Discord OAuth inside the Electron app, so the strict CSP stays as is.
- **Upload:** main process, `POST` daily totals to the single named host, signed with a per-install key minted at
  link time. Retries with backoff; nothing queued beyond 7 days.
- **Abuse:** totals are capped per day (e.g. 3000 reps) and flagged when they jump; manual corrections never
  count, the same honesty rule as the app.

## Costs and accounts (`needs-cv`)

- A Discord application (the same one can serve Rich Presence), a bot token, and a host account.
- Expected cost at hobby scale: free tier on Workers/D1 or Fly.

## Open questions for cv

1. Host preference (Cloudflare or Fly), and who owns the accounts.
2. Should leagues be per Discord server only, or also global friend lists?
3. Is a daily "who still needs reps" ping fun or too naggy for your server?

## Slices after the spike

1. Link flow + `/levelup stats` (read-only, one server).
2. Daily totals upload + weekly league.
3. Challenges.
4. Scheduled pings and milestone posts.
