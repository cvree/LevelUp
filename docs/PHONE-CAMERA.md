# Use your phone as a camera

No app, no account, nothing online. Your phone opens a page in its browser and sends its camera to LevelUp over your home Wi-Fi.

## Set it up (once)

1. **Same Wi-Fi.** Put the phone on the same home network as the PC. Not a guest network, and VPN off on both.
2. **Open the code on the PC.** LevelUp → camera setup → pick **Phone camera (Wi-Fi)** in the camera list (or press **P**, or tap **Use your phone as a camera**) → **Show the QR code**.
3. **Scan it.** Point the phone's camera app at the code and tap the link. It opens in Safari (iPhone) or Chrome (Android).
4. **Get past the warning, first time only.** The phone says the connection isn't private. That's expected: the certificate is one LevelUp made on your PC, because there's no website involved.
   - iPhone (Safari): **Show Details** → **visit this website** → **Visit Website**.
   - Android (Chrome): **Advanced** → **Proceed to …**.
5. **Tap Start camera** and allow the camera (and motion, on iPhone). LevelUp switches to "Phone camera (Wi-Fi)" by itself.
6. **Windows firewall.** If Windows asks about LevelUp, allow **Private networks**.

## Every time after that

Scan the code again (or reopen the page from the browser's history) and tap **Start camera**. When you tap **Stop**, or the phone drops off the Wi-Fi, LevelUp goes back to the webcam.

## Where to put the phone

- **On its side** (long side flat), leaning on something steady.
- **2–3 m away, side-on to you, around hip height.** Your whole body should fit in the picture. The dashed outline on the PC shows where to be.
- The back camera is sharper. **Flip camera** switches to the front one if you want to see the screen.
- The screen stays on while it streams and goes dark after 25 seconds to save battery. It keeps streaming; tap to see the picture again. Plug in for long sessions.

## Any way up: auto-upright

The phone's motion sensor tells the page which way is down, and the page turns the picture so your PC always sees
you upright. It works with rotation lock on or off, in portrait, landscape or upside down, and it keeps checking the
whole time: turn the phone mid-session and the picture follows within about a second. The chip on the phone says
**Auto-upright** while it's doing this. The preview on the phone shows exactly what the PC gets.

- It waits for the phone to settle (0.6 s) before turning, so a bump doesn't spin the picture.
- Lying flat, the phone can't tell which side is up, so it keeps the last one and tells you to stand it up (the
  screen wakes up for that).
- On iPhone, Safari asks once to use motion and orientation when you tap Start camera. If you say no, or a phone
  has no motion sensor, the chip says **Upright: tap Turn picture**: each tap turns the picture 90°.
- **Turn picture** always works on top of auto-upright, and the phone remembers it.

If the picture is tall, the phone page tells you: push-ups and other floor exercises need a wide picture.

## Picking the phone on the PC

"Phone camera (Wi-Fi)" is always in the camera list, on camera setup and in Diagnostics, even before a phone is
connected; picking it then shows the QR code. On any camera screen, the phone button (or **P**) does the same, and
when no webcam works, the camera card offers **Use your phone instead**.

## Not connecting?

- LevelUp is open on the PC, and the phone camera is on (the QR sheet says "Waiting for your phone").
- Phone and PC are on the same network. Guest networks and some mesh "isolation" settings keep devices apart.
- Windows Security → Firewall & network protection → **Allow an app through firewall** → LevelUp → **Private** ticked.
- Made a new pairing code (Settings → Phone → New code)? Scan the new QR code; old links stop working.
- "Camera is blocked for this page": in the browser's site settings for that address, allow the camera, then tap Start camera again.

## Privacy

- Video goes straight from phone to PC (WebRTC) on your home network. No relay servers are set up, so it can't leave the network.
- It's used live for counting. Nothing is saved on the phone, and nothing on the PC unless you switch on highlight videos
  (Settings → Camera and phone).
- The page only answers phones on your home network that have the secret code from the QR. **New code** unpairs every phone.
- The camera has a code of its own, separate from the phone view's. The phone view is plain HTTP, so someone snooping on your
  Wi-Fi could see its code; that code can't open the camera. If your phone was paired before the two were split, scan the
  camera QR code once more.
- Switch it off any time: the QR sheet → **Turn off phone camera**.
