// 2D maps, drawn north-up. World +X is north and +Z is east, so a world point (x, z) sits at
// map coordinates (u, v) = (z, -x) in meters. Two pre-rendered layers: the whole campus at a
// low resolution, and each floor of the building at a higher one. The Outside sheet of the map
// draws them through a canvas transform in meters. (Indoors the map is the lantern, lantern.js.)
import { inRect } from './geo.js';

const SITE = { x0: -200, x1: 545, z0: -345, z1: 390, ppm: 2 };
const BLD = { x0: -4, x1: 238, z0: -6, z1: 192, ppm: 6 };
const ROOM_COL = '#eef1fc', STAIR_COL = '#c3cae6';
// map-space (u = z, v = -x) extents of the campus layer, in meters
export const MAP_BOUNDS = { u0: SITE.z0, u1: SITE.z1, v0: -SITE.x1, v1: -SITE.x0 };

// canvas for a world rect, with its ctx transformed to map meters
function layer(L) {
  const c = document.createElement('canvas');
  c.width = Math.round((L.z1 - L.z0) * L.ppm);
  c.height = Math.round((L.x1 - L.x0) * L.ppm);
  const g = c.getContext('2d');
  g.setTransform(L.ppm, 0, 0, L.ppm, -L.z0 * L.ppm, L.x1 * L.ppm);
  return [c, g];
}
// fill a world rect [x0, z0, x1, z1] in map space
const fillW = (g, r) => g.fillRect(r[1], -r[2], r[3] - r[1], r[2] - r[0]);

export function renderMaps(info, ext) {
  // ---------------------------------------------------------------- campus layer
  const [site, g] = layer(SITE);
  g.fillStyle = '#6f9a50';
  g.fillRect(SITE.z0, -SITE.x1, SITE.z1 - SITE.z0, SITE.x1 - SITE.x0);
  const order = { poly: 0, fields: 1 };
  const shapes = [...ext.mapShapes].sort((a, b) => (order[a.kind] ?? 2) - (order[b.kind] ?? 2));
  const labels = [];
  for (const s of shapes) {
    if (s.kind === 'label') { labels.push(s); continue; }
    g.fillStyle = s.color;
    g.strokeStyle = s.color;
    if (s.kind === 'rect') fillW(g, s.r);
    else if (s.kind === 'poly') {
      g.beginPath();
      s.pts.forEach(([x, z], i) => (i ? g.lineTo(z, -x) : g.moveTo(z, -x)));
      g.closePath();
      g.fill();
    } else if (s.kind === 'line') {
      g.lineWidth = s.width;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      s.pts.forEach(([x, z], i) => (i ? g.lineTo(z, -x) : g.moveTo(z, -x)));
      g.stroke();
    } else if (s.kind === 'disc') {
      g.beginPath();
      g.arc(s.at[1], -s.at[0], s.r, 0, Math.PI * 2);
      g.fill();
    } else if (s.kind === 'fields') {
      // the texture is laid out like the photo: right = east (+z), down = south (-x)
      g.drawImage(s.tex.image, s.r[1], -s.r[2], s.r[3] - s.r[1], s.r[2] - s.r[0]);
    } else if (s.kind === 'track') {
      const [cx, cz] = s.at;
      const oval = (hl, hw, col) => {
        g.fillStyle = col;
        g.beginPath();
        g.roundRect(cz - hl, -cx - hw, hl * 2, hw * 2, hw);
        g.fill();
      };
      oval(88.9, 46.8, '#b8b2a6');
      oval(88.5, 46.3, '#a4442f');
      oval(78.7, 36.5, '#3f8a3a');
      g.fillStyle = '#1f3f8f';
      g.fillRect(cz - 54.9, -cx - 24.4, 9.1, 48.8);
      g.fillRect(cz + 45.8, -cx - 24.4, 9.1, 48.8);
      g.strokeStyle = 'rgba(255,255,255,0.8)';
      g.lineWidth = 0.4;
      g.strokeRect(cz - 54.9, -cx - 24.4, 109.8, 48.8);
      for (let yd = -50; yd <= 50; yd += 10) {
        g.beginPath();
        g.moveTo(cz + yd * 0.9144, -cx - 24.4);
        g.lineTo(cz + yd * 0.9144, -cx + 24.4);
        g.stroke();
      }
    }
  }
  // everything outside is under snow; paths and lots still show through
  g.fillStyle = 'rgba(222,227,246,0.8)';
  g.fillRect(SITE.z0, -SITE.x1, SITE.z1 - SITE.z0, SITE.x1 - SITE.x0);
  // building footprint, so the campus view shows the school when zoomed out
  g.fillStyle = '#a9b1d6';
  for (const b of info.blockRects) fillW(g, b.r);
  g.fillStyle = '#dfe4f7';
  fillW(g, info.courtyard);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const s of labels) {
    g.save();
    g.translate(s.at[1], -s.at[0]);
    if (s.rot) g.rotate(s.rot);
    g.font = `${s.size || 7}px Marcellus, Georgia, serif`;
    g.lineWidth = 1.6;
    g.strokeStyle = 'rgba(238,241,252,0.85)';
    g.strokeText(s.text, 0, 0);
    g.fillStyle = '#1a1f3d';
    g.fillText(s.text, 0, 0);
    g.restore();
  }

  // ---------------------------------------------------------------- floors
  const floors = [];
  for (let lv = 0; lv < 2; lv++) {
    const [c, f] = layer(BLD);
    f.fillStyle = lv === 0 ? '#a9b1d6' : 'rgba(127,138,184,0.9)';
    for (const b of info.blockRects) fillW(f, b.r);
    if (lv === 1) {
      f.fillStyle = '#a9b1d6';
      for (const r of info.level1Rects) fillW(f, r);
    }
    f.fillStyle = '#dfe4f7';
    fillW(f, info.courtyard);
    for (const rm of info.rooms) {
      if (rm.level !== lv) continue;
      f.fillStyle = rm.type === 'stair' ? STAIR_COL : ROOM_COL;
      fillW(f, rm.R);
      if (rm.type === 'stair') {
        f.save();
        f.beginPath();
        f.rect(rm.R[1], -rm.R[2], rm.R[3] - rm.R[1], rm.R[2] - rm.R[0]);
        f.clip();
        f.strokeStyle = '#6e7fa5';
        f.lineWidth = 0.18;
        for (let t = -40; t < 40; t += 0.8) {
          f.beginPath();
          f.moveTo(rm.R[1] + t, -rm.R[2]);
          f.lineTo(rm.R[1] + t + 30, -rm.R[2] + 30);
          f.stroke();
        }
        f.restore();
      }
    }
    if (lv === 0) {
      f.fillStyle = '#9fb6ee';
      fillW(f, info.poolPit);
    }
    // walls: [axis, c, p, q]; axis 'z' is the plane z = c spanning x in [p, q]
    f.strokeStyle = '#5c69a3';
    f.lineWidth = 0.3;
    f.lineCap = 'square';
    f.beginPath();
    for (const [axis, c0, p, q] of info.mapWalls[lv]) {
      if (axis === 'z') { f.moveTo(c0, -p); f.lineTo(c0, -q); }
      else { f.moveTo(p, -c0); f.lineTo(q, -c0); }
    }
    f.stroke();
    // labels, turned to run along the long side of narrow rooms
    f.textAlign = 'center';
    f.textBaseline = 'middle';
    for (const rm of info.rooms) {
      if (rm.level !== lv || rm.type === 'stair') continue;
      const w = rm.R[3] - rm.R[1], h = rm.R[2] - rm.R[0];
      const vertical = h > w * 1.25 && w < 9;
      const span = vertical ? h : w, thick = vertical ? w : h;
      const cands = (rm.big ? [rm.name, rm.label] : [rm.label || (span > 10 && thick > 2.5 ? rm.name : '')]).filter(Boolean);
      let text = '', fs = 0;
      for (const cand of cands) {
        fs = rm.big ? 2.4 : 1.8;
        f.font = `${fs}px Marcellus, Georgia, serif`;
        while (fs > 1.1 && f.measureText(cand).width > span - 0.4) {
          fs -= 0.1;
          f.font = `${fs}px Marcellus, Georgia, serif`;
        }
        if (f.measureText(cand).width <= span + 0.6) { text = cand; break; }
      }
      if (!text || thick < fs * 0.9) continue;
      f.save();
      f.translate(rm.cz, -rm.cx);
      if (vertical) f.rotate(-Math.PI / 2);
      f.fillStyle = '#1a1f3d';
      f.fillText(text, 0, 0);
      f.restore();
    }
    if (lv === 0) {
      f.font = '2.6px Marcellus, Georgia, serif';
      f.fillStyle = '#1f3f8f';
      const cy = info.courtyard;
      f.fillText('COURTYARD', (cy[1] + cy[3]) / 2, -(cy[0] + cy[2]) / 2);
      const mh = info.zones.find((z) => z.name === 'Main Hall');
      if (mh) {
        f.save();
        f.translate((mh.R[1] + mh.R[3]) / 2, -(mh.R[0] * 0.3 + mh.R[2] * 0.7));
        f.rotate(-Math.PI / 2);
        f.fillStyle = '#1a1f3d';
        f.fillText('MAIN HALL', 0, 0);
        f.restore();
      }
    }
    floors.push(c);
  }
  return { site, floors };
}

// Draws the campus and one floor. ctx must already map 1 unit to 1 m of map space.
export function drawLayers(ctx, maps, lv) {
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(maps.site, SITE.z0, -SITE.x1, SITE.z1 - SITE.z0, SITE.x1 - SITE.x0);
  ctx.drawImage(maps.floors[lv], BLD.z0, -BLD.x1, BLD.z1 - BLD.z0, BLD.x1 - BLD.x0);
}

// route polyline, in map meters
export function drawPath(ctx, path, lv, w = 0.6) {
  ctx.strokeStyle = '#e8892b';
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.setLineDash([w * 2, w * 1.5]);
  ctx.beginPath();
  let pen = false;
  for (const p of path.points) {
    if (p.lv !== lv) { pen = false; continue; }
    if (!pen) { ctx.moveTo(p.z, -p.x); pen = true; } else ctx.lineTo(p.z, -p.x);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

export function roomAtMap(info, lv, x, z) {
  return info.rooms.find((r) => r.level === lv && r.type !== 'stair' && inRect(r.R, x, z));
}
