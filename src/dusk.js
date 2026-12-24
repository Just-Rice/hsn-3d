// A snow day at dusk: the sky, the light it gives, and the snow still coming down.
import * as THREE from 'three';
import { HEAD } from './lights.js';
import { calm } from './ui.js';

export const DUSK = {
  fog: '#a9aed8',
  sun: '#b4b0ea', // what is left of the daylight, bounced off cloud and snow
  sunPower: 1.5,
  sky: '#ccd4f8',
  ground: '#a6abc9',
  hemi: 0.95,
  env: 0.75,
};
const STOPS = [[0, '#2f3f78'], [0.2, '#465696'], [0.38, '#7e8ac4'], [0.455, '#b7a6cf'], [0.49, '#d6b0c4'], [0.505, '#e6bcb8'], [0.52, '#b9bcd9'], [1, '#a9b0d2']];

// equirectangular: the horizon is the middle row. The glow is warmer toward the west.
export function duskSky() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, c.height);
  for (const [at, col] of STOPS) sky.addColorStop(at, col);
  g.fillStyle = sky;
  g.fillRect(0, 0, c.width, c.height);
  // world -Z is west, which this projection puts a quarter of the way in from the left
  g.save();
  g.translate(c.width * 0.25, c.height * 0.5);
  g.scale(3.4, 1);
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, 90);
  glow.addColorStop(0, 'rgba(250,206,178,0.85)');
  glow.addColorStop(1, 'rgba(250,206,178,0)');
  g.fillStyle = glow;
  g.fillRect(-90, -90, 180, 100);
  g.restore();
  // the first few stars, kept to the top of the sky
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(255,255,255,${0.25 + rnd() * 0.5})`;
    g.fillRect(rnd() * c.width, c.height * (0.12 + rnd() * 0.22), 1, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Flakes in a box that travels with the camera. The box wraps, so they never run out, and the
// lighting grid keeps them from falling through the roof.
export function snowfall(uniforms, count = 4000) {
  const R = 26, TALL = 18;
  const pos = new Float32Array(count * 3), rand = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos.set([Math.random() * 2 * R, Math.random() * TALL, Math.random() * 2 * R], i * 3);
    rand[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('rand', new THREE.BufferAttribute(rand, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...uniforms, lxSettle: { value: 0 }, time: { value: 0 }, eye: { value: new THREE.Vector3() }, px: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float rand;
      uniform float time, px;
      uniform vec3 eye;
      varying vec3 lxP;
      varying vec3 lxN;
      varying float a;
      void main() {
        vec3 box = vec3(${(2 * R).toFixed(1)}, ${TALL.toFixed(1)}, ${(2 * R).toFixed(1)});
        vec3 p = position;
        p.y -= time * (0.7 + rand * 0.7);
        p.x += sin(time * 0.5 + rand * 40.0) * 0.5 + time * 0.25;
        p.z += cos(time * 0.4 + rand * 70.0) * 0.5;
        vec3 lo = eye - vec3(${R.toFixed(1)}, ${(TALL * 0.4).toFixed(1)}, ${R.toFixed(1)});
        p = lo + mod(p - lo, box);
        lxP = p;
        lxN = vec3(0.0);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        a = smoothstep(0.6, 2.5, d) * (1.0 - smoothstep(18.0, 26.0, d)) * (0.45 + rand * 0.5);
        gl_PointSize = clamp((0.05 + rand * 0.06) * px / max(d, 0.5), 1.0, 9.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      ${HEAD}
      varying float a;
      void main() {
        float glow, outside;
        lxLook(lxP, vec2(0.0), glow, outside);
        if (outside < 0.5 || lxP.y < 0.0) discard;
        float r = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(mix(vec3(0.86, 0.89, 1.0), vec3(1.4, 1.0, 0.6), glow * 0.7), a * smoothstep(0.5, 0.15, r));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const snow = new THREE.Points(geo, mat);
  snow.frustumCulled = false;
  snow.renderOrder = 6;
  snow.update = (t, camera, height) => {
    mat.uniforms.time.value = calm.matches ? 0 : t;
    mat.uniforms.eye.value.copy(camera.position);
    mat.uniforms.px.value = height / (2 * Math.tan((camera.fov * Math.PI) / 360));
  };
  return snow;
}
