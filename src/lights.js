// Which parts of the school are lit, and how that reaches every surface.
//
// The baked lightmaps hold the school with every light on. This decides how much of that you
// see: each material looks up the room its surface belongs to and is dimmed to moonlight while
// that room is dark. The lookup costs three texture reads, so it works on Low graphics too and
// nothing has to be rebaked.
//
//   grid   20 cm cells: room id on each floor, ceiling height, "under the canopy"
//   state  one value per room id: how far its light has come up
//   glow   1 m cells per floor. Red: the hallway fixtures. Green: light on the snow, and the
//          pools a route lays where there are no hallway fixtures
import * as THREE from 'three';
import { inRect } from './geo.js';
import { CEIL2, LEVEL_H, SLAB } from './layout.js';
import { calm } from './ui.js';

const X0 = -24, Z0 = -6, CELL = 0.2, NX = 1310, NZ = 990; // building plus the front walk, meters
const GW = Math.ceil(NX * CELL), GH = Math.ceil(NZ * CELL), GAP = 2, GT = GH * 2 + GAP;
const HALL = 255;
const ease = (t) => t * t * (3 - 2 * t);
const fade = (near, far, d) => ease(Math.max(0, Math.min(1, (far - d) / (far - near))));

export class Lights {
  constructor(info, isLit) {
    this.info = info;
    this.isLit = isLit; // idx -> bool
    this.level = new Float32Array(256); // light level by id (idx + 1)
    this.state = new Uint8Array(256 * 4);
    this.buildGrid();
    this.buildFixtures();
    const data = (d, w, h, f, filter) => {
      const t = new THREE.DataTexture(d, w, h, f, THREE.UnsignedByteType);
      t.minFilter = t.magFilter = filter;
      t.unpackAlignment = 1;
      t.needsUpdate = true;
      return t;
    };
    this.field = new Uint8Array(GW * GT * 2);
    this.acc = new Float32Array(GW * GT * 2);
    this.stateTex = data(this.state, 256, 1, THREE.RGBAFormat, THREE.NearestFilter);
    this.glowTex = data(this.field, GW, GT, THREE.RGFormat, THREE.LinearFilter);
    this.uniforms = {
      lxGrid: { value: data(this.grid, NX, NZ, THREE.RGBAFormat, THREE.NearestFilter) },
      lxState: { value: this.stateTex },
      lxGlow: { value: this.glowTex },
      lxDark: { value: new THREE.Vector3() },
      lxLit: { value: new THREE.Vector3(1.22, 1.03, 0.79) },
      lxWarm: { value: new THREE.Color('#ff8a2e').multiplyScalar(2.1) },
      lxSnow: { value: new THREE.Color('#eef2ff') },
    };
    this.patched = new WeakSet();
    this.route = null;
    this.pools = [];
    this.tick = 0;
    this.time = 0;
    for (const r of info.rooms) this.level[r.idx + 1] = isLit(r.idx) ? 1 : 0;
    this.lightsChanged();
  }

  // dark rooms keep a little moonlight; Low graphics has no bloom or shadows to read shapes
  // by, so it keeps more
  setDarkness(low) {
    this.uniforms.lxDark.value.set(...(low ? [0.11, 0.135, 0.22] : [0.075, 0.095, 0.17]));
  }

  buildGrid() {
    const { info } = this;
    const g = (this.grid = new Uint8Array(NX * NZ * 4));
    const fill = (r, f) => {
      const i0 = Math.max(0, Math.round((r[0] - X0) / CELL)), i1 = Math.min(NX, Math.round((r[2] - X0) / CELL));
      const j0 = Math.max(0, Math.round((r[1] - Z0) / CELL)), j1 = Math.min(NZ, Math.round((r[3] - Z0) / CELL));
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) f((j * NX + i) * 4);
    };
    const tall = (y) => Math.min(255, Math.ceil(((y + 0.12) / 16) * 255));
    for (const { r, b } of info.blockRects) {
      const c = tall(b.levels === 2 ? CEIL2[0] + SLAB : b.ceil);
      fill(r, (o) => { g[o] = HALL; g[o + 1] = c; });
    }
    for (const r of info.level1Rects) fill(r, (o) => (g[o + 2] = HALL));
    for (const rm of info.rooms) {
      fill(rm.R, rm.level ? (o) => (g[o + 2] = rm.idx + 1) : (o) => (g[o] = rm.idx + 1));
      if (rm.type === 'stair' && !rm.level) fill(rm.R, (o) => (g[o + 1] = 255));
    }
    for (const r of info.canopy?.rects || []) fill(r, (o) => (g[o + 3] = 255));
  }
  idAt(lv, x, z) {
    const i = Math.floor((x - X0) / CELL), j = Math.floor((z - Z0) / CELL);
    return i < 0 || j < 0 || i >= NX || j >= NZ ? 0 : this.grid[(j * NX + i) * 4 + (lv ? 2 : 0)];
  }

  // cells of the glow field within reach of a point, as [cell, weight, cell, weight, …]
  spread(lv, x, z, near, far, want) {
    const out = [];
    const n = Math.ceil(far);
    const ci = Math.floor(x - X0), cj = Math.floor(z - Z0);
    for (let j = Math.max(0, cj - n); j <= Math.min(GH - 1, cj + n); j++)
      for (let i = Math.max(0, ci - n); i <= Math.min(GW - 1, ci + n); i++) {
        const cx = X0 + i + 0.5, cz = Z0 + j + 0.5;
        const w = fade(near, far, Math.hypot(cx - x, cz - z));
        if (w > 0.01 && want(this.idAt(lv, cx, cz), cx, cz)) out.push((lv ? GH + GAP + j : j) * GW + i, w);
      }
    return out;
  }
  buildFixtures() {
    const { info } = this;
    this.fixtures = [];
    for (const [x, y, z] of info.lightCenters) {
      const lv = y > LEVEL_H ? 1 : 0;
      if (this.idAt(lv, x, z) !== HALL) continue;
      this.fixtures.push({ x, z, lv, on: 0, s: Infinity, cells: this.spread(lv, x, z, 1.8, 6.5, (id) => id !== 0) });
    }
    // light falling out of the ground-floor windows onto the snow
    this.spills = [];
    for (const w of info.windows) {
      const mid = (w.a + w.b) / 2, c = w.c + w.out * 0.9, back = w.c - w.out * 0.8;
      const at = (d) => (w.axis === 'z' ? [mid, d] : [d, mid]);
      const lv = w.y0 > LEVEL_H ? 1 : 0;
      const [ix, iz] = at(back), [ox, oz] = at(c);
      const cells = this.spread(0, ox, oz, 0.3, Math.max(2.6, (w.b - w.a) / 2 + 2), (id) => id === 0);
      this.spills.push({ id: this.idAt(lv, ix, iz), k: lv ? 0.22 : 0.55, cells });
    }
  }

  lightsChanged() {
    this.dirty = true;
    this.allOn = this.info.rooms.every((r) => !r.label || r.type === 'stair' || this.isLit(r.idx));
  }

  // points: [{ x, z, h, lv }]. A new route starts dark and runs ahead of you; a corrected one
  // is simply there.
  setRoute(points, fresh) {
    this.dirty = true;
    for (const p of this.pools) p.off = true;
    if (!points) {
      this.route = null;
      for (const f of this.fixtures) f.s = Infinity;
      return;
    }
    const segs = [];
    let s = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const len = a.lv === b.lv ? Math.hypot(b.x - a.x, b.z - a.z) : 6;
      segs.push({ a, b, s, len });
      s += len;
    }
    for (const f of this.fixtures) {
      f.s = Infinity;
      let best = 3.6;
      for (const { a, b, s: s0, len } of segs) {
        if (a.lv !== f.lv || b.lv !== f.lv) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((f.x - a.x) * dx + (f.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        const d = Math.hypot(a.x + dx * t - f.x, a.z + dz * t - f.z);
        if (d < best) { best = d; f.s = s0 + t * len; }
      }
    }
    // outside and across dark rooms there are no fixtures to borrow, so the route lays its own
    // small pools of light
    let next = 1.5;
    for (const { a, b, s: s0, len } of segs) {
      if (a.lv !== b.lv) { next = Math.max(next, s0 + len); continue; }
      for (; next < s0 + len; next += 2.6) {
        const t = (next - s0) / len, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        if (this.idAt(a.lv, x, z) === HALL) continue;
        this.pools.push({ s: next, on: 0, cells: this.spread(a.lv, x, z, 0.2, 2.3, () => true) });
      }
    }
    this.route = { len: s, front: fresh ? 0 : Infinity, stairs: this.info.rooms.filter((r) => r.type === 'stair' && points.some((p) => p.lv === r.level && inRect(r.R, p.x, p.z, 0.3))).map((r) => r.idx) };
  }

  update(dt, p, facing) {
    this.time += dt;
    this.tick -= dt;
    if (this.route) this.route.front += dt * 34;
    const { rooms } = this.info;
    // rooms warm up over most of a second, like tubes do
    let moved = false;
    for (const r of rooms) {
      const id = r.idx + 1;
      const want = r.type === 'stair'
        ? (this.allOn || this.route?.stairs.includes(r.idx) || (Math.abs((r.level ? LEVEL_H : 0) - p.y) < 4 && inRect(r.R, p.x, p.z, 7)) ? 1 : 0)
        : this.isLit(r.idx) ? 1 : 0;
      const v = this.level[id];
      if (v === want) continue;
      this.level[id] = want > v ? Math.min(1, v + dt * 1.25) : Math.max(0, v - dt * 1.6);
      moved = true;
    }
    if (moved) this.dirty = true;
    if (this.tick > 0 || (!this.dirty && !this.near(p))) return;
    const step = Math.min(0.2, 0.05 - this.tick);
    this.tick = 0.05;
    for (let id = 0; id < 256; id++) this.state[id * 4] = Math.round(ease(this.level[id]) * 255);
    this.stateTex.needsUpdate = true;

    const lv = p.y > LEVEL_H - 1 ? 1 : 0;
    const fx = -Math.sin(facing), fz = -Math.cos(facing);
    const { route } = this;
    const beat = (s) => (calm.matches ? 1 : 0.72 + 0.28 * Math.max(0, Math.sin((s - this.time * 13) * 0.22)) ** 2);
    const acc = this.acc.fill(0);
    const pour = (cells, k, ch) => {
      for (let i = 0; i < cells.length; i += 2) acc[cells[i] * 2 + ch] += cells[i + 1] * k;
    };
    let busy = false;
    for (const f of this.fixtures) {
      let want = this.allOn ? 1 : 0;
      if (f.lv === lv) {
        const dx = f.x - p.x, dz = f.z - p.z, ahead = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
        if (Math.hypot(dx, dz) < 7.5 || (ahead > 0 && ahead < 16 && side < 4.5)) want = 1;
      }
      if (route && f.s < route.front && f.s !== Infinity) want = Math.max(want, beat(f.s));
      if (f.on !== want) {
        f.on = want > f.on ? Math.min(want, f.on + step * 4) : Math.max(want, f.on - step * 0.55);
        busy = true;
      }
      if (f.on > 0) pour(f.cells, f.on, 0);
    }
    for (const q of this.pools) {
      const want = q.off || !route || q.s > route.front ? 0 : beat(q.s);
      q.on = want > q.on ? Math.min(want, q.on + step * 4) : Math.max(want, q.on - step * 2);
      if (q.on > 0) pour(q.cells, q.on * 0.8, 1);
    }
    this.pools = this.pools.filter((q) => !q.off || q.on > 0);
    for (const s of this.spills) {
      const on = s.id === HALL ? (this.allOn ? 1 : 0) : this.level[s.id];
      if (on > 0) pour(s.cells, ease(on) * s.k, 1);
    }
    for (let i = 0; i < acc.length; i++) this.field[i] = acc[i] >= 1 ? 255 : acc[i] * 255;
    this.glowTex.needsUpdate = true;
    this.dirty = moved || busy || !!route || this.pools.length > 0;
    this.last = [p.x, p.y, p.z, facing];
  }
  // has the player moved or turned enough to matter?
  near(p) {
    const l = this.last;
    return !l || Math.abs(l[0] - p.x) + Math.abs(l[2] - p.z) + Math.abs(l[1] - p.y) > 0.25;
  }

  // ---------------------------------------------------------------- materials
  // kind: 'lit' (dimmed by its room, snowed on outside), 'window' (glows when the room behind
  // it is lit). userData.snow: how much snow settles on upward faces, 0 to 1.
  patch(mat, kind = 'lit') {
    if (this.patched.has(mat)) return;
    this.patched.add(mat);
    const snow = mat.userData.snow ?? 0.92;
    const basic = !!mat.isMeshBasicMaterial;
    const before = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      before?.call(mat, sh, r);
      Object.assign(sh.uniforms, this.uniforms, { lxSettle: { value: snow } });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 lxP;\nvarying vec3 lxN;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          {
            vec4 lxW = vec4(transformed, 1.0);
            vec3 lxV = ${basic ? 'vec3(0.0)' : 'objectNormal'};
            #ifdef USE_INSTANCING
              lxW = instanceMatrix * lxW;
              lxV = mat3(instanceMatrix) * lxV;
            #endif
            lxP = (modelMatrix * lxW).xyz;
            lxN = mat3(modelMatrix) * lxV;
          }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\n${HEAD}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 lxDir = dot(lxN, lxN) > 0.0 ? normalize(lxN) : vec3(0.0);
          float lxGlowHere;
          float lxOut;
          float lxOn = lxLook(lxP, lxDir.xz * ${kind === 'window' ? '-0.8' : '0.22'}, lxGlowHere, lxOut);
          float lxFlake = step(0.9, lxOut) * lxSettle * smoothstep(0.35, 0.8, lxDir.y);
          ${basic ? '' : 'diffuseColor.rgb = mix(diffuseColor.rgb, lxSnow, lxFlake);'}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.96, lxFlake);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - lxFlake;')
        .replace('#include <opaque_fragment>', `${kind === 'window'
          ? 'outgoingLight = mix(outgoingLight, vec3(2.4, 1.2, 0.34) * (0.85 + 0.15 * sin(lxP.x * 1.7 + lxP.z * 2.3)), lxOn * 0.94); diffuseColor.a = mix(diffuseColor.a, 1.0, lxOn);'
          : `outgoingLight = lxOut > 0.5 ? outgoingLight + diffuseColor.rgb * lxWarm * lxGlowHere : outgoingLight * mix(lxDark${basic ? ' * 0.12' : ''}, lxLit, lxOn);`}
          #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => `lights-${kind}-${basic}`;
    mat.needsUpdate = true;
  }
  // everything in a scene; safe to call again after more has been added
  patchAll(root) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material])
        if (m.isMeshStandardMaterial || m.isMeshBasicMaterial) this.patch(m);
    });
  }
}

export const HEAD = /* glsl */ `
  varying vec3 lxP;
  varying vec3 lxN;
  uniform sampler2D lxGrid, lxState, lxGlow;
  uniform vec3 lxDark, lxLit, lxWarm, lxSnow;
  uniform float lxSettle;
  // how lit the room at p is (offset by push, so a wall belongs to the room it faces);
  // glow: the glow field there; outside: 1 under the open sky, 0.6 under the canopy, else 0
  float lxLook(vec3 p, vec2 push, out float glow, out float outside) {
    vec2 q = p.xz + push - vec2(${X0.toFixed(1)}, ${Z0.toFixed(1)});
    ivec2 c = ivec2(floor(q / ${CELL.toFixed(1)}));
    vec4 g = vec4(0.0);
    bool on = c.x >= 0 && c.y >= 0 && c.x < ${NX} && c.y < ${NZ};
    if (on) g = texelFetch(lxGrid, c, 0);
    float id = g.r, top = g.g * 16.0;
    bool up = p.y > ${(LEVEL_H - 0.35).toFixed(2)} && g.b > 0.0;
    if (up) { id = g.b; top = ${(CEIL2[1] + 0.15).toFixed(2)}; }
    vec2 uv = vec2(q.x / ${GW.toFixed(1)}, (clamp(q.y, 0.5, ${(GH - 0.5).toFixed(1)}) + (up ? ${(GH + GAP).toFixed(1)} : 0.0)) / ${GT.toFixed(1)});
    vec2 gl = on ? texture2D(lxGlow, uv).rg : vec2(0.0);
    glow = gl.g;
    if (id == 0.0 || p.y > top) {
      glow *= 1.0 - smoothstep(1.0, 4.0, p.y);
      outside = g.a > 0.5 && p.y < 5.2 ? 0.6 : 1.0; // no snow under the canopy
      return 1.0;
    }
    outside = 0.0;
    if (id > 0.998) return max(gl.r, gl.g);
    return max(gl.g, texelFetch(lxState, ivec2(int(id * 255.0 + 0.5), 0), 0).r);
  }
`;
