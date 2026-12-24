const Drawing = (() => {
  const WIDTH = 1052;
  const HEIGHT = 728;
  const PALETTE = ['#2b0b4f', '#ff5c5c', '#ff9f43', '#ffd43b', '#3ddc97', '#3da5ff', '#8b5cf6', '#8b5e3c', '#ffffff', '#ff8fc8'];
  const WHITE = 8;
  const SIZES = [6, 16, 34];
  const MAX_NUMBERS = 40000;
  const MAX_ITEMS = 2000;
  const create = () => ({ done: [], undone: [], open: false, numbers: 0, count: 0 });
  const int = (v, max) => Number.isInteger(v) && v >= 0 && v < max;
  const coord = (v) => Number.isInteger(v) && v >= -200 && v <= 1400;

  function valid(op) {
    if (!Array.isArray(op) || op.length > 512) return false;
    const [type, ...v] = op;
    if (type === 'b') return v.length === 4 && int(v[0], PALETTE.length) && int(v[1], SIZES.length) && coord(v[2]) && coord(v[3]);
    if (type === 'p') return v.length >= 2 && v.length % 2 === 0 && v.every(coord);
    if (type === 'f') return v.length === 3 && int(v[0], PALETTE.length) && int(v[1], WIDTH) && int(v[2], HEIGHT);
    return ['u', 'r', 'c'].includes(type) && v.length === 0;
  }

  function apply(d, [type, ...v]) {
    const last = d.done[d.done.length - 1];
    if (type === 'p') {
      if (!d.open || d.numbers + v.length > MAX_NUMBERS) return false;
      d.numbers += v.length;
      last.p.push(...v);
      return true;
    }
    d.open = false;
    if (type === 'u' || type === 'r') {
      const [from, to] = type === 'u' ? [d.done, d.undone] : [d.undone, d.done];
      if (!from.length) return false;
      to.push(from.pop());
      return true;
    }
    if (d.count >= MAX_ITEMS || (type === 'c' && (!last || last.k === 'c'))) return false;
    if (type === 'b') d.done.push({ k: 's', c: v[0], w: v[1], p: [v[2], v[3]] });
    if (type === 'f') d.done.push({ k: 'f', c: v[0], x: v[1], y: v[2] });
    if (type === 'c') d.done.push({ k: 'c' });
    d.open = type === 'b';
    d.count += 1;
    d.undone = [];
    return true;
  }

  function longestStroke(items) {
    const length = ({ p = [] }) => {
      let sum = 0;
      for (let i = 2; i < p.length; i += 2) sum += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
      return sum;
    };
    return Math.max(0, ...items.map(length));
  }

  return { WIDTH, HEIGHT, PALETTE, WHITE, SIZES, create, valid, apply, longestStroke };
})();
if (typeof module !== 'undefined') module.exports = Drawing;
