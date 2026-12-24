// The one voice of the app. Everything it has to say appears in the same place, as the caption
// of the room you're in: a name, a line under it, and at most two things to do about it.
export const $ = (s) => document.querySelector(s);
export const $$ = (s) => [...document.querySelectorAll(s)];
export const isTouch = matchMedia('(pointer: coarse)').matches;
export const calm = matchMedia('(prefers-reduced-motion: reduce)');

export const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k !== null && k !== undefined));
  return e;
};
export const button = (label, onclick, key) => {
  const b = el('button', { className: 'btn', type: 'button', onclick }, label);
  if (key && !isTouch) b.append(el('kbd', { textContent: key }));
  return b;
};

let timer = 0, holdUntil = 0, acts = [], waiting = null;
// acts: [[label, fn], …]. The first one also answers to the Z key, because the mouse is
// usually captured by the view. A caption with something to undo stays up longer, and passing
// a room name doesn't push it away.
export function say(titleText, line = '', { actions = [], ms = actions.length ? 9000 : 3200 } = {}) {
  acts = actions;
  waiting = null;
  holdUntil = actions.length || ms > 4000 ? performance.now() + ms : 0;
  const box = $('#cap');
  box.replaceChildren(
    el('div', { className: 'name', textContent: titleText }),
    el('div', { className: 'line', textContent: line, hidden: !line }),
  );
  if (actions.length)
    box.append(el('div', { className: 'acts' }, ...actions.map(([label, fn], i) => button(label, () => act(i, fn), i === 0 ? 'Z' : null))));
  box.classList.add('on');
  clearTimeout(timer);
  timer = setTimeout(quiet, ms);
}
function quiet() {
  $('#cap').classList.remove('on');
  acts = [];
  holdUntil = 0;
  if (waiting) say(...waiting);
}
// stop talking, for a page that has its own things to say
export function hush() {
  waiting = null;
  clearTimeout(timer);
  quiet();
}
function act(i, fn) {
  quiet();
  fn?.();
}
// a passing remark, such as the name of the hallway: waits its turn if something is being said
export function murmur(...args) {
  if (performance.now() < holdUntil) waiting = args;
  else say(...args);
}
export const answer = () => acts.length && act(0, acts[0][1]);

// The menu buttons show up when you reach for them and leave when you walk.
let wakeTimer = 0;
export function wake(ms = 3500) {
  document.body.classList.add('awake');
  clearTimeout(wakeTimer);
  wakeTimer = setTimeout(() => document.body.classList.remove('awake'), ms);
}
