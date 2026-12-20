/**
 * The phone camera page, opened from the QR code on the camera screen. It asks for the phone's camera and sends it
 * to LevelUp on the same Wi-Fi with WebRTC (no STUN/TURN, so it can only reach the home network). One big button,
 * keeps the screen awake while it streams, and reconnects by itself. The picture follows the phone when it turns
 * (portrait or landscape); with rotation lock on, "Turn picture" rotates what the PC gets in 90° steps. Self-contained, Neon look, relative paths only.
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
video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
video { transform: rotate(var(--rot, 0deg)) scaleX(var(--flip, 1)); }
.say { position: relative; padding: 18px; text-align: center; font: 500 16px/1.45 system-ui, sans-serif; color: var(--mist); }
.say b { display: block; font-family: var(--display); font-size: 28px; line-height: 1.1; color: var(--paper); text-transform: uppercase; margin-bottom: 6px; }
.view.live .say { display: none; }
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
@media (orientation: landscape) and (max-height: 500px) { body { flex-direction: row; flex-wrap: wrap; } .view { flex: 1 1 60%; min-height: 70dvh; } .side { flex: 1 1 30%; } }
@media (prefers-reduced-motion: reduce) { .link.on i { animation: none; } }
</style>
</head>
<body>
<div class="top"><div class="brand">LEVEL <b>UP</b> CAM</div><div class="link" id="link"><i></i><span id="linkText">READY</span></div></div>
<div class="view" id="view">
  <video id="video" playsinline muted autoplay></video>
  <div class="say" id="say"><b>Your phone is the camera</b>Tap the button, then allow the camera. The picture goes to your PC over your Wi-Fi and nowhere else.</div>
</div>
<div class="side">
<div class="notice" id="notice" role="status"></div>
<button class="go" id="go">Start camera</button>
<div class="row"><button id="flip">Flip camera</button><button id="turn" aria-label="Turn picture 90 degrees">Turn picture</button><button id="stop">Stop</button></div>
<div class="tip" id="tip">Prop it up sideways, 2–3 m away, side-on to you, around hip height.</div>
<details>
  <summary>How to set it up</summary>
  <ol>
    <li><b>Same Wi-Fi.</b> Phone and PC on the same home network (not a guest network, and VPN off).</li>
    <li><b>Sideways.</b> Lean the phone on something, long side flat, about 2–3 m away, side-on to you, around hip height. Your whole body should fit.</li>
    <li><b>Turning.</b> The picture turns with the phone. If rotation lock is on, tap <b>Turn picture</b> until your PC shows you upright.</li>
    <li><b>Keep this page open.</b> The screen stays on while it streams. Plug in for long sessions.</li>
  </ol>
  <b>Not connecting?</b>
  <ul>
    <li>Check LevelUp is open on the PC and Phone camera is on (camera setup → Use your phone as a camera).</li>
    <li>When Windows asked about LevelUp, it needs <b>Private networks</b> allowed. If you missed it: Windows Security → Firewall → Allow an app.</li>
    <li>Scan the code again if you made a new one on the PC.</li>
  </ul>
</details>
</div>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var video = $('video'), stream = null, pc = null, facing = 'environment', wake = null, retry = null, wanted = false, tries = 0;
  // Rotation lock fallback: 0/90/180/270° clockwise. At 0 the camera track goes out as is; otherwise frames are
  // redrawn turned on a canvas (on the phone only) and that canvas is what the PC receives.
  var rot = 0, canvas = null, canvasTrack = null, sender = null, drawing = false;
  function drawLoop() {
    if (!drawing) return;
    var w = video.videoWidth, h = video.videoHeight;
    if (w && h) {
      var side = rot === 90 || rot === 270;
      var cw = side ? h : w, ch = side ? w : h;
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      var ctx = canvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.translate(cw / 2, ch / 2); ctx.rotate(rot * Math.PI / 180);
      ctx.drawImage(video, -w / 2, -h / 2, w, h);
    }
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(drawLoop); else setTimeout(drawLoop, 33);
  }
  function outTrack() {
    var cam = stream && stream.getVideoTracks()[0];
    if (rot === 0 || !cam) { drawing = false; return cam; }
    if (!canvas) { canvas = document.createElement('canvas'); canvasTrack = canvas.captureStream(30).getVideoTracks()[0]; }
    if (!drawing) { drawing = true; drawLoop(); }
    return canvasTrack;
  }
  function showRot() {
    video.style.setProperty('--rot', rot + 'deg');
    video.style.setProperty('--flip', facing === 'user' ? '-1' : '1');
    checkShape();
  }
  // Push-ups and friends need a wide picture: say so when what the PC gets is tall.
  function checkShape() {
    var w = video.videoWidth, h = video.videoHeight;
    if (!w || !h || !document.body.className) return;
    var tall = (rot === 90 || rot === 270) ? w > h : h > w;
    var t = $('tip');
    if (tall) { t.className = 'tip warn'; t.textContent = 'The picture is tall. Turn your phone sideways, or tap Turn picture if rotation lock is on.'; }
    else if (t.className !== 'tip') { t.className = 'tip'; t.textContent = pc && pc.connectionState === 'connected' ? 'Live. Keep this page open; your PC counts the reps.' : 'Prop it up sideways, 2–3 m away, side-on to you, around hip height.'; }
  }
  video.addEventListener('resize', checkShape);
  function link(on, text) { $('link').className = 'link' + (on ? ' on' : ''); $('linkText').textContent = text; }
  function notice(html) { var n = $('notice'); n.innerHTML = html || ''; n.className = 'notice' + (html ? ' show' : ''); }
  function live(on) { $('view').className = 'view' + (on ? ' live' : ''); }
  function awake(on) {
    if (on && !wake && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (w) { wake = w; w.addEventListener('release', function () { wake = null; }); }).catch(function () {});
    if (!on && wake) { wake.release().catch(function () {}); wake = null; }
  }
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
      if (s === 'connected') { tries = 0; link(true, 'LIVE ON PC'); notice(''); $('tip').className = 'tip'; $('tip').textContent = 'Live. Keep this page open; your PC counts the reps.'; checkShape(); }
      if (s === 'failed' || s === 'disconnected' || s === 'closed') { link(false, 'RECONNECTING'); later(2000); }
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
      stream = s; video.srcObject = s; showRot(); live(true); return video.play().catch(function () {});
    });
  }
  function start() {
    wanted = true; notice('');
    openCamera().then(function () { document.body.className = 'on'; awake(true); connect(); }).catch(function (e) {
      wanted = false;
      if (e && e.name === 'NotAllowedError') notice('<b>Camera is blocked for this page.</b> Allow it in your browser\\'s site settings for this address, then tap Start camera again.');
      else if (e && e.message !== 'insecure') notice("<b>The camera didn't start.</b> Close other apps using it and try again.");
    });
  }
  function stop() {
    wanted = false; if (retry !== null) { clearTimeout(retry); retry = null; }
    closePc(); awake(false);
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    drawing = false; sender = null;
    stream = null; video.srcObject = null; live(false); document.body.className = ''; link(false, 'STOPPED');
    $('tip').className = 'tip'; $('tip').textContent = 'Stopped. Your PC goes back to its own camera.';
  }
  $('go').addEventListener('click', start);
  $('stop').addEventListener('click', stop);
  $('flip').addEventListener('click', function () {
    facing = facing === 'user' ? 'environment' : 'user';
    openCamera().then(connect).catch(function () { notice("<b>That camera didn't start.</b> Try flipping back."); });
  });
  $('turn').addEventListener('click', function () {
    rot = (rot + 90) % 360;
    showRot();
    var t = outTrack();
    if (sender && t) sender.replaceTrack(t).catch(function () { connect(); });
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && wanted) { awake(true); if (!pc || pc.connectionState !== 'connected') connect(); } });
})();
</script>
</body>
</html>`
