// The first thing on screen, and the thing on screen when nothing else works. It loads without
// three.js, draws the lantern, then fetches the 3D view. If that never arrives it says so and
// offers the map, which doesn't need it.
import { $, el, button } from './ui.js';
import { paintLantern } from './lantern.js';
import { book, openBook, closeBook } from './book.js';
import { countLine, litCount, onLights } from './rooms.js';

const lantern = $('#lantern');
const paint = () => $('#start').classList.contains('on') && paintLantern(lantern);
paint();
document.fonts?.ready.then(paint);
addEventListener('resize', paint);
onLights(paint);

const note = (name, line, ...acts) => $('#startnote').replaceChildren(
  el('div', { className: 'name', textContent: name }),
  el('div', { className: 'line', textContent: line }),
  el('div', { className: 'acts' }, ...acts),
);

let phase = 'loading'; // loading | ready | out
export function progress(pct) {
  $('#loadbar i').style.width = pct + '%';
  return new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
}
export function ready(begin) {
  if (phase === 'out') return;
  phase = 'ready';
  clearTimeout(slow);
  const go = button(litCount() ? 'Walk back in' : 'Walk in', begin);
  go.id = 'go';
  go.classList.add('primary');
  $('#loadbar').hidden = true;
  note(litCount() ? 'Welcome back' : 'The door is open', litCount() ? `${countLine()}.`.replace('..', '.') : 'Every room is dark until you walk in.', go);
  go.focus({ preventScroll: true });
}

const retry = () => {
  const b = button('Try the switch again', () => location.reload());
  b.classList.add('primary');
  return b;
};
const mapButton = () => button('Look at the map', () => openBook('map'));
// why: 'load' (the 3D library or a file didn't arrive), 'webgl' (no 3D graphics here), 'lost'
// (the graphics stopped while walking)
export function powerOut(why = 'load', err) {
  if (err) console.error(err);
  phase = 'out';
  clearTimeout(slow);
  book.world = null;
  closeBook();
  document.exitPointerLock?.();
  $('#start').classList.add('on');
  $('#loadbar').hidden = true;
  $('#startfoot .keys').hidden = true; // nothing to walk in
  paint();
  const n = litCount();
  const kept = n ? 'Every room you’ve lit is saved.' : 'The map still works.';
  const line = !navigator.onLine ? `You’re offline, so the 3D view can’t load. ${kept}`
    : why === 'webgl' ? `This browser can’t start 3D graphics. Turning on hardware acceleration in its settings usually fixes it. ${kept}`
    : why === 'lost' ? `The 3D view stopped. ${kept}`
    : `The 3D view didn’t load. ${kept}`;
  note('The power’s out', line, retry(), mapButton());
}
// a slow connection isn't a failure: say so, offer the map, and keep waiting
const slow = setTimeout(() => {
  if (phase === 'loading') note('Still finding the keys', 'The 3D view is taking its time. The map is ready if you want it.', mapButton(), retry());
}, 20000);

import('./main.js').catch((e) => powerOut(/webgl/i.test(e?.message) ? 'webgl' : 'load', e));
