// What the browser remembers between visits. Keys are prefixed so the game can share an origin.
export const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem('wwpn3d:' + k);
      return v ? JSON.parse(v) : d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('wwpn3d:' + k, JSON.stringify(v));
    } catch {
      /* storage unavailable: the visit still works, it just isn't remembered */
    }
  },
};
