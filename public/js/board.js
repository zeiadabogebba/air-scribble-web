class Painter {
  constructor(canvas) {
    canvas.width = Drawing.WIDTH;
    canvas.height = Drawing.HEIGHT;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.wipe();
  }

  wipe() {
    this.ctx.fillStyle = '#fff';
    this.ctx.fillRect(0, 0, Drawing.WIDTH, Drawing.HEIGHT);
  }

  all(items) {
    this.wipe();
    items.forEach((item) => {
      if (item.k === 's') this.stroke(item, 0);
      else if (item.k === 'f') this.fill(item);
      else this.wipe();
    });
  }

  stroke({ p, c, w }, from) {
    const { ctx } = this;
    ctx.strokeStyle = Drawing.PALETTE[c];
    ctx.lineWidth = Drawing.SIZES[w];
    const line = (a, b) => {
      ctx.beginPath();
      ctx.moveTo(p[a], p[a + 1]);
      ctx.lineTo(p[b], p[b + 1]);
      ctx.stroke();
    };
    if (p.length === 2) line(0, 0);
    for (let i = from * 2 + 2; i < p.length; i += 2) line(i - 2, i);
  }

  fill({ x, y, c }) {
    const W = Drawing.WIDTH;
    const H = Drawing.HEIGHT;
    const image = this.ctx.getImageData(0, 0, W, H);
    const px = new Uint32Array(image.data.buffer);
    const rgb = parseInt(Drawing.PALETTE[c].slice(1), 16);
    const color = ((255 << 24) | ((rgb & 255) << 16) | (rgb & 0xff00) | (rgb >> 16)) >>> 0;
    const start = px[y * W + x];
    if (start === color) return;
    const gap = (a, b, shift) => Math.abs(((a >> shift) & 255) - ((b >> shift) & 255));
    const same = (v) => gap(v, start, 0) + gap(v, start, 8) + gap(v, start, 16) < 90;
    const seen = new Uint8Array(W * H);
    const stack = [y * W + x];
    while (stack.length) {
      const at = stack.pop();
      if (seen[at] || !same(px[at])) continue;
      seen[at] = 1;
      px[at] = color;
      if (at % W > 0) stack.push(at - 1);
      if (at % W < W - 1) stack.push(at + 1);
      if (at >= W) stack.push(at - W);
      if (at < W * (H - 1)) stack.push(at + W);
    }
    this.ctx.putImageData(image, 0, 0);
  }
}

class Board {
  constructor(canvas, send) {
    Object.assign(this, { canvas, send, enabled: false, tool: 'brush', color: 0, size: 1, last: null, batch: [] });
    this.painter = new Painter(canvas);
    this.drawing = Drawing.create();
    setInterval(() => this.flush(), 33);
    this.listen();
  }

  load(items) {
    Object.assign(this, { last: null, batch: [] });
    this.drawing = { ...Drawing.create(), done: items, count: items.length };
    this.drawing.numbers = items.reduce((n, item) => n + (item.p ? item.p.length : 0), 0);
    this.drawing.open = items.length > 0 && items[items.length - 1].k === 's';
    this.painter.all(items);
  }

  apply(op) {
    const { done } = this.drawing;
    const tail = done[done.length - 1];
    const before = tail && tail.p ? tail.p.length / 2 : 0;
    if (!Drawing.apply(this.drawing, op)) return false;
    const item = done[done.length - 1];
    if (op[0] === 'b') this.painter.stroke(item, 0);
    else if (op[0] === 'p') this.painter.stroke(item, before - 1);
    else if (op[0] === 'f') this.painter.fill(item);
    else this.painter.all(done);
    return true;
  }

  setEnabled(on) {
    if (!on) { this.last = null; this.batch = []; }
    this.enabled = on;
  }

  act(op) {
    if (!this.enabled) return false;
    this.penUp();
    const changed = this.apply(op);
    if (changed) this.send(op);
    return changed;
  }

  penDown(x, y) {
    x = Math.round(x);
    y = Math.round(y);
    if (this.tool === 'fill') {
      if (Drawing.valid(['f', this.color, x, y])) this.act(['f', this.color, x, y]);
      return;
    }
    const color = this.tool === 'eraser' ? Drawing.WHITE : this.color;
    if (this.act(['b', color, this.size, x, y])) this.last = [x, y];
  }

  penMove(x, y) {
    if (!this.last || !this.enabled) return;
    x = Math.max(-100, Math.min(Drawing.WIDTH + 100, Math.round(x)));
    y = Math.max(-100, Math.min(Drawing.HEIGHT + 100, Math.round(y)));
    if (Math.hypot(x - this.last[0], y - this.last[1]) < 2) return;
    this.last = [x, y];
    if (!this.apply(['p', x, y])) return;
    this.batch.push(x, y);
    if (this.batch.length > 400) this.flush();
  }

  penUp() {
    this.flush();
    this.last = null;
  }

  flush() {
    if (this.batch.length) this.send(['p', ...this.batch]);
    this.batch = [];
  }

  listen() {
    const { canvas } = this;
    let pointer = null;
    const at = (e) => {
      const r = canvas.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * Drawing.WIDTH, ((e.clientY - r.top) / r.height) * Drawing.HEIGHT];
    };
    const up = (e) => { if (e.pointerId === pointer) { pointer = null; this.penUp(); } };
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled || pointer !== null || e.button !== 0) return;
      e.preventDefault();
      pointer = e.pointerId;
      canvas.setPointerCapture(pointer);
      this.penDown(...at(e));
    });
    canvas.addEventListener('pointermove', (e) => { if (e.pointerId === pointer) (e.getCoalescedEvents?.() || [e]).forEach((m) => this.penMove(...at(m))); });
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
  }
}
