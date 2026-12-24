// Which rooms exist, what they are called, and which ones have their light on. Built from the
// floor plans alone (no three.js), so the lantern map works even when the 3D view can't load.
import { ROOMS } from './layout.js';
import { store } from './store.js';

// same order as the rooms in building.js, so an idx means the same room in both
export const LIST = ROOMS.flatMap((list, level) => list.map((r) => ({ ...r, level }))).map((r, idx) => ({ ...r, idx, plan: r.r }));
export const isStair = (r) => r.type === 'stair';
// "numbered" rooms are the ones with a name of their own on the plans. They are what counts.
export const NUMBERED = LIST.filter((r) => r.label && !isStair(r));

const digits = (r) => !r.big && /\d/.test(r.label || '');
export const title = (r) => (isStair(r) ? 'Stairwell' : digits(r) ? 'Room ' + r.label : r.name || 'Room');
// how a room is called inside a sentence: "214", "the Main Gym", "a storage room"
export const spoken = (r) => {
  if (digits(r)) return r.label;
  const n = title(r);
  return r.label ? (/^Guidance|^Nurse/.test(n) ? n : 'the ' + n) : 'the ' + n.toLowerCase();
};
export const floorWord = (lv) => (lv ? 'upstairs' : 'downstairs');
export const cap = (s) => s[0].toUpperCase() + s.slice(1);
const KIND = {
  class: 'A classroom', lab: 'A science lab', art: 'An art room', music: 'A music room', lecture: 'The tiered lecture hall', office: 'An office',
  lav: 'A restroom', locker: 'A locker room', storage: 'A storage room', kitchen: 'The kitchen', gym: 'A gym', pool: 'Six lanes, 25 yards long',
  media: 'The library', weights: 'The weight room',
};
export const kind = (r) => KIND[r.type] || '';

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'x x twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
export const words = (n) => (n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '') : String(n));

// ------------------------------------------------------------------ lights
// Numbered rooms keep the storage key the visit counter always used, so rooms someone walked
// into before this design are already lit when they come back.
const key = (r) => (r.label ? `${r.level}:${r.label}` : `${r.level}:~${r.plan[0]},${r.plan[1]}`);
const byKey = new Map(LIST.filter((r) => !isStair(r)).map((r) => [key(r), r.idx]));
export const lit = new Set([...store.get('visited', []), ...store.get('lit-other', [])].map((k) => byKey.get(k)).filter((i) => i !== undefined));
const listeners = new Set();
export const onLights = (f) => listeners.add(f);
function save() {
  const on = [...lit].map((i) => LIST[i]);
  store.set('visited', on.filter((r) => r.label).map(key));
  store.set('lit-other', on.filter((r) => !r.label).map(key));
  listeners.forEach((f) => f());
}
export function setLight(idx, on) {
  if (lit.has(idx) === on) return;
  if (on) lit.add(idx);
  else lit.delete(idx);
  save();
}
export function setAllLights(idxs) {
  lit.clear();
  for (const i of idxs) lit.add(i);
  save();
}
export const litCount = () => NUMBERED.reduce((n, r) => n + lit.has(r.idx), 0);
export const allLit = () => litCount() === NUMBERED.length;
export function countLine() {
  const n = litCount(), t = NUMBERED.length;
  if (n === t) return 'Every room is lit. Good night, North.';
  if (!n) return `All ${t} rooms are dark`;
  return `${n} room${n === 1 ? '' : 's'} lit, ${t - n} still dark`;
}

// ------------------------------------------------------------------ wings
const WINGS = [
  { say: 'The whole upstairs A-wing', has: (r) => r.level === 1 && /^A2/.test(r.label) },
  { say: 'The whole downstairs A-wing', has: (r) => r.level === 0 && /^A1/.test(r.label) },
  { say: 'The whole 100s hallway', has: (r) => /^1\d\d$/.test(r.label) },
  { say: 'The whole 200s hallway', has: (r) => /^2\d\d$/.test(r.label) },
  { say: 'The whole 300s wing', has: (r) => /^3\d\d$/.test(r.label) },
  { say: 'The whole 400s hallway', has: (r) => /^4\d\d$/.test(r.label) },
].map((w) => ({ ...w, rooms: NUMBERED.filter(w.has) }));
// the wing that this room's light has just finished, if any
export const finishedWing = (idx) => WINGS.find((w) => w.rooms.some((r) => r.idx === idx) && w.rooms.every((r) => lit.has(r.idx))) || null;

// ------------------------------------------------------------------ search
const ALIASES = {
  library: 'media center', cafeteria: 'dining', lunch: 'dining', 'dining hall': 'dining', auditorium: 'theatre', theater: 'theatre', stage: 'theatre', bathroom: 'restroom', toilet: 'restroom',
  counselor: 'guidance', swim: 'pool', natatorium: 'pool', weights: 'weight',
};
const SEARCHABLE = LIST.filter((r) => !isStair(r) && (r.label || r.name !== 'Storage'));
export function search(q) {
  q = q.trim().toLowerCase().replace(/^(room|rm\.?)\s*/, '');
  const alias = Object.entries(ALIASES).find(([k]) => q && k.startsWith(q))?.[1];
  const res = SEARCHABLE.filter((r) => {
    if (!q) return r.big || digits(r);
    const hay = [r.label, title(r)].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q) || (alias && hay.includes(alias));
  });
  const starts = (r) => ((r.label || '').toLowerCase().startsWith(q) ? 0 : 1);
  return res.sort((a, b) => starts(a) - starts(b) || !!b.big - !!a.big || (a.label || a.name).localeCompare(b.label || b.name, undefined, { numeric: true }));
}
// edit distance that counts swapped neighbors as one slip (241 for 214)
function slips(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}
// the closest real room to something that matched nothing, or null when nothing is close
export function nearest(q) {
  q = q.trim().toLowerCase().replace(/^(room|rm\.?)\s*/, '');
  if (q.length < 2) return null;
  const same = (s) => [...s].sort().join('') === [...q].sort().join('');
  let best = null;
  const offer = (r, s) => {
    const n = slips(q, s);
    if (n > Math.max(1, Math.floor(q.length / 3)) + (/\d/.test(q) ? 1 : 0)) return;
    const gap = Math.abs((parseInt(s.replace(/\D/g, ''), 10) || 0) - (parseInt(q.replace(/\D/g, ''), 10) || 0));
    const score = [n, same(s) ? 0 : 1, s[0] === q[0] ? 0 : 1, gap];
    const d = best ? score.map((v, i) => v - best.score[i]).find((v) => v) : -1;
    if (d < 0) best = { r, score };
  };
  for (const r of SEARCHABLE) {
    if (r.label) offer(r, r.label.toLowerCase());
    if (!digits(r)) for (const w of [title(r), ...title(r).split(' ')]) if (w.length > 3) offer(r, w.toLowerCase());
  }
  for (const [k, v] of Object.entries(ALIASES)) offer(SEARCHABLE.find((r) => title(r).toLowerCase().includes(v)), k);
  return best?.r || null;
}
