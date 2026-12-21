import { UPRIGHT_SCRIPT } from './phone-upright'

/**
 * The phone camera page, opened from the QR code on the camera screen. It asks for the phone's camera and sends it
 * to LevelUp on the same Wi-Fi with WebRTC (no STUN/TURN, so it can only reach the home network). One big button,
 * keeps the screen awake while it streams, and reconnects by itself.
 *
 * Auto-upright: the motion sensor says which way is down, so the PC always gets the user upright, whichever way
 * the phone stands and whether rotation lock is on or off. It keeps checking for as long as the page streams.
 * "Turn picture" adds a quarter turn on top, for a phone without a motion sensor or one that reads it oddly.
 * The preview shows exactly what the PC gets. After a while live, the screen goes dark to save battery.
 * Self-contained, Neon look, relative paths only.
 */
export const PHONE_CAMERA_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0b140a">
<meta name="referrer" content="no-referrer">
<title>LevelUp camera</title>
<style>
@font-face { font-family: "LU Display"; src: url("font.woff2") format("woff2"); font-weight: 700; }
:root {
  --ink: hsl(113 40% 6%); --ink-2: hsl(113 32% 9%); --line: hsl(113 16% 23%); --mist: hsl(100 10% 68%); --paper: hsl(90 30% 94%);
  --accent: hsl(113 98% 68%); --ember: hsl(28 100% 64%);
  --display: "LU Display", "Bahnschrift", "Arial Narrow", system-ui, sans-serif; --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
}
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html, body { margin: 0; min-height: 100%; background: var(--ink); }
body { font-family: var(--display); color: var(--paper); -webkit-font-smoothing: antialiased; display: flex; flex-direction: column; gap: 14px;
  min-height: 100dvh; padding: calc(env(safe-area-inset-top) + 14px) 18px calc(env(safe-area-inset-bottom) + 18px);
  background: radial-gradient(120% 60% at 50% 0%, color-mix(in srgb, var(--accent) 9%, var(--ink)), var(--ink) 70%); }
.top { display: flex; justify-content: space-between; align-items: center; text-transform: uppercase; }
.brand { font-size: 20px; letter-spacing: .05em; } .brand b { color: var(--accent); text-shadow: 0 0 14px var(--accent); }
.link { display: flex; align-items: center; gap: 7px; font: 600 11px/1 var(--mono); letter-spacing: .14em; color: var(--mist); }
.link i { width: 8px; height: 8px; border-radius: 50%; background: var(--line); }
.link.on i { background: var(--accent); box-shadow: 0 0 8px var(--accent); animation: beat 1.6s ease-in-out infinite; }
@keyframes beat { 50% { opacity: .45; } }
.view { position: relative; flex: 1; min-height: 200px; border-radius: 6px; overflow: hidden; background: var(--ink-2);
  border: 1px solid color-mix(in srgb, var(--accent) 16%, var(--line)); display: grid; place-items: center; }
.view.live { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent), 0 0 24px color-mix(in srgb, var(--accent) 35%, transparent); }
video, #out { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; transform: scaleX(var(--flip, 1)); }
#out { display: none; }
.view.turned #out { display: block; } .view.turned video { opacity: 0; }
.say { position: relative; padding: 18px; text-align: center; font: 500 16px/1.45 system-ui, sans-serif; color: var(--mist); }
.say b { display: block; font-family: var(--display); font-size: 28px; line-height: 1.1; color: var(--paper); text-transform: uppercase; margin-bottom: 6px; }
.view.live .say { display: none; }
.chip { position: absolute; left: 8px; top: 8px; display: none; align-items: center; gap: 6px; padding: 6px 9px; border-radius: 6px;
  font: 600 11px/1 var(--mono); letter-spacing: .12em; text-transform: uppercase; color: var(--ink); background: var(--accent); }
.chip.manual { color: var(--paper); background: color-mix(in srgb, var(--ink) 80%, transparent); border: 1px solid var(--line); }
.chip svg { width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; }
.view.live .chip { display: flex; }
.notice { display: none; padding: 14px; border-radius: 6px; border: 1px solid var(--ember); background: color-mix(in srgb, var(--ember) 8%, var(--ink));
  font: 500 15px/1.45 system-ui, sans-serif; }
.notice.show { display: block; } .notice b { color: var(--ember); }
button { font: 700 22px/1 var(--display); text-transform: uppercase; letter-spacing: .04em; border: 0; border-radius: 6px; padding: 20px; cursor: pointer; }
.go { width: 100%; color: var(--ink); background: var(--accent); box-shadow: 0 0 24px color-mix(in srgb, var(--accent) 45%, transparent); }
.row { display: none; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
.row button { font-size: 15px; padding: 16px 6px; color: var(--paper); background: var(--ink-2); border: 1px solid var(--line); }
body.on .go { display: none; } body.on .row { display: grid; }
.side { display: flex; flex-direction: column; gap: 12px; }
.tip { font: 500 14px/1.45 system-ui, sans-serif; color: var(--mist); text-align: center; }
.tip.warn { color: var(--ember); }
details { font: 500 14px/1.5 system-ui, sans-serif; color: var(--mist); border-top: 1px solid var(--line); padding-top: 10px; }
summary { cursor: pointer; color: var(--paper); font-weight: 600; padding: 4px 0; }
details ol, details ul { margin: 6px 0 4px; padding-left: 20px; } details li { margin: 4px 0; } details b { color: var(--paper); }
.rest { position: fixed; inset: 0; z-index: 5; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  background: #000; color: var(--mist); font: 500 15px/1.4 system-ui, sans-serif; text-align: center; padding: 24px; }
.rest b { font: 700 30px/1 var(--display); letter-spacing: .06em; color: var(--accent); text-shadow: 0 0 18px color-mix(in srgb, var(--accent) 60%, transparent); }
body.resting .rest { display: flex; }
@media (orientation: landscape) and (max-height: 500px) { body { flex-direction: row; flex-wrap: wrap; } .view { flex: 1 1 60%; min-height: 70dvh; } .side { flex: 1 1 30%; } }
@media (prefers-reduced-motion: reduce) { .link.on i { animation: none; } }
</style>
</head>
<body>
<div class="top"><div class="brand">LEVEL <b>UP</b> CAM</div><div class="link" id="link"><i></i><span id="linkText">READY</span></div></div>
<div class="view" id="view">
  <video id="video" playsinline muted autoplay></video>
  <canvas id="out" aria-label="What your PC sees"></canvas>
  <div class="chip" id="chip" role="status"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M17 2v4h-4"/></svg><span id="chipText">Auto-upright</span></div>
  <div class="say" id="say"><b>Your phone is the camera</b>Tap the button, then allow the camera. The picture goes to your PC over your Wi-Fi and nowhere else.</div>
</div>
<div class="side">
<div class="notice" id="notice" role="status"></div>
<button class="go" id="go">Start camera</button>
<div class="row"><button id="flip">Flip camera</button><button id="turn" aria-label="Turn picture 90 degrees">Turn picture</button><button id="stop">Stop</button></div>
<div class="tip" id="tip">Stand it on its side, 2–3 m away, side-on to you, around hip height. Any way up: LevelUp keeps you upright.</div>
<details>
  <summary>How to set it up</summary>
  <ol>
    <li><b>Same Wi-Fi.</b> Phone and PC on the same home network (not a guest network, and VPN off).</li>
    <li><b>On its side.</b> Lean the phone on something, long side flat, about 2–3 m away, side-on to you, around hip height. Your whole body should fit.</li>
    <li><b>Any way up.</b> The picture turns by itself so your PC always sees you upright, even with rotation lock on. If it's ever sideways, tap <b>Turn picture</b>.</li>
    <li><b>Keep this page open.</b> The screen stays on and goes dark after a bit to save battery; it keeps streaming. Plug in for long sessions.</li>
  </ol>
  <b>Not connecting?</b>
  <ul>
    <li>Check LevelUp is open on the PC and Phone camera is on (camera setup → Use your phone as a camera).</li>
    <li>When Windows asked about LevelUp, it needs <b>Private networks</b> allowed. If you missed it: Windows Security → Firewall → Allow an app.</li>
    <li>Scan the code again if you made a new one on the PC.</li>
  </ul>
</details>
</div>
<div class="rest" id="rest" role="button" tabindex="0" aria-label="Show the picture"><b>LIVE ON PC</b><span>Screen dimmed to save battery. Still streaming.</span><span>Tap to show the picture</span></div>
<script>
${UPRIGHT_SCRIPT}
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var store = { get: function (k, d) { try { var v = localStorage.getItem('lu.' + k); return v === null ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('lu.' + k, String(v)); } catch (e) {} } };
  var video = $('video'), out = $('out'), stream = null, pc = null, wake = null, retry = null, wanted = false, tries = 0;
  var facing = store.get('facing', 'environment') === 'user' ? 'user' : 'environment';
  // Turning: "up" is what the motion sensor asks for, "manual" is the user's own extra quarter turns. Both are
  // degrees clockwise. At 0 the camera track goes out as is; otherwise frames are redrawn turned on a canvas (on the
  // phone only) and that canvas is what the PC receives.
  var up = { turn: 0, cand: null, since: 0, flat: false, sign: store.get('sign', '1') === '-1' ? -1 : 1 };
  var manual = (Number(store.get('turn', 0)) % 360 + 360) % 360; if (manual % 90) manual = 0;
  var motion = 'off', lastMotion = null, flatSince = 0, sender = null, canvasTrack = null, drawing = false, shown = -1;
  function rot() { return (up.turn + manual) % 360; }
  function drawLoop() {
    if (!drawing) return;
    var w = video.videoWidth, h = video.videoHeight, r = rot();
    if (w && h) {
      var side = r === 90 || r === 270;
      var cw = side ? h : w, ch = side ? w : h;
      if (out.width !== cw || out.height !== ch) { out.width = cw; out.height = ch; }
      var ctx = out.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.translate(cw / 2, ch / 2); ctx.rotate(r * Math.PI / 180);
      ctx.drawImage(video, -w / 2, -h / 2, w, h);
    }
    // A timer, not requestVideoFrameCallback: the video is hidden under the turned preview (and the resting screen),
    // and hidden videos may stop calling back, which would freeze what the PC gets.
    setTimeout(drawLoop, 33);
  }
  function outTrack() {
    var cam = stream && stream.getVideoTracks()[0];
    if (rot() === 0 || !cam) { drawing = false; return cam; }
    if (!canvasTrack) canvasTrack = out.captureStream(30).getVideoTracks()[0];
    if (!drawing) { drawing = true; drawLoop(); }
    return canvasTrack;
  }
  // The picture has to turn (or stop turning): show it and send it, without reconnecting.
  function applyTurn() {
    var r = rot();
    if (r === shown) return;
    shown = r;
    $('view').classList.toggle('turned', r !== 0);
    var t = outTrack();
    if (sender && t && sender.track !== t) sender.replaceTrack(t).catch(function () { connect(); });
    checkShape();
  }
  function showFlip() { document.body.style.setProperty('--flip', facing === 'user' ? '-1' : '1'); }
  function chip() {
    var c = $('chip');
    c.className = 'chip' + (motion === 'on' ? '' : ' manual');
    $('chipText').textContent = motion === 'on' ? 'Auto-upright' : 'Upright: tap Turn picture';
  }
  // ---- motion sensor: which way is down, checked continuously while the page streams
  function screenAngle() {
    if (screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
    return typeof window.orientation === 'number' ? window.orientation : 0;
  }
  function onMotion(e) {
    var a = e.accelerationIncludingGravity;
    if (!a || a.x === null || a.y === null || typeof a.x !== 'number') return;
    var m = { x: a.x, y: a.y, z: a.z || 0, screen: screenAngle(), t: performance.now() };
    lastMotion = m;
    if (motion !== 'on') { motion = 'on'; chip(); }
    up = luUpright(up, m);
    flatSince = up.flat ? (flatSince || m.t) : 0;
    applyTurn();
    if (up.flat && m.t - flatSince > 1500) checkShape();
  }
  function calibrate() {
    if (!lastMotion) return;
    var s = luCalibrate(up.sign, { x: lastMotion.x, y: lastMotion.y, z: lastMotion.z, screen: screenAngle() });
    if (s !== up.sign) { up.sign = s; up.cand = null; store.set('sign', s); }
  }
  function listenMotion() {
    if (motion !== 'off') return;
    motion = 'waiting';
    window.addEventListener('devicemotion', onMotion);
    setTimeout(function () { if (motion === 'waiting') { motion = 'none'; chip(); } }, 1500);
  }
  // iPhone asks once for motion, and only from a tap: ask in the same tap as Start camera.
  function askMotion() {
    var D = window.DeviceMotionEvent;
    if (!D) { motion = 'none'; return; }
    if (typeof D.requestPermission === 'function') {
      D.requestPermission().then(function (r) { if (r === 'granted') listenMotion(); else { motion = 'none'; chip(); } }).catch(function () { motion = 'none'; chip(); });
    } else listenMotion();
  }
  // The screen turned by itself: now the reading has to agree with it, so this is the moment to check its sign.
  function onScreenTurn() { setTimeout(calibrate, 800); }
  if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', onScreenTurn);
  else window.addEventListener('orientationchange', onScreenTurn);

  // Push-ups and friends need a wide picture; a phone lying flat sees the ceiling. Say so.
  function checkShape() {
    var w = video.videoWidth, h = video.videoHeight, r = rot();
    if (!w || !h || !document.body.classList.contains('on')) return;
    var tall = (r === 90 || r === 270) ? w > h : h > w;
    var t = $('tip');
    // Lying flat wakes the screen: the phone has probably slipped, and the person needs to see this.
    if (up.flat && flatSince && performance.now() - flatSince > 1500) { t.className = 'tip warn'; t.textContent = 'Your phone is lying flat. Stand it on its side so it can see you.'; if (document.body.classList.contains('resting')) poke(); }
    else if (tall) { t.className = 'tip warn'; t.textContent = 'The picture is tall. Stand the phone on its long side: push-ups and sit-ups need a wide picture.'; }
    else { t.className = 'tip'; t.textContent = pc && pc.connectionState === 'connected' ? 'Live. Keep this page open; your PC counts the reps.' : 'Stand it on its side, 2–3 m away, side-on to you, around hip height.'; }
  }
  video.addEventListener('resize', function () { shown = -1; applyTurn(); checkShape(); });
  function link(on, text) { $('link').className = 'link' + (on ? ' on' : ''); $('linkText').textContent = text; }
  function notice(html) { var n = $('notice'); n.innerHTML = html || ''; n.className = 'notice' + (html ? ' show' : ''); }
  function live(on) { $('view').classList.toggle('live', on); }
  function awake(on) {
    if (on && !wake && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (w) { wake = w; w.addEventListener('release', function () { wake = null; }); }).catch(function () {});
    if (!on && wake) { wake.release().catch(function () {}); wake = null; }
  }
  // ---- resting screen: dark while live and untouched, to save battery and keep the phone cool
  var restTimer = null, REST_MS = 25000;
  function rest(on) { document.body.classList.toggle('resting', on); }
  function poke() {
    rest(false);
    if (restTimer !== null) clearTimeout(restTimer);
    restTimer = null;
    if (wanted && pc && pc.connectionState === 'connected') restTimer = setTimeout(function () { restTimer = null; rest(true); }, REST_MS);
  }
  document.addEventListener('pointerdown', poke, true);
  $('rest').addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') poke(); });

  function closePc() { if (pc) { pc.onconnectionstatechange = null; pc.close(); pc = null; } }
  function later(ms) { if (retry === null && wanted) retry = setTimeout(function () { retry = null; connect(); }, ms); }
  function gathered(p) {
    return new Promise(function (resolve) {
      if (p.iceGatheringState === 'complete') return resolve();
      var t = setTimeout(resolve, 2500);
      p.addEventListener('icegatheringstatechange', function () { if (p.iceGatheringState === 'complete') { clearTimeout(t); resolve(); } });
    });
  }
  function connect() {
    if (!wanted || !stream) return;
    closePc();
    link(false, 'CONNECTING');
    var p = pc = new RTCPeerConnection({ iceServers: [] });
    var t = outTrack();
    // Home Wi-Fi has room: keep the picture sharp (the pose tracker needs detail) rather than dropping resolution.
    t.contentHint = 'motion';
    sender = p.addTrack(t, stream);
    try { var ps = sender.getParameters(); ps.degradationPreference = 'maintain-resolution'; if (ps.encodings && ps.encodings[0]) ps.encodings[0].maxBitrate = 4000000; sender.setParameters(ps).catch(function () {}); } catch (e) {}
    p.onconnectionstatechange = function () {
      if (p !== pc) return;
      var s = p.connectionState;
      if (s === 'connected') { tries = 0; link(true, 'LIVE ON PC'); notice(''); checkShape(); poke(); }
      if (s === 'failed' || s === 'disconnected' || s === 'closed') { rest(false); link(false, 'RECONNECTING'); later(2000); }
    };
    p.createOffer().then(function (o) { return p.setLocalDescription(o); }).then(function () { return gathered(p); }).then(function () {
      return fetch('offer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sdp: p.localDescription.sdp }), cache: 'no-store' });
    }).then(function (r) {
      if (r.status === 404 || r.status === 429) { wanted = false; link(false, 'NOT PAIRED'); notice('<b>This code is old.</b> On your PC, open the camera screen and scan the new QR code.'); return null; }
      if (!r.ok) throw new Error('busy');
      return r.json();
    }).then(function (a) {
      if (a && p === pc) return p.setRemoteDescription({ type: 'answer', sdp: a.sdp });
    }).catch(function () {
      if (p !== pc) return;
      tries += 1;
      link(false, 'LOOKING FOR PC');
      if (tries >= 2) notice("<b>Can't reach your PC.</b> Check that LevelUp is open and this phone is on the same Wi-Fi. It keeps trying.");
      later(Math.min(10000, 2000 * tries));
    });
  }
  function openCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      notice('<b>This page can\\'t use the camera.</b> Open it from the QR code (it starts with https://) in Safari or Chrome.');
      return Promise.reject(new Error('insecure'));
    }
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } }).then(function (s) {
      stream = s; video.srcObject = s; showFlip(); shown = -1; applyTurn(); live(true); return video.play().catch(function () {});
    });
  }
  function start() {
    askMotion();
    wanted = true; notice('');
    openCamera().then(function () { document.body.classList.add('on'); chip(); awake(true); connect(); setTimeout(calibrate, 800); }).catch(function (e) {
      wanted = false;
      if (e && e.name === 'NotAllowedError') notice('<b>Camera is blocked for this page.</b> Allow it in your browser\\'s site settings for this address, then tap Start camera again.');
      else if (e && e.message !== 'insecure') notice("<b>The camera didn't start.</b> Close other apps using it and try again.");
    });
  }
  function stop() {
    wanted = false; if (retry !== null) { clearTimeout(retry); retry = null; }
    closePc(); awake(false); poke();
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    drawing = false; sender = null;
    stream = null; video.srcObject = null; live(false); document.body.classList.remove('on'); link(false, 'STOPPED');
    $('tip').className = 'tip'; $('tip').textContent = 'Stopped. Your PC goes back to its own camera.';
  }
  $('go').addEventListener('click', start);
  $('stop').addEventListener('click', stop);
  $('flip').addEventListener('click', function () {
    facing = facing === 'user' ? 'environment' : 'user';
    store.set('facing', facing);
    openCamera().then(connect).catch(function () { notice("<b>That camera didn't start.</b> Try flipping back."); });
  });
  $('turn').addEventListener('click', function () {
    manual = (manual + 90) % 360;
    store.set('turn', manual);
    applyTurn();
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && wanted) { awake(true); if (!pc || pc.connectionState !== 'connected') connect(); } });
})();
</script>
</body>
</html>`
