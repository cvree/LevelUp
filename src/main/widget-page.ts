/**
 * The stream widget page (Streamlabs Desktop / OBS browser source). Self-contained: inline styles and script,
 * the app's own font from /font.woff2, live state from /events. Neon look; hype moments in cyan.
 * Suggested browser source size: 960 × 240, transparent background.
 */
export const WIDGET_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>LevelUp widget</title>
<style>
@font-face { font-family: "LU Display"; src: url("/font.woff2") format("woff2"); font-weight: 700; }
:root {
  --ink: hsl(113 40% 6%); --ink-2: hsl(113 32% 9%); --line: hsl(113 16% 23%); --mist: hsl(100 10% 68%); --paper: hsl(90 30% 94%);
  --accent: hsl(113 98% 68%); --hype: hsl(180 100% 68%); --moon: hsl(160 70% 70%); --ember: hsl(28 100% 64%);
  --display: "LU Display", "Bahnschrift", "Arial Narrow", sans-serif; --mono: "Consolas", ui-monospace, monospace;
}
* { box-sizing: border-box; }
html, body { margin: 0; background: transparent; overflow: hidden; }
body { font-family: var(--display); color: var(--paper); text-transform: uppercase; }
.card { position: relative; width: 940px; height: 220px; margin: 10px; display: grid; grid-template-columns: 200px 1fr 170px; gap: 22px; align-items: center;
  padding: 18px 22px; border-radius: 10px; background: linear-gradient(180deg, color-mix(in srgb, var(--accent) 5%, var(--ink-2)), color-mix(in srgb, var(--ink) 92%, transparent));
  border: 1px solid color-mix(in srgb, var(--accent) 22%, var(--line)); box-shadow: 0 0 40px -14px color-mix(in srgb, var(--accent) 70%, transparent); overflow: hidden; }
.card::after { content: ""; position: absolute; inset: 0; pointer-events: none; opacity: .08; mix-blend-mode: overlay;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>"); }
.ring { position: relative; width: 184px; height: 184px; }
.ring svg { position: absolute; inset: 0; }
.ring .track { fill: none; stroke: color-mix(in srgb, var(--accent) 14%, transparent); stroke-width: 9; }
.ring .arc { fill: none; stroke: var(--accent); stroke-width: 9; stroke-linecap: round; filter: drop-shadow(0 0 7px var(--accent)); transition: stroke-dashoffset .35s ease-out; }
.ring .n { position: absolute; inset: 0; display: grid; place-items: center; font-size: 84px; line-height: 1; text-shadow: 0 0 24px color-mix(in srgb, var(--accent) 70%, transparent); }
.ring .n.pop { animation: pop 420ms cubic-bezier(.2,.9,.3,1.3); }
.ring .of { position: absolute; left: 0; right: 0; bottom: 30px; text-align: center; font: 600 12px/1 var(--mono); letter-spacing: .16em; color: var(--mist); }
@keyframes pop { 0% { transform: scale(1.6); color: var(--hype); text-shadow: 0 0 40px var(--hype); } 100% { transform: scale(1); } }
.mid { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.top { display: flex; align-items: baseline; gap: 14px; }
.brand { font-size: 18px; letter-spacing: .05em; } .brand b { color: var(--accent); text-shadow: 0 0 14px var(--accent); }
.phase { font-size: 34px; line-height: 1; white-space: nowrap; }
.phase.ready { color: var(--accent); text-shadow: 0 0 24px var(--accent); }
.slots { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.slot { padding: 7px 12px; background: color-mix(in srgb, var(--accent) 6%, var(--ink-2)); clip-path: polygon(3px 0, 100% 0, calc(100% - 3px) 100%, 0 100%);
  font: 600 11px/1 var(--mono); letter-spacing: .16em; color: var(--mist); border-bottom: 3px solid transparent; }
.slot.on { color: var(--paper); border-color: currentColor; } .slot.f.on { color: var(--moon); } .slot.m.on { color: var(--ember); }
.slot.done { color: var(--ink); background: var(--accent); }
.stats { display: flex; align-items: center; gap: 18px; }
.lv { font-size: 30px; } .xp { flex: 1; height: 8px; border-radius: 4px; background: var(--line); overflow: hidden; min-width: 80px; }
.xp i { display: block; height: 100%; background: var(--hype); box-shadow: 0 0 10px var(--hype); transition: width .5s ease; }
.streak { display: flex; align-items: center; gap: 6px; font-size: 26px; } .streak svg path { fill: var(--line); } .streak.lit svg path { fill: var(--ember); }
.quota { font: 600 13px/1.2 var(--mono); color: var(--mist); letter-spacing: .06em; } .quota.met { color: var(--hype); }
.fighter { width: 170px; height: 200px; }
.fighter .bones { fill: none; stroke: var(--accent); stroke-linecap: round; stroke-linejoin: round; filter: drop-shadow(0 0 6px var(--accent)); }
.fighter .fist { fill: var(--accent); stroke: none; }
.fighter ellipse { fill: var(--hype); filter: drop-shadow(0 0 8px var(--hype)); transition: rx .9s, ry .9s, opacity .9s; }
.alert { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; opacity: 0; }
.alert span { font-size: 92px; letter-spacing: .02em; color: var(--hype); text-shadow: 0 0 30px var(--hype), 0 0 4px var(--hype); padding: 0 30px; background: color-mix(in srgb, var(--ink) 80%, transparent); transform: skewX(-6deg); }
.alert.ready span { color: var(--accent); text-shadow: 0 0 30px var(--accent); }
.alert.show { animation: alert 2.4s cubic-bezier(.2,.8,.2,1) both; }
@keyframes alert { 0% { opacity: 0; transform: scale(1.25); } 10% { opacity: 1; transform: scale(1); } 80% { opacity: 1; } 100% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .ring .n.pop, .alert.show { animation-duration: 1ms; } .alert.show { animation: none; opacity: 1; } }
</style>
</head>
<body>
<div class="card" id="card">
  <div class="ring">
    <svg viewBox="0 0 100 100"><circle class="track" cx="50" cy="50" r="44"/><circle class="arc" id="arc" cx="50" cy="50" r="44" transform="rotate(-90 50 50)"/></svg>
    <div class="n" id="n">0</div><div class="of" id="of">READY CHECK</div>
  </div>
  <div class="mid">
    <div class="top"><div class="brand">LEVEL <b>UP</b></div><div class="phase" id="phase">WAITING</div></div>
    <div class="slots"><div class="slot f" id="sf">FOCUS</div><div class="slot m" id="sm">MOVE</div><div class="slot p" id="sp">PLAY</div></div>
    <div class="stats">
      <div class="lv" id="lv">LV 1</div><div class="xp"><i id="xp" style="width:0%"></i></div>
      <div class="streak" id="streak"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M12 2c1 3.5 5 5.6 5 10.5A5 5 0 0 1 12 18a5 5 0 0 1-5-5.5c0-2 1-3.4 2.2-4.6.2 1.6 1 2.6 2 3C11 8 11.2 4.8 12 2Z"/></svg><span id="sn">0</span></div>
    </div>
    <div class="quota" id="quota">0/30 REPS TODAY</div>
  </div>
  <svg class="fighter" id="fighter" viewBox="0 0 200 244"></svg>
  <div class="alert" id="alert"><span id="alertText"></span></div>
</div>
<script>
(function () {
  var MUSCLES = [
    ['arms',55,61,8,22,5,15,-8],['arms',145,61,8,22,5,15,8],['arms',43,44,4,9,7,14,6],['arms',157,44,4,9,7,14,-6],
    ['chest',87,85,10,20,6,14,0],['chest',113,85,10,20,6,14,0],['core',100,116,7,16,14,26,0],
    ['legs',83,166,6,16,16,28,6],['legs',117,166,6,16,16,28,-6],['legs',78,212,4,10,8,15,3],['legs',122,212,4,10,8,15,-3]
  ];
  var NS = 'http://www.w3.org/2000/svg';
  var fighter = document.getElementById('fighter');
  var ellipses = MUSCLES.map(function (m) {
    var g = document.createElementNS(NS, 'g'); g.setAttribute('transform', 'rotate(' + m[7] + ' ' + m[1] + ' ' + m[2] + ')');
    var e = document.createElementNS(NS, 'ellipse'); e.setAttribute('cx', m[1]); e.setAttribute('cy', m[2]); g.appendChild(e); fighter.appendChild(g); return e;
  });
  var bones = document.createElementNS(NS, 'g'); bones.setAttribute('class', 'bones'); bones.setAttribute('stroke-width', '6');
  bones.innerHTML = '<circle cx="100" cy="36" r="15"/><path d="M100 51 V140 M70 70 H130 M70 70 L40 64 L45 26 M130 70 L160 64 L155 26 M100 140 L86 142 L80 190 L76 234 M100 140 L114 142 L120 190 L124 234"/><circle class="fist" cx="45" cy="23" r="5"/><circle class="fist" cx="155" cy="23" r="5"/>';
  fighter.appendChild(bones);
  var $ = function (id) { return document.getElementById(id); };
  var C = 2 * Math.PI * 44; $('arc').setAttribute('stroke-dasharray', C); $('arc').setAttribute('stroke-dashoffset', C);
  var last = null;
  function clock(ms) { var s = Math.max(0, Math.round(ms / 1000)); var m = Math.floor(s / 60); s = s % 60; return m + ':' + (s < 10 ? '0' : '') + s; }
  function alertNow(text, cls) {
    var a = $('alert'); $('alertText').textContent = text; a.className = 'alert ' + (cls || ''); void a.offsetWidth; a.className = 'alert show ' + (cls || '');
  }
  function render(s) {
    if (!s) return;
    var counting = s.phase === 'move' || s.phase === 'ready';
    $('n').textContent = counting ? s.count : (s.phase === 'focus' ? clock(s.focusRemainingMs || 0) : '0');
    $('n').style.fontSize = counting ? '' : (s.phase === 'focus' ? '46px' : '');
    $('of').textContent = counting ? 'OF ' + s.target + ' ' + s.unit : (s.phase === 'focus' ? 'FOCUS LEFT' : 'READY CHECK');
    var done = counting && s.target ? Math.min(1, s.count / s.target) : (s.phase === 'focus' && s.focusTotalMs ? 1 - (s.focusRemainingMs || 0) / s.focusTotalMs : 0);
    $('arc').setAttribute('stroke-dashoffset', C * (1 - done));
    var phaseText = { idle: 'WAITING', focus: 'FOCUS', review: 'FOCUS DONE', move: 'MOVE · ' + s.exercise, ready: 'READY.' }[s.phase] || '';
    $('phase').textContent = phaseText; $('phase').className = 'phase' + (s.phase === 'ready' ? ' ready' : '');
    var order = ['focus', 'review', 'move', 'ready'], at = order.indexOf(s.phase);
    $('sf').className = 'slot f' + (s.phase === 'focus' ? ' on' : at > 0 ? ' done' : '');
    $('sm').className = 'slot m' + (s.phase === 'move' ? ' on' : at > 2 ? ' done' : '');
    $('sp').className = 'slot p' + (s.phase === 'ready' ? ' done' : '');
    $('lv').textContent = 'LV ' + s.level;
    $('xp').style.width = Math.round(100 * s.xpIntoLevel / Math.max(1, s.xpForNextLevel)) + '%';
    $('sn').textContent = s.streak; $('streak').className = 'streak' + (s.streak > 0 ? ' lit' : '');
    $('quota').textContent = s.quotaReps + '/' + s.quota + ' REPS TODAY' + (s.quotaReps >= s.quota ? ' · QUOTA DONE' : '');
    $('quota').className = 'quota' + (s.quotaReps >= s.quota ? ' met' : '');
    ellipses.forEach(function (e, i) {
      var m = MUSCLES[i], g = s.fighter[m[0]] || 0;
      e.style.rx = (m[3] + (m[4] - m[3]) * g) + 'px'; e.style.ry = (m[5] + (m[6] - m[5]) * g) + 'px'; e.style.opacity = 0.3 + 0.6 * g;
    });
    if (last) {
      if (counting && s.count > last.count) { var n = $('n'); n.classList.remove('pop'); void n.offsetWidth; n.classList.add('pop'); }
      if (s.level > last.level) alertNow('LEVEL UP · LV ' + s.level);
      else if (s.level < last.level) alertNow('LEVEL DOWN · LV ' + s.level);
      else if (s.quotaReps >= s.quota && last.quotaReps < last.quota) alertNow('QUOTA SMASHED');
      else if (s.phase === 'ready' && last.phase !== 'ready') alertNow('READY.', 'ready');
    }
    last = s;
  }
  var es = new EventSource('/events');
  es.onmessage = function (ev) { try { render(JSON.parse(ev.data)); } catch (e) {} };
})();
</script>
</body>
</html>`
