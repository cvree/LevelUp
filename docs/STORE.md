# LevelUp on the Microsoft Store

Why the Store: it's free, Microsoft signs the package after certification, and Store installs never show the
SmartScreen "Windows protected your PC" warning. It also updates LevelUp by itself. (Code-signing certificates cost
$10 a month with Azure Artifact Signing or $150–400 a year from a certificate authority, and they expire, so there's no
pay-once option.)

What's built in the repo:

- `build/appxmanifest.xml` and the `appx` section of `electron-builder.yml`: the package. Capabilities are only
  `runFullTrust` (a normal desktop app), `webcam` and `internetClient` (optional Twitch). A startup task starts LevelUp
  hidden in the tray at sign-in, like the installer does.
- `scripts/store-package.mjs`: builds x64 and arm64, bundles them, writes `release/LevelUp-Store.msixupload`.
  Until `build/store-identity.json` is filled in it prints why and skips, so releases keep working.
- Inside the Store copy (`src/main/distribution.ts`): LevelUp's own updater is off (the Store updates it). The first
  run asks whether to start with the PC, same as the installer. If the person picks "Only when I open it", the Store's
  startup launch closes again at once, so nothing runs; Windows Settings → Apps → Startup switches it off completely.
- When Windows signs out, restarts, or the Store closes LevelUp to update it, LevelUp closes straight away (no tray, no
  quit hold).
- CI builds the package with a test identity, installs it on Windows, starts it through its package identity and
  checks the manifest (`scripts/store-smoke.ps1`), then runs Microsoft's Windows App Certification Kit, the same checks
  certification runs (`scripts/store-wack.ps1`).
- `docs/PRIVACY.md`: the privacy policy the Store asks for (the app uses the camera).

## Your part: three sittings, no money

**Sitting 1, about 15 minutes (then Microsoft checks your ID, usually within a day):**

1. Go to **https://storedeveloper.microsoft.com** → **Individual developer** → sign in with your Microsoft account.
   Free, no card. It asks for a photo of a government ID and a selfie.
2. In **Partner Center → Apps and games → New product → MSIX or PWA app**, reserve **LevelUp** (if it's taken:
   **LevelUp: Ready Check**).
3. Open it → **Product management → Product identity**. Select everything on that page, copy it, and paste it to Claude.
   Claude puts the four values in `build/store-identity.json` (they're public: every Store package shows them).

**Sitting 2, about 2 minutes:** say "ship it" (or Actions → Release → Run workflow). Then open that run and download
**levelup-store-&lt;version&gt;** under Artifacts. Inside is `LevelUp-Store.msixupload`.

**Sitting 3, about 15 minutes:** Partner Center → LevelUp → **Start your submission**, and paste from the kit below.
Microsoft reviews it in up to three business days and emails you. Paste the Store link to Claude when it's live; it
goes into release notes and the website.

## Submission kit (paste these)

| Partner Center page | What to enter |
|---|---|
| Pricing and availability | **Free**, all markets |
| Properties → Category | **Health & fitness** |
| Properties → Privacy policy URL | `https://github.com/cvree/LevelUp/blob/main/docs/PRIVACY.md` |
| Properties → Product declarations | Tick "uses the webcam". Leave the rest unticked. |
| Age ratings | No violence, no user chat or sharing between users, no purchases, no location, no ads. Comes out 3+ / Everyone. |
| Packages | Drag in `LevelUp-Store.msixupload`. It shows x64 and arm64. |
| Store listings → English | Description, short description, features and search terms below. Screenshots: the PNGs in the project's `levelup/store/screenshots/` folder, in order (1920×1080). |
| Store listings → System requirements | Minimum: **Camera** ticked. Notes: `A webcam, or a phone on the same Wi-Fi, that can see your whole body.` |
| Submission options → Restricted capabilities (runFullTrust) | `LevelUp is a desktop app (Electron) that runs in the tray, notices when the user's game opens and a match ends, and opens the user's own game shortcuts. Full trust is needed for the tray, checking which game is running and launching games. The camera counts exercise reps; video stays in memory and is never saved or sent.` |
| Submission options → Notes for certification | `No account or sign-in needed. First launch shows a six-step setup: press Enter to accept each step, or "Skip setup" at the top right. The last step is a real 5-rep set counted by the camera; with no camera, choose Skip setup, then Settings → App and data → Diagnostics → Input source: Simulated runs the counter without one. At sign-in LevelUp starts hidden in the tray unless the user chose "Only when I open it" (setup step 5, under "Other ways to start", or Settings → App and data); then the startup launch closes at once. Closing the window keeps it in the tray; to quit, use the tray menu's Quit and hold Q for 2 seconds (on purpose, so a reflex click doesn't end a session). Windows shutdown, sign-out and Store updates close it at once. Alarms only ring while a known game is open. Optional features change files outside the app only when the user switches them on: the FPS lock edits the chosen game's own frame-rate setting and restores it.` |

## Part 4 (optional): every release goes to the Store by itself

After the first version is live, Partner Center can let GitHub submit updates:

1. **Partner Center → Account settings (gear) → User management → Microsoft Entra applications → Create Microsoft
   Entra application**, role **Manager**. Copy the **Tenant ID**, **Client ID**, and create a **key** (copy it straight away).
2. **Account settings → Identifiers** shows your **Seller ID**.
3. On GitHub, **Secrets and variables → Actions → Secrets tab**, add `STORE_TENANT_ID`, `STORE_CLIENT_ID`,
   `STORE_CLIENT_SECRET` (the key) and `STORE_SELLER_ID`.

From then on, **Run workflow** publishes the installers on GitHub and sends the same version to the Store.

## Good to know

- The Store copy and the GitHub installer are separate apps. If you have the installer, uninstall it first (Settings →
  Apps); the Store copy reads the same LevelUp folder, so your fighter and history come with you.
- Uninstalling the Store copy removes its data. The installer keeps it.
- The GitHub installer stays unsigned. Once the Store ID is in `build/store-identity.json`, each GitHub release's notes point people to the Store first.

## Store listing copy

**Short description** (up to 100 characters):
Earn your game. A quick set your webcam counts, then play.

**Description:**
LevelUp turns exercise into a ready check before you game.

Move: a short set of push-ups, squats or sit-ups. Your webcam (or your phone, no app needed) counts every rep and
shows your skeleton in neon while you go. Every rep that doesn't count tells you why.
Play: your game's Launch button lights up.

Set it up once and forget it. LevelUp starts hidden with your PC and stays quiet until you open a game. Then it
times your play and calls you up for a set when a match ends, never mid-match. Lose a match and the set gets bigger.
It reads the end of Overwatch 2 and Marvel Rivals matches, and VALORANT's match phase.

Your fighter grows from the reps you really do, part by part, and fades if you stop. Earn XP, climb a gym rank, keep
a daily quota and a streak. Only the camera counts: there's no way to type in reps.

Private by design: no account, video never leaves your home network, and nothing is saved unless you switch on highlight videos. Twitch viewer challenges, Discord status
and an OBS/Streamlabs widget are there if you want them, and off until you switch them on.

Needs a webcam, or a phone on the same Wi-Fi, that can see your whole body.

**Features** (one per line):
Webcam rep counting with a live neon skeleton
Use your phone as the camera, no app
Starts hidden, quiet until you open a game
Sets between matches, never mid-match
A fighter and gym rank built from real reps
XP, levels, daily quota and streaks
Twitch, Discord and stream widget, all opt-in
No account. Video never leaves your PC

**Search terms:** workout, push ups, gaming, exercise, fitness, webcam, rep counter
