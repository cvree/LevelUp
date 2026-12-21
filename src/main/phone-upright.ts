/**
 * Auto-upright for the phone camera, as plain browser JavaScript for the phone page (it runs on the phone, not
 * here). The phone's motion sensor says which way is down; the screen says which way the browser already turned
 * the picture. The difference is how far the picture still has to turn for the PC to see the user upright, with
 * rotation lock on or off, in portrait or landscape, upside down, all the time.
 *
 * Kept as a string so the page stays one self-contained file; unit-tested by evaluating it (phone-upright.test.ts).
 *
 * luUpright(state, sample) → state
 *   state:  { turn, cand, since, flat, sign }   turn = degrees clockwise (0/90/180/270) the picture is turned now
 *   sample: { x, y, z, screen, t }               x/y/z = accelerationIncludingGravity, screen = screen angle (deg),
 *                                                t = time in ms
 * A new turn has to hold for STEADY_MS before it's used, so walking past or picking the phone up doesn't make the
 * picture spin. Lying flat (more than 60° from upright) or in between two sides (more than 35° off) changes nothing.
 *
 * luCalibrate(sign, sample) → sign
 *   Browsers have disagreed about the sign of the gravity reading. Whenever the screen has just turned by itself,
 *   or the phone is held upright, the reading must match the screen; if it's exactly opposite, flip it from then on.
 */
export const UPRIGHT_SCRIPT = String.raw`
var LU_STEADY_MS = 600;
function luSide(sign, m) {
  var ux = sign * m.x, uy = sign * m.y, g = Math.sqrt(m.x * m.x + m.y * m.y + m.z * m.z);
  if (!(g > 3)) return { side: null, flat: false };
  var inPlane = Math.sqrt(ux * ux + uy * uy);
  if (inPlane < g * 0.5) return { side: null, flat: true };
  var ang = (Math.atan2(ux, uy) * 180 / Math.PI + 360) % 360;
  var side = (Math.round(ang / 90) % 4) * 90;
  var off = Math.abs(ang - side); if (off > 180) off = 360 - off;
  return { side: off <= 35 ? side : null, flat: false, off: off };
}
function luUpright(s, m) {
  var r = luSide(s.sign, m);
  var n = { turn: s.turn, cand: s.cand, since: s.since, flat: r.flat, sign: s.sign };
  if (r.side === null) { n.cand = null; return n; }
  var screen = ((Math.round((m.screen || 0) / 90) * 90) % 360 + 360) % 360;
  var want = (screen - r.side + 360) % 360;
  if (want === s.turn) { n.cand = null; return n; }
  if (s.cand !== want) { n.cand = want; n.since = m.t; return n; }
  if (m.t - s.since >= LU_STEADY_MS) { n.turn = want; n.cand = null; }
  return n;
}
function luCalibrate(sign, m) {
  var r = luSide(1, m);
  if (r.side === null || r.off > 25) return sign;
  var screen = ((Math.round((m.screen || 0) / 90) * 90) % 360 + 360) % 360;
  if (r.side === screen) return 1;
  if ((r.side + 180) % 360 === screen) return -1;
  return sign;
}
`
