# LevelUp on the Microsoft Store

Why the Store: it's free, Microsoft signs the package after certification, and Store installs never show the
SmartScreen "Windows protected your PC" warning. It also updates LevelUp by itself. (Code-signing certificates cost
$10 a month with Azure Artifact Signing or $150–400 a year from a certificate authority, and they expire, so there's no
pay-once option.)

What's built in the repo:

- `build/appxmanifest.xml` and the `appx` section of `electron-builder.yml`: the package. Capabilities are only
  `runFullTrust` (a normal desktop app), `webcam` and `internetClient` (optional Twitch). A startup task starts LevelUp
  in the tray at sign-in, like the installer does.
- `scripts/store-package.mjs`: builds x64 and arm64, bundles them, writes `release/LevelUp-Store.msixupload`.
  Without the Store variables it prints why and skips, so releases keep working.
- Inside the Store copy (`src/main/distribution.ts`): LevelUp's own updater is off (the Store updates it) and the
  start-with-Windows switch opens Windows Settings → Apps → Startup, where Windows keeps it for Store apps.
- CI builds the package with a test identity, installs it on Windows, starts it through its package identity and
  checks the manifest (`scripts/store-smoke.ps1`).
- `docs/PRIVACY.md`: the privacy policy the Store asks for (the app uses the camera).

## Part 1: your Store account (once, about 15 minutes plus ID check)

1. Go to **https://storedeveloper.microsoft.com**, choose **Individual developer** and sign in with your Microsoft
   account. Registration is free. You'll verify your identity with a government ID and a selfie; approval is usually quick
   but can take a day or two.
2. In **Partner Center → Apps and games → New product → MSIX or PWA app**, reserve the name **LevelUp**. If it's taken,
   try **LevelUp: Ready Check** (the listing name can differ from the app's name on your PC).
3. Open the new app → **Product management → Product identity**. Keep this page open; you need four values:
   - `Package/Identity/Name` (looks like `12345YourName.LevelUp`)
   - `Package/Identity/Publisher` (starts with `CN=`)
   - `Package/Properties/PublisherDisplayName`
   - **Store ID** (starts with `9`), used later

## Part 2: connect GitHub and make the first package (5 minutes)

1. On GitHub: **cvree/ReadyUp → Settings → Secrets and variables → Actions → Variables tab → New repository variable**.
   Add three, pasting exactly from Product identity:
   - `STORE_IDENTITY_NAME` = Package/Identity/Name
   - `STORE_PUBLISHER` = Package/Identity/Publisher (the whole thing, including `CN=`)
   - `STORE_PUBLISHER_NAME` = Package/Properties/PublisherDisplayName
2. **Actions → Release → Run workflow → Run.** When it finishes, open the run and download
   **levelup-store-&lt;version&gt;** under Artifacts. Unzip it: inside is `LevelUp-Store.msixupload`.

## Part 3: the first submission (20 minutes, then Microsoft reviews it)

In Partner Center, open LevelUp → **Start your submission**:

1. **Pricing and availability:** Free. All markets is fine.
2. **Properties:** Category **Health & fitness** (subcategory: fitness). Privacy policy URL:
   `https://github.com/cvree/ReadyUp/blob/main/docs/PRIVACY.md`. Tick that it uses the webcam.
3. **Age ratings:** answer the questionnaire (no user chat, no purchases, no sharing of location). It'll come out as
   suitable for everyone or 3+.
4. **Packages:** drag in `LevelUp-Store.msixupload`. It should show x64 and arm64.
5. **Store listings → English:** paste from the listing copy below. Screenshots: at least one, 1366×768 or larger PNG.
   The previews in the project's `levelup/` files folder work (lobby, move with bones, ready, level up).
6. **Submission options → Restricted capabilities:** it asks why LevelUp needs `runFullTrust`. Paste:
   > LevelUp is a desktop app built with Electron. It needs full trust to run in the tray, notice when the user's game
   > starts and closes, open the user's own game shortcuts, and (only if the user switches on the FPS lock) change that
   > game's frame-rate setting and restore it afterwards. It uses the camera to count exercise reps; video stays in memory.
7. **Submit.** Certification usually takes up to three business days. You'll get an email.

When it's live, add one more repository variable, `STORE_PRODUCT_ID` = the Store ID. Release notes then lead with a
Microsoft Store link.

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
- The GitHub installer stays unsigned. Once `STORE_PRODUCT_ID` is set, each GitHub release's notes point people to the Store first.

## Store listing copy

**Short description** (up to 100 characters):
Earn your game. Focus, then a quick set your webcam counts, then play.

**Description:**
LevelUp turns study and exercise into a ready check before you game.

Focus: a calm timer for homework or work.
Move: a short set of push-ups, squats or sit-ups. Your webcam counts every rep and shows you your skeleton in neon
while you go. Every rep that doesn't count tells you why.
Play: your game's Launch button lights up.

Your fighter grows from the reps you really do, part by part, and fades if you stop. Earn XP, keep a daily quota and
a streak, and level up. Skip your set and your game can be capped at a low frame rate until you earn it back (opt-in).
LevelUp can notice when an Overwatch 2, Marvel Rivals or VALORANT match ends and call you up for a set between games,
never mid-match.

Private by design: no account, video never leaves your PC and is never saved. Twitch viewer challenges, Discord status
and an OBS/Streamlabs widget are there if you want them, and off until you switch them on.

**Features** (one per line):
Webcam rep counting with a live neon skeleton
A fighter that grows from your real reps
XP, levels, daily quota and streaks
Sets between games, never mid-match
Optional FPS lock until you finish your set
Twitch, Discord and stream widget, all opt-in
No account. Video never leaves your PC

**Search terms:** workout, push ups, gaming, focus timer, fitness, webcam, rep counter
