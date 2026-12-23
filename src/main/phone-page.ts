/**
 * The phone view page: opened on a phone on the same Wi-Fi from the QR code in Settings → Phone, and kept on the
 * Home Screen like an app. Self-contained (inline styles and script, the app's own font), reads /state about once
 * a second while it's on screen, and stops when the phone locks or the page is hidden. Text only. Neon look.
 * Every path is relative, so it stays under the secret pairing path.
 */
export const PHONE_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="LevelUp">
<meta name="theme-color" content="#0b140a">
<meta name="referrer" content="no-referrer">
<link rel="manifest" href="app.webmanifest">
<link rel="apple-touch-icon" href="icon.png">
<title>LevelUp</title>
<style>
@font-face { font-family: "LU Display"; src: url("font.woff2") format("woff2"); font-weight: 700; }
:root {
  --ink: hsl(113 40% 6%); --ink-2: hsl(113 32% 9%); --line: hsl(113 16% 23%); --mist: hsl(100 10% 68%); --paper: hsl(90 30% 94%);
  --accent: hsl(113 98% 68%); --hype: hsl(180 100% 68%); --moon: hsl(160 70% 70%); --ember: hsl(28 100% 64%);
  --display: "LU Display", "Bahnschrift", "Arial Narrow", system-ui, sans-serif; --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
}
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html, body { margin: 0; min-height: 100%; background: var(--ink); }
body { font-family: var(--display); color: var(--paper); text-transform: uppercase; -webkit-font-smoothing: antialiased;
  padding: calc(env(safe-area-inset-top) + 14px) 18px calc(env(safe-area-inset-bottom) + 18px);
  background: radial-gradient(120% 60% at 50% 0%, color-mix(in srgb, var(--accent) 9%, var(--ink)), var(--ink) 70%); }
.top { display: flex; justify-content: space-between; align-items: center; }
.brand { font-size: 20px; letter-spacing: .05em; } .brand b { color: var(--accent); text-shadow: 0 0 14px var(--accent); }
.link { display: flex; align-items: center; gap: 7px; font: 600 11px/1 var(--mono); letter-spacing: .14em; color: var(--mist); }
.link i { width: 8px; height: 8px; border-radius: 50%; background: var(--line); }
.link.on i { background: var(--accent); box-shadow: 0 0 8px var(--accent); }
.hero { display: grid; place-items: center; margin: 22px 0 8px; }
.ring { position: relative; width: min(72vw, 300px); aspect-ratio: 1; }
.ring svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.ring .track { fill: none; stroke: color-mix(in srgb, var(--accent) 14%, transparent); stroke-width: 7; }
.ring .arc, .ring .glow { fill: none; stroke: var(--accent); stroke-width: 7; stroke-linecap: round; transition: stroke-dashoffset .35s ease-out; }
.ring .glow { stroke-width: 15; opacity: .18; }
.ring .n { position: absolute; inset: 0; display: grid; place-items: center; font-size: min(26vw, 108px); line-height: 1; text-shadow: 0 0 24px color-mix(in srgb, var(--accent) 70%, transparent); }
.ring .n.clock { font-size: min(15vw, 62px); }
.ring .n.pop { animation: pop 420ms cubic-bezier(.2,.9,.3,1.3); }
.ring .of { position: absolute; left: 0; right: 0; bottom: 22%; text-align: center; font: 600 12px/1 var(--mono); letter-spacing: .16em; color: var(--mist); }
@keyframes pop { 0% { transform: scale(1.5); color: var(--hype); text-shadow: 0 0 40px var(--hype); } 100% { transform: scale(1); } }
.phase { text-align: center; font-size: 34px; line-height: 1.05; margin-top: 10px; }
.phase.ready { color: var(--accent); text-shadow: 0 0 24px var(--accent); }
.hint { text-align: center; text-transform: none; font: 500 15px/1.4 system-ui, sans-serif; color: var(--mist); margin: 6px 0 18px; }
.slots { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-bottom: 14px; }
.slot { padding: 10px 0; text-align: center; background: color-mix(in srgb, var(--accent) 6%, var(--ink-2)); clip-path: polygon(3px 0, 100% 0, calc(100% - 3px) 100%, 0 100%);
  font: 600 12px/1 var(--mono); letter-spacing: .16em; color: var(--mist); border-bottom: 3px solid transparent; }
.slot.on { color: var(--paper); border-color: currentColor; } .slot.f.on { color: var(--moon); } .slot.m.on { color: var(--ember); }
.slot.done { color: var(--ink); background: var(--accent); }
.cards { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.card { padding: 14px; border-radius: 6px; background: var(--ink-2); border: 1px solid color-mix(in srgb, var(--accent) 16%, var(--line)); }
.card.wide { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 120px; align-items: center; gap: 10px; }
.k { font: 600 11px/1 var(--mono); letter-spacing: .16em; color: var(--mist); }
.v { font-size: 30px; line-height: 1.1; margin-top: 6px; }
.bar { height: 8px; border-radius: 4px; background: var(--line); overflow: hidden; margin-top: 10px; }
.bar i { display: block; height: 100%; width: 0; background: var(--accent); box-shadow: 0 0 10px var(--accent); transition: width .5s ease; }
.bar.xp i { background: var(--hype); box-shadow: 0 0 10px var(--hype); }
.met .v { color: var(--hype); }
.streak .v { color: var(--line); } .streak.lit .v { color: var(--ember); text-shadow: 0 0 14px color-mix(in srgb, var(--ember) 60%, transparent); }
.fighter { width: 120px; height: 146px; }
.fighter .bones { fill: none; stroke: var(--accent); stroke-linecap: round; stroke-linejoin: round; filter: drop-shadow(0 0 5px var(--accent)); }
.fighter .fist { fill: var(--accent); stroke: none; }
.fighter ellipse { fill: var(--hype); filter: drop-shadow(0 0 6px var(--hype)); transition: rx .9s, ry .9s, opacity .9s; }
.chal { margin-top: 10px; color: var(--hype); font: 600 13px/1.3 var(--mono); letter-spacing: .06em; }
.notice { display: none; margin-top: 14px; padding: 14px; border-radius: 6px; border: 1px solid var(--ember); background: color-mix(in srgb, var(--ember) 8%, var(--ink));
  text-transform: none; font: 500 15px/1.45 system-ui, sans-serif; }
.notice.show { display: block; } .notice b { color: var(--ember); }
.stale .hero, .stale .phase, .stale .hint, .stale .slots, .stale .cards { opacity: .4; }
@media (prefers-reduced-motion: reduce) { .ring .n.pop { animation: none; } .ring .arc, .ring .glow, .bar i, .fighter ellipse { transition: none; } }
</style>
</head>
<body>
<div class="top"><div class="brand">LEVEL <b>UP</b></div><div class="link" id="link"><i></i><span id="linkText">CONNECTING</span></div></div>
<div class="notice" id="notice" role="status"></div>
<div class="hero">
  <div class="ring">
    <svg viewBox="0 0 100 100"><circle class="track" cx="50" cy="50" r="45"/><circle class="glow" id="glow" cx="50" cy="50" r="45" transform="rotate(-90 50 50)"/><circle class="arc" id="arc" cx="50" cy="50" r="45" transform="rotate(-90 50 50)"/></svg>
    <div class="n" id="n">–</div><div class="of" id="of">READY CHECK</div>
  </div>
</div>
<div class="phase" id="phase">LOOKING FOR YOUR PC</div>
<div class="hint" id="hint">One second.</div>
<div class="slots"><div class="slot f" id="sf">FOCUS</div><div class="slot m" id="sm">MOVE</div><div class="slot p" id="sp">PLAY</div></div>
<div class="cards">
  <div class="card" id="quotaCard"><div class="k">TODAY</div><div class="v" id="quota">0/0</div><div class="bar"><i id="quotaBar"></i></div></div>
  <div class="card streak" id="streak"><div class="k">STREAK</div><div class="v" id="sn">0 DAYS</div></div>
  <div class="card wide">
    <div><div class="k">LEVEL</div><div class="v" id="lv">LV 1</div><div class="bar xp"><i id="xp"></i></div><div class="chal" id="chal"></div></div>
    <svg class="fighter" id="fighter" viewBox="0 0 200 244" aria-hidden="true"></svg>
  </div>
</div>
<script>
(function () {
  var MUSCLES = [
    ['arms',55,61,8,22,5,15,-8],['arms',145,61,8,22,5,15,8],['arms',43,44,4,9,7,14,6],['arms',157,44,4,9,7,14,-6],
    ['chest',87,85,10,20,6,14,0],['chest',113,85,10,20,6,14,0],['core',100,116,7,16,14,26,0],
    ['legs',83,166,6,16,16,28,6],['legs',117,166,6,16,16,28,-6],['legs',78,212,4,10,8,15,3],['legs',122,212,4,10,8,15,-3]
  ];
  var NS = 'http://www.w3.org/2000/svg';
  var $ = function (id) { return document.getElementById(id); };
  var fighter = $('fighter');
  var ellipses = MUSCLES.map(function (m) {
    var g = document.createElementNS(NS, 'g'); g.setAttribute('transform', 'rotate(' + m[7] + ' ' + m[1] + ' ' + m[2] + ')');
    var e = document.createElementNS(NS, 'ellipse'); e.setAttribute('cx', m[1]); e.setAttribute('cy', m[2]); g.appendChild(e); fighter.appendChild(g); return e;
  });
  var bones = document.createElementNS(NS, 'g'); bones.setAttribute('class', 'bones'); bones.setAttribute('stroke-width', '7');
  bones.innerHTML = '<circle cx="100" cy="36" r="15"/><path d="M100 51 V140 M70 70 H130 M70 70 L40 64 L45 26 M130 70 L160 64 L155 26 M100 140 L86 142 L80 190 L76 234 M100 140 L114 142 L120 190 L124 234"/><circle class="fist" cx="45" cy="23" r="5"/><circle class="fist" cx="155" cy="23" r="5"/>';
  fighter.appendChild(bones);
  var C = 2 * Math.PI * 45;
  function arc(off) { ['arc', 'glow'].forEach(function (id) { $(id).setAttribute('stroke-dasharray', C); $(id).setAttribute('stroke-dashoffset', off); }); }
  arc(C);
  var last = null, misses = 0, timer = null;
  function clock(ms) { var s = Math.max(0, Math.round(ms / 1000)); var m = Math.floor(s / 60); s = s % 60; return m + ':' + (s < 10 ? '0' : '') + s; }
  function link(on, text) { $('link').className = 'link' + (on ? ' on' : ''); $('linkText').textContent = text; }
  function notice(html) { var n = $('notice'); n.innerHTML = html || ''; n.className = 'notice' + (html ? ' show' : ''); document.body.className = html ? 'stale' : ''; }
  var HINT = {
    idle: 'Start a ready check on your PC. This updates by itself.',
    focus: 'Heads down. Your phone can stay face down too.',
    review: 'Focus done. Your set is up next on the PC.',
    move: 'Get in front of the camera. Every rep counts here live.',
    ready: 'Done. Go play.'
  };
  function render(s) {
    var counting = s.phase === 'move' || s.phase === 'ready';
    var n = $('n');
    n.textContent = counting ? s.count : (s.phase === 'focus' ? clock(s.focusRemainingMs || 0) : s.quotaReps);
    n.className = 'n' + (s.phase === 'focus' ? ' clock' : '');
    $('of').textContent = counting ? 'OF ' + s.target + ' ' + s.unit : (s.phase === 'focus' ? 'FOCUS LEFT' : 'REPS TODAY');
    var done = counting && s.target ? Math.min(1, s.count / s.target) : (s.phase === 'focus' && s.focusTotalMs ? 1 - (s.focusRemainingMs || 0) / s.focusTotalMs : Math.min(1, s.quotaReps / Math.max(1, s.quota)));
    arc(C * (1 - done));
    var owed = !counting && s.phase !== 'focus' ? s.owed : null;
    $('phase').textContent = owed ? 'SET OWED: ' + owed.reps + ' ' + owed.unit : { idle: 'READY CHECK WAITING', focus: 'FOCUS', review: 'FOCUS DONE', move: 'MOVE · ' + s.exercise, ready: 'READY.' }[s.phase] || '';
    $('phase').className = 'phase' + (s.phase === 'ready' ? ' ready' : '');
    $('hint').textContent = owed ? 'Your PC is ringing. Get in front of the camera.' : HINT[s.phase] || '';
    var order = ['focus', 'review', 'move', 'ready'], at = order.indexOf(s.phase);
    $('sf').className = 'slot f' + (s.phase === 'focus' ? ' on' : at > 0 ? ' done' : '');
    $('sm').className = 'slot m' + (s.phase === 'move' ? ' on' : at > 2 ? ' done' : '');
    $('sp').className = 'slot p' + (s.phase === 'ready' ? ' done' : '');
    var met = s.quotaReps >= s.quota;
    $('quota').textContent = s.quotaReps + '/' + s.quota; $('quotaCard').className = 'card' + (met ? ' met' : '');
    $('quotaBar').style.width = Math.min(100, Math.round(100 * s.quotaReps / Math.max(1, s.quota))) + '%';
    $('sn').textContent = s.streak + (s.streak === 1 ? ' DAY' : ' DAYS'); $('streak').className = 'card streak' + (s.streak > 0 ? ' lit' : '');
    $('lv').textContent = 'LV ' + s.level;
    $('xp').style.width = Math.round(100 * s.xpIntoLevel / Math.max(1, s.xpForNextLevel)) + '%';
    // Viewer names are plain text (textContent), never markup.
    $('chal').textContent = s.challenge ? 'NEXT: ' + s.challenge.viewer.toUpperCase() + ' · ' + s.challenge.reps + ' ' + s.challenge.exercise.toUpperCase() : '';
    ellipses.forEach(function (e, i) {
      var m = MUSCLES[i], g = s.fighter[m[0]] || 0;
      e.style.rx = (m[3] + (m[4] - m[3]) * g) + 'px'; e.style.ry = (m[5] + (m[6] - m[5]) * g) + 'px'; e.style.opacity = g > 0 ? 0.55 + 0.4 * g : 0;
    });
    if (last && counting && s.count > last.count) { n.classList.remove('pop'); void n.offsetWidth; n.classList.add('pop'); }
    last = s;
  }
  function poll() {
    timer = null;
    fetch('state', { cache: 'no-store' }).then(function (r) {
      if (r.status === 404 || r.status === 429) {
        link(false, 'NOT PAIRED');
        notice('<b>This pairing code is old.</b> On your PC, open LevelUp → Settings → Phone and scan the QR code again.');
        return null;
      }
      return r.json();
    }).then(function (s) {
      if (s === null) return;
      misses = 0; link(true, 'LIVE'); notice('');
      if (s) render(s);
      else { $('phase').textContent = 'READY CHECK WAITING'; $('hint').textContent = 'Open LevelUp on your PC to see your day here.'; }
      next(1000);
    }).catch(function () {
      misses += 1;
      if (misses >= 3) {
        link(false, 'OFFLINE');
        notice("<b>Can't reach your PC.</b> Check that LevelUp is open and this phone is on the same Wi-Fi. It reconnects by itself.");
      }
      next(Math.min(10000, 1000 * misses));
    });
  }
  function next(ms) { if (timer === null && !document.hidden) timer = setTimeout(poll, ms); }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (timer !== null) { clearTimeout(timer); timer = null; } }
    else next(0);
  });
  next(0);
})();
</script>
</body>
</html>`

/** Home Screen manifest. start_url "./" resolves under the pairing path, so the icon opens straight to your view. */
export function phoneManifest(): string {
  return JSON.stringify({
    name: 'LevelUp',
    short_name: 'LevelUp',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: '#0b140a',
    theme_color: '#0b140a',
    icons: [{ src: 'icon.png', sizes: '512x512', type: 'image/png', purpose: 'any' }]
  })
}
