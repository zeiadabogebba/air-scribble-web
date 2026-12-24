class AirCamera {
  constructor({ socket, board, toast }) {
    Object.assign(this, { socket, board, toast, status: 'off', why: '', share: false, tracker: new HandTracker(), seen: new Set(), onChange: () => {} });
    Object.assign(this, { lastSeen: 0, lastMouse: 0, lastArtist: 0, lastShared: 0, pen: null, target: null, targetSince: 0, picked: false });
    this.$ = (id) => document.getElementById(id);
    this.dialog = this.$('dlg-camera');
    this.$('cam-on').addEventListener('click', () => this.start());
    this.$('cam-again').addEventListener('click', () => this.start());
    this.$('cam-off').addEventListener('click', () => { this.stop(); this.dialog.close(); });
    board.canvas.addEventListener('pointerdown', () => { this.lastMouse = Date.now(); });
    setInterval(() => this.checkLost(), 200);
    this.reset();
  }

  get on() { return this.status === 'on'; }

  start() {
    this.stop();
    this.reset('starting', 'Starting the camera… Allow it if your browser asks. The first time can take a few seconds.');
    this.tracker.start({
      onHand: (hand) => this.track(hand),
      onFrame: () => this.preview(),
      onEnd: (message) => { this.reset('failed', message); this.announce(); this.toast(message); },
    });
  }

  stop() {
    this.tracker.stop();
    this.reset();
    this.announce();
  }

  announce() { if (this.socket.connected) this.socket.emit('camera:on', this.on); }

  reset(status = 'off', text = 'Draw in the air with your finger. Sit so the camera sees your whole hand.') {
    this.status = status;
    this.why = text;
    this.seen.clear();
    this.away();
    this.$('cam-text').textContent = text;
    this.$('webcam').removeAttribute('src');
    this.render();
  }

  track(hand) {
    if (!this.on) {
      this.status = 'on';
      this.lastSeen = Date.now();
      this.$('cam-text').textContent = 'Ready! Hold your hand up in the yellow box and try each pose.';
      this.render();
      this.announce();
    }
    if (hand) this.hand(hand);
    else if (Date.now() - this.lastSeen > 250) this.away();
  }

  preview() {
    if (!this.on) return;
    ['cam-preview', 'lobby-webcam', 'webcam'].forEach((id) => {
      const canvas = this.$(`${id}-live`);
      if (!canvas.hidden && canvas.clientWidth) this.tracker.paint(canvas, 480);
    });
    if (!this.share || !this.socket.connected || Date.now() - this.lastShared < 90) return;
    this.lastShared = Date.now();
    this.tracker.picture((jpeg) => { if (this.share) this.socket.volatile.emit('camera:picture', jpeg); });
  }

  isLive(id) { return !this.$(`${id}-live`).hidden || this.$(id).hasAttribute('src'); }

  artist(jpeg) {
    this.lastArtist = Date.now();
    this.picture('webcam', jpeg);
  }

  showLive() {
    this.$('cam-preview-live').hidden = !this.on;
    this.$('lobby-webcam-live').hidden = !this.on;
    this.$('webcam-live').hidden = !this.on || !this.board.enabled;
  }

  noArtist() {
    this.lastArtist = 0;
    this.$('webcam').removeAttribute('src');
    this.onChange();
  }

  picture(id, jpeg) {
    const url = URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' }));
    const first = !this.$(id).hasAttribute('src');
    this.$(id).src = url;
    if (first) this.onChange();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  render() {
    this.showLive();
    document.body.classList.toggle('camera-on', this.on);
    this.$('cam-on').hidden = this.on || this.status === 'starting';
    this.$('cam-again').hidden = !this.on;
    this.$('cam-off').hidden = !this.on;
    document.querySelectorAll('.tool[data-dialog=camera]').forEach((b) => b.setAttribute('aria-pressed', this.on));
    document.querySelectorAll('[data-pose]').forEach((p) => p.classList.toggle('seen', this.seen.has(p.dataset.pose)));
    this.onChange();
  }

  hand({ x, y, gesture }) {
    this.lastSeen = Date.now();
    if (this.dialog.open && !this.seen.has(gesture)) { this.seen.add(gesture); this.render(); }
    const area = document.querySelector('dialog[open]') ? null : this.area();
    if (!area) { this.away(); return; }
    const px = area.left + (x / 1000) * area.width;
    const py = area.top + (y / 1000) * area.height;
    this.draw(px, py, gesture);
    this.dwell(px, py, gesture);
    this.cursor(px, py, gesture);
  }

  area() {
    if (!this.$('pick').hidden) return this.$('word-cards').getBoundingClientRect();
    if (this.board.enabled) return document.querySelector('.center').getBoundingClientRect();
    return null;
  }

  draw(px, py, gesture) {
    const { board } = this;
    const r = board.canvas.getBoundingClientRect();
    const inside = px >= r.left && px <= r.right && py >= r.top && py <= r.bottom;
    const want = board.enabled && inside && ['draw', 'erase'].includes(gesture) ? gesture : null;
    if (want !== this.pen) this.penUp();
    if (!want) return;
    const x = ((px - r.left) / r.width) * Drawing.WIDTH;
    const y = ((py - r.top) / r.height) * Drawing.HEIGHT;
    if (this.pen) { this.curve(x, y); return; }
    this.pen = want;
    this.point = [x, y];
    this.middle = [x, y];
    const { tool, size } = board;
    if (want === 'erase') { board.tool = 'eraser'; board.size = Drawing.SIZES.length - 1; }
    board.penDown(x, y);
    board.tool = tool;
    board.size = size;
  }

  curve(x, y) {
    const [ax, ay] = this.middle;
    const [bx, by] = this.point;
    this.point = [x, y];
    this.middle = [(bx + x) / 2, (by + y) / 2];
    for (let t = 1 / 6; t < 1.01; t += 1 / 6) {
      const mix = (a, b, c) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c;
      this.board.penMove(mix(ax, bx, this.middle[0]), mix(ay, by, this.middle[1]));
    }
  }

  penUp() {
    if (this.pen) { this.board.penMove(...this.point); this.board.penUp(); }
    this.pen = null;
  }

  dwell(px, py, gesture) {
    const under = ['draw', 'move'].includes(gesture) ? document.elementFromPoint(px, py) : null;
    const target = under && (under.closest('#toolbar button, .word-card') || (under.closest('#toolbar') && this.nearest(px, py)));
    if (target !== this.target) {
      if (this.target) this.target.classList.remove('dwell');
      if (target) target.classList.add('dwell');
      this.target = target;
      this.targetSince = Date.now();
      this.picked = false;
    }
    if (target && !this.picked && Date.now() - this.targetSince >= 1000) {
      this.picked = true;
      target.classList.remove('dwell');
      target.click();
    }
  }

  nearest(px, py) {
    const far = (b) => {
      const r = b.getBoundingClientRect();
      return Math.hypot(px - (r.left + r.width / 2), py - (r.top + r.height / 2));
    };
    const best = [...document.querySelectorAll('#toolbar button')].sort((a, b) => far(a) - far(b))[0];
    return far(best) < 45 ? best : null;
  }

  cursor(px, py, gesture) {
    const c = this.$('air-cursor');
    c.hidden = false;
    c.style.transform = `translate(${px}px, ${py}px)`;
    const progress = this.target && !this.picked ? Math.min(1, (Date.now() - this.targetSince) / 1000) : 0;
    c.style.setProperty('--p', `${progress * 360}deg`);
    c.dataset.gesture = gesture;
    c.querySelector('span').hidden = Boolean(this.target);
    c.querySelector('span').textContent = { draw: '☝️ drawing', move: '✌️ moving', erase: '🖐️ erasing', pause: '✊ paused' }[gesture];
  }

  away() {
    this.penUp();
    this.$('air-cursor').hidden = true;
    if (this.target) this.target.classList.remove('dwell');
    this.target = null;
  }

  checkLost() {
    const now = Date.now();
    if (this.lastArtist && now - this.lastArtist > 2000) this.noArtist();
    const lost = this.on && now - this.lastSeen > 1000;
    if (lost) this.away();
    this.$('hand-lost').hidden = !(lost && this.board.enabled && now - this.lastMouse > 4000);
  }
}
