// The school as a lantern: a paper model that glows where rooms are lit. It is the start
// screen, the map and the record of where you've been. Drawn on a 2D canvas straight from the
// floor plans, so it needs neither three.js nor WebGL.
import { BLOCKS, LEVEL1_RECTS, S, OX, OY } from './layout.js';
import { LIST, isStair, lit, title } from './rooms.js';

const H = 58; // height of a floor, in plan units
const C = 0.866;
export const iso = (x, y, h = 0) => [(x - y) * C, (x + y) / 2 - h];
const unIso = (u, v, h) => {
  const sum = (v + h) * 2, dif = u / C;
  return [(sum + dif) / 2, (sum - dif) / 2];
};
export const worldToPlan = (x, z) => [x / S + OX, z / S + OY];

const HALLS = BLOCKS.flatMap((b) => b.rects);
const FLOORS = [0, 1].map((lv) => LIST.filter((r) => r.level === lv).sort((a, b) => a.plan[0] + a.plan[1] - b.plan[0] - b.plan[1] || a.idx - b.idx));
// edges of the drawing, in its own units
export const BOUNDS = (() => {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const r of HALLS)
    for (const [x, y] of [[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]]) {
      const [u, v] = iso(x, y);
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
  return { u0: u0 - 30, u1: u1 + 30, v0: v0 - 2 * H - 20, v1: v1 + 60 };
})();

const poly = (g, pts) => {
  g.beginPath();
  pts.forEach(([u, v], i) => (i ? g.lineTo(u, v) : g.moveTo(u, v)));
  g.closePath();
};
const plate = (g, r, h) => poly(g, [iso(r[0], r[1], h), iso(r[2], r[1], h), iso(r[2], r[3], h), iso(r[0], r[3], h)]);

// g is already scaled to drawing units; k is device pixels per unit.
// opts: lv, hover (idx), path (route points in world meters), me ({x, z, yaw, lv}), names
export function drawLantern(g, k, { lv = 1, hover = -1, path = null, me = null, names = true, on = lit } = {}) {
  g.lineJoin = 'round';
  const floor = (rects, h, fill, shade) => {
    if (shade) {
      g.fillStyle = shade;
      for (const r of rects) { plate(g, [r[0] + 18, r[1] + 34, r[2] + 34, r[3] + 34], h); g.fill(); }
    }
    g.fillStyle = g.strokeStyle = fill;
    g.lineWidth = 1;
    for (const r of rects) { plate(g, r, h); g.fill(); g.stroke(); }
  };
  const layer = (L, base) => {
    const top = base + H;
    // light spilling out of the lit rooms, under everything on this floor
    g.save();
    g.fillStyle = 'rgba(255,157,46,0.8)';
    g.shadowColor = '#ff9d2e';
    g.shadowBlur = Math.min(60, 46 * k);
    for (const r of FLOORS[L]) if (on.has(r.idx)) { plate(g, r.plan, base); g.fill(); }
    g.restore();
    for (const r of FLOORS[L]) {
      const [x0, y0, x1, y1] = [r.plan[0] + 3, r.plan[1] + 3, r.plan[2] - 3, r.plan[3] - 3];
      const glow = on.has(r.idx), h = r.idx === hover, st = isStair(r);
      g.fillStyle = glow ? '#e8892b' : '#7683b8';
      poly(g, [iso(x0, y1, top), iso(x1, y1, top), iso(x1, y1, base), iso(x0, y1, base)]);
      g.fill();
      g.fillStyle = glow ? '#c96a1c' : '#5c69a3';
      poly(g, [iso(x1, y0, top), iso(x1, y1, top), iso(x1, y1, base), iso(x1, y0, base)]);
      g.fill();
      plate(g, [x0, y0, x1, y1], top);
      g.fillStyle = glow ? '#ffd27a' : st ? '#c3cae6' : '#eef1fc';
      g.fill();
      g.strokeStyle = h ? '#1a1f3d' : glow ? '#fff2cf' : '#cfd6ee';
      g.lineWidth = h ? Math.max(4, 3 / k) : 2;
      g.stroke();
    }
    if (names) for (const r of FLOORS[L]) if (L === lv || !under(r)) label(g, k, r, top);
  };
  // rooms the second floor sits on top of
  const under = (r) => lv === 1 && r.level === 0 && LEVEL1_RECTS.some((q) => r.plan[0] < q[2] && r.plan[2] > q[0] && r.plan[1] < q[3] && r.plan[3] > q[1]);
  floor(HALLS, 0, '#a9b1d6', '#8f98c4');
  layer(0, 0);
  if (lv) {
    floor(LEVEL1_RECTS, H, '#a9b1d6');
    layer(1, H);
  }
  // the route, as the string of lights you'll follow
  if (path) {
    const at = (p) => iso(...worldToPlan(p.x, p.z), p.lv && lv ? 2 * H : H);
    g.save();
    g.lineCap = 'round';
    for (const [w, col] of [[Math.max(13, 7 / k), 'rgba(26,31,61,0.75)'], [Math.max(6, 3.2 / k), '#ffb545']]) {
      g.beginPath();
      path.points.forEach((p, i) => (i ? g.lineTo(...at(p)) : g.moveTo(...at(p))));
      g.lineWidth = w;
      g.strokeStyle = col;
      g.stroke();
    }
    const end = at(path.points.at(-1));
    g.fillStyle = '#ffb545';
    g.strokeStyle = '#1a1f3d';
    g.lineWidth = 2.5 / k;
    g.beginPath();
    g.arc(...end, 7 / k, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.restore();
  }
  if (me) {
    const [x, y] = worldToPlan(me.x, me.z);
    const [u, v] = iso(x, y, me.lv && lv ? 2 * H : H);
    // heading: yaw 0 faces plan "up" (-z), and turns toward -x
    const [du, dv] = iso(-Math.sin(me.yaw), -Math.cos(me.yaw));
    g.save();
    g.translate(u, v);
    g.rotate(Math.atan2(dv, du) + Math.PI / 2);
    g.scale(1 / k, 1 / k);
    g.beginPath();
    g.moveTo(0, -14); g.lineTo(10, 10); g.lineTo(0, 5); g.lineTo(-10, 10);
    g.closePath();
    g.fillStyle = '#1a1f3d';
    g.strokeStyle = '#ffffff';
    g.lineWidth = 3;
    g.stroke();
    g.fill();
    g.restore();
  }
}
const BIG = { 'Upper Dining Hall': 'Upper Dining', 'Lower Dining Hall': 'Lower Dining', 'Auxiliary Gym': 'Aux Gym' };
function label(g, k, r, top) {
  if (isStair(r) || !(r.label || r.big)) return;
  const text = r.big ? BIG[r.name] || r.name : /\d/.test(r.label) ? r.label : title(r).replace(/^Boys' Restroom.*/, 'LAV');
  const w = r.plan[2] - r.plan[0], h = r.plan[3] - r.plan[1];
  const room = Math.min(w, h) * 1.5 + Math.abs(w - h) * 0.4; // width of the lid across its middle
  g.font = '20px Marcellus, Georgia, serif';
  const fs = Math.min(r.big ? 30 : 19, (room * 20 * 0.86) / g.measureText(text).width);
  if (fs * k < (r.big ? 9 : 8)) return; // too small to read: zoom in for it
  g.font = `${fs}px Marcellus, Georgia, serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#1a1f3d';
  g.fillText(text, ...iso((r.plan[0] + r.plan[2]) / 2, (r.plan[1] + r.plan[3]) / 2, top));
}
// the room whose lid is at a point of the drawing, looking through the floors top down
export function roomAtIso(u, v, lv) {
  for (let L = lv; L >= 0; L--) {
    const [x, y] = unIso(u, v, (L + 1) * H);
    const r = FLOORS[L].find((q) => !isStair(q) && x >= q.plan[0] && x <= q.plan[2] && y >= q.plan[1] && y <= q.plan[3]);
    if (r) return r;
    if (L === 1 && LEVEL1_RECTS.some((q) => x >= q[0] && x <= q[2] && y >= q[1] && y <= q[3])) return null; // the upstairs hallway hides what's below
  }
  return null;
}

// a still picture of the lantern that fits its canvas (start screen)
export function paintLantern(canvas, opts = {}) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2, devicePixelRatio);
  if (!w || !h) return;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const B = BOUNDS;
  const k = Math.min(w / (B.u1 - B.u0), h / (B.v1 - B.v0)) * dpr;
  const g = canvas.getContext('2d');
  g.setTransform(k, 0, 0, k, canvas.width / 2 - ((B.u0 + B.u1) / 2) * k, canvas.height / 2 - ((B.v0 + B.v1) / 2) * k);
  drawLantern(g, k, { names: false, ...opts });
}
