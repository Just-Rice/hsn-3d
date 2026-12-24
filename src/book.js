// The one menu: Map, Find, Places and You, always in the same order and the same spot. It only
// needs the floor plans. main.js fills in `book.world` once the 3D view is running; without it
// (the 3D view didn't load) the map and the search still work, just without the walking.
import { $, $$, button, el, hush, isTouch } from './ui.js';
import { BOUNDS, drawLantern, roomAtIso } from './lantern.js';
import { cap, countLine, floorWord, kind, lit, nearest, onLights, search, spoken, title } from './rooms.js';

export const book = {
  open: null, // 'map' | 'find' | 'places' | 'you'
  // set by main.js: { me(), path(), walkTo(room), jumpTo(room), jumpAt(x, z, level), campus: { bounds, draw(g, k), at(x, z) }, onOpen(page), onClose() }
  world: null,
};

export function closeBook() {
  if (!book.open) return;
  book.open = null;
  $('#book').classList.remove('on');
  document.activeElement?.blur?.();
  book.world?.onClose();
  book.onClose?.();
}
export function openBook(page) {
  if (book.open === page) return closeBook();
  book.open = page;
  hush();
  $('#book').classList.add('on');
  // nowhere to go without the 3D view
  for (const b of $$('#book [data-page="places"], #book [data-page="you"]')) b.hidden = !book.world;
  for (const s of $$('#book section')) s.hidden = s.id !== 'p-' + page;
  for (const b of $$('#book nav [data-page]')) b.setAttribute('aria-current', b.dataset.page === page ? 'page' : 'false');
  book.world?.onOpen(page);
  if (page === 'map') openMap();
  if (page === 'find') {
    $('#findq').value = '';
    renderFind('');
    if (!isTouch) setTimeout(() => $('#findq').focus(), 30);
  }
}
$$('#book nav [data-page]').forEach((b) => b.addEventListener('click', () => book.open !== b.dataset.page && openBook(b.dataset.page)));
$('#bookclose').addEventListener('click', closeBook);
// main.js owns the keyboard once it's running
addEventListener('keydown', (e) => e.key === 'Escape' && !book.world && closeBook());

// ------------------------------------------------------------------ map
// Three sheets: the lantern with either floor on top, and the campus outside (north up).
let sheet = '1', hover = null, picked = null;
const canvas = $('#bigmap');
const views = {}; // per sheet: center (u, v) and CSS px per unit
const indoors = () => sheet !== 'out';
const bounds = () => (indoors() ? BOUNDS : book.world.campus.bounds);
function fit() {
  const B = bounds();
  const k = Math.min(canvas.clientWidth / (B.u1 - B.u0), canvas.clientHeight / (B.v1 - B.v0));
  const V = { u: (B.u0 + B.u1) / 2, v: (B.v0 + B.v1) / 2, k };
  // on a phone the whole school is too small to tap, so start closer, on you
  const me = book.world?.me();
  if (indoors() && canvas.clientWidth < 700) {
    V.k = k * 1.7;
    if (me) [V.u, V.v] = me.iso;
  }
  views[indoors() ? 'in' : 'out'] = V;
}
const view = () => views[indoors() ? 'in' : 'out'];
function clamp() {
  const B = bounds(), V = view(), w = canvas.clientWidth, h = canvas.clientHeight;
  const kMin = Math.min(w / (B.u1 - B.u0), h / (B.v1 - B.v0));
  V.k = Math.max(kMin, Math.min(indoors() ? 4 : 30, V.k));
  const hw = Math.min(w / 2 / V.k, (B.u1 - B.u0) / 2), hh = Math.min(h / 2 / V.k, (B.v1 - B.v0) / 2);
  V.u = Math.max(B.u0 + hw, Math.min(B.u1 - hw, V.u));
  V.v = Math.max(B.v0 + hh, Math.min(B.v1 - hh, V.v));
}
const toMap = (e) => {
  const r = canvas.getBoundingClientRect(), V = view();
  return [V.u + (e.clientX - r.left - r.width / 2) / V.k, V.v + (e.clientY - r.top - r.height / 2) / V.k];
};
export function drawMap() {
  if (book.open !== 'map') return;
  const dpr = Math.min(2, devicePixelRatio), w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
  if (!view()) fit();
  clamp();
  const g = canvas.getContext('2d'), V = view(), k = V.k * dpr;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.setTransform(k, 0, 0, k, w / 2 - V.u * k, h / 2 - V.v * k);
  if (indoors()) drawLantern(g, k, { lv: +sheet, hover: (picked?.room || hover)?.idx, path: book.world?.path(), me: book.world?.me() });
  else book.world.campus.draw(g, k, picked);
}
function openMap() {
  const me = book.world?.me();
  sheet = me && !me.inside ? 'out' : String(me ? me.lv : 1);
  if (!book.world) sheet = '1';
  picked = hover = null;
  $('#mapfloor [data-sheet="out"]').hidden = !book.world;
  delete views.in;
  showSheet();
}
function showSheet() {
  for (const b of $$('#mapfloor button')) b.setAttribute('aria-pressed', b.dataset.sheet === sheet);
  mapNote();
  drawMap();
}
$$('#mapfloor button').forEach((b) => b.addEventListener('click', () => {
  sheet = b.dataset.sheet;
  picked = hover = null;
  showSheet();
}));
// what the map says under itself: the count, or the place you picked and what to do about it
function mapNote() {
  const box = $('#mapnote');
  const r = picked?.room;
  if (r) {
    const on = lit.has(r.idx);
    const acts = book.world ? [button('Light the way', () => book.world.walkTo(r)), button('Go there now', () => book.world.jumpTo(r))] : [];
    acts[0]?.classList.add('primary');
    box.replaceChildren(
      el('div', {}, el('div', { className: 'name', textContent: title(r) }), el('div', { className: 'line', textContent: `${kind(r) ? kind(r) + ', ' : ''}${kind(r) ? floorWord(r.level) : cap(floorWord(r.level))}. ${on ? 'The light’s on.' : 'Still dark.'}` })),
      el('div', { className: 'acts' }, ...acts),
    );
  } else if (picked) {
    const go = button('Go there now', () => book.world.jumpAt(picked.x, picked.z));
    go.classList.add('primary');
    box.replaceChildren(
      el('div', {}, el('div', { className: 'name', textContent: picked.name }), el('div', { className: 'line', textContent: 'Out in the snow.' })),
      el('div', { className: 'acts' }, go),
    );
  } else {
    box.replaceChildren(el('div', {}, el('div', { className: 'name', textContent: countLine() }), el('div', { className: 'line', textContent: `${isTouch ? 'Tap' : 'Click'} a ${indoors() ? 'room' : 'spot'} to ${book.world ? 'go there' : 'see which it is'}. ${isTouch ? 'Pinch' : 'Scroll'} to get closer.` })));
  }
}
onLights(() => {
  if (book.open === 'map') { mapNote(); drawMap(); }
});
function placeAt(e) {
  const [u, v] = toMap(e);
  if (indoors()) {
    const room = roomAtIso(u, v, +sheet);
    return room ? { room } : null;
  }
  return book.world.campus.at(-v, u);
}
{
  const ptrs = new Map();
  let moved = 0, pinch = 0;
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [u, v] = toMap(e), V = view(), r = canvas.getBoundingClientRect();
    V.k *= Math.exp(-Math.sign(e.deltaY) * 0.18);
    clamp();
    V.u = u - (e.clientX - r.left - r.width / 2) / V.k; // keep the spot under the cursor
    V.v = v - (e.clientY - r.top - r.height / 2) / V.k;
    drawMap();
  }, { passive: false });
  canvas.addEventListener('pointerdown', (e) => {
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    canvas.setPointerCapture(e.pointerId);
    if (ptrs.size === 1) moved = 0;
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p) {
      if (e.pointerType !== 'mouse' || !indoors()) return;
      const r = placeAt(e)?.room || null;
      canvas.style.cursor = r ? 'pointer' : '';
      if (r !== hover) { hover = r; drawMap(); }
      return;
    }
    const dx = e.clientX - p[0], dy = e.clientY - p[1], V = view();
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) V.k *= d / pinch;
      pinch = d;
      moved += 10;
    } else {
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved < 5) return;
      V.u -= dx / V.k;
      V.v -= dy / V.k;
    }
    drawMap();
  });
  const up = (e) => {
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = 0;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('click', (e) => {
    if (moved > 8) return;
    picked = placeAt(e);
    mapNote();
    drawMap();
  });
  // the old shortcut still works, and the caption offers the way back
  canvas.addEventListener('dblclick', (e) => {
    const p = placeAt(e);
    if (!p || !book.world) return;
    if (p.room) book.world.jumpTo(p.room);
    else book.world.jumpAt(p.x, p.z);
  });
  addEventListener('resize', drawMap);
}

// ------------------------------------------------------------------ find
const pick = (r) => {
  if (book.world) return book.world.walkTo(r);
  openBook('map');
  sheet = String(r.level);
  picked = { room: r };
  showSheet();
};
function renderFind(q) {
  const list = $('#findres'), note = $('#findnote');
  const res = search(q);
  note.replaceChildren();
  if (!res.length) {
    const near = nearest(q), said = q.trim();
    list.replaceChildren();
    note.append(
      el('div', { className: 'name', textContent: `No door says ${said}` }),
      el('div', { className: 'line', textContent: near ? `${cap(spoken(near))} is ${floorWord(near.level)}, if that’s the one.` : 'Try a number, like 214 or A109, or a place, like pool.' }),
      el('div', { className: 'acts' },
        near && Object.assign(button(`${book.world ? 'Light the way to' : 'Show me'} ${spoken(near)}`, () => pick(near)), { id: 'nearest' }),
        button('Search again', () => {
          $('#findq').value = '';
          renderFind('');
          $('#findq').focus();
        }),
      ),
    );
    note.querySelector('#nearest')?.classList.add('primary');
    return;
  }
  list.replaceChildren(...res.slice(0, 120).map((r) => {
    const on = lit.has(r.idx);
    return el('button', { className: 'item' + (on ? ' lit' : ''), type: 'button', onclick: () => pick(r) }, title(r), el('small', { textContent: `${cap(floorWord(r.level))}${on ? ', lit' : ''}` }));
  }));
}
$('#findq').addEventListener('input', (e) => renderFind(e.target.value));
$('#findq').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') ($('#findres .item') || $('#nearest'))?.click();
});
