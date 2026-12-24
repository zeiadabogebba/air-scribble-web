class HandTracker {
  static LIBRARY = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
  static MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
  static BOX = { top: 0.03, height: 0.75, shape: 1.277, widest: 0.84 };
  static TIPS = [8, 12, 16, 20];
  static JOINTS = [6, 10, 14, 18];
  static BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]];

  constructor() {
    this.canvas = document.createElement('canvas');
    this.video = Object.assign(document.createElement('video'), { muted: true, playsInline: true });
    this.video.className = 'cam-source';
    document.body.append(this.video);
    this.run = 0;
    this.lastTime = 0;
    this.clear();
  }

  clear() {
    Object.assign(this, { fingers: [false, false, false, false], gesture: 'pause', newGesture: 'pause', newCount: 0 });
    Object.assign(this, { x: null, y: null, rawX: 0, rawY: 0, speedX: 0, speedY: 0, seenTime: 0, points: null });
  }

  static load() {
    HandTracker.loading ||= HandTracker.inWorker().catch((error) => {
      console.warn('Tracking on the page instead of a worker.', error);
      return HandTracker.onPage();
    });
    HandTracker.loading.catch(() => { HandTracker.loading = null; });
    return HandTracker.loading;
  }

  static async inWorker() {
    const worker = new Worker('/js/hand-worker.js', { type: 'module' });
    const waiting = new Map();
    let count = 0;
    const ask = (message, transfer = []) => new Promise((resolve, reject) => {
      count += 1;
      waiting.set(count, { resolve, reject });
      worker.postMessage({ ...message, id: count }, transfer);
    });
    worker.onmessage = ({ data }) => {
      const { resolve, reject } = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) reject(new Error(data.error));
      else resolve(data);
    };
    worker.onerror = () => {
      waiting.forEach(({ reject }) => reject(new Error('The tracking worker stopped.')));
      waiting.clear();
    };
    try {
      await ask({ library: HandTracker.LIBRARY, model: HandTracker.MODEL });
    } catch (error) { worker.terminate(); throw error; }
    return async (video, time) => {
      const bitmap = await createImageBitmap(video);
      return (await ask({ bitmap, time }, [bitmap])).hand;
    };
  }

  static async onPage() {
    const { FilesetResolver, HandLandmarker } = await import(`${HandTracker.LIBRARY}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${HandTracker.LIBRARY}/wasm`);
    const detector = await HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: HandTracker.MODEL, delegate: 'CPU' },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.6,
    });
    return async (video, time) => detector.detectForVideo(video, time).landmarks[0] || null;
  }

  static explain({ name }) {
    return {
      NotAllowedError: 'The camera is blocked. Allow it in your browser settings and try again. If you opened this inside another app, open it in Chrome or Safari.',
      NotFoundError: "We can't find a webcam on this device.",
      NotReadableError: "We can't open your webcam. Is another app using it?",
      InsecureError: 'The camera only works on https or localhost.',
      InAppError: "This app's browser can't use the camera. Open this page in Chrome or Safari.",
    }[name] || "Hand tracking couldn't start. Check your connection and try again.";
  }

  async start({ onHand, onFrame, onEnd }) {
    this.stop();
    this.clear();
    const { run, video } = this;
    const current = () => run === this.run;
    const fail = (error) => {
      if (!current()) return;
      console.error(error);
      this.stop();
      onEnd(HandTracker.explain(error));
    };
    try {
      if (!navigator.mediaDevices) throw Object.assign(new Error('No camera access'), { name: window.isSecureContext ? 'InAppError' : 'InsecureError' });
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      });
      if (!current()) { stream.getTracks().forEach((t) => t.stop()); return; }
      this.stream = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => fail({ name: 'NotReadableError' }));
      video.srcObject = stream;
      const [detect] = await Promise.all([HandTracker.load(), video.play()]);
      if (!current()) return;
      this.stayAwake(current);
      let busy = false;
      let missed = false;
      const look = async () => {
        busy = true;
        missed = false;
        try {
          const now = performance.now();
          this.lastTime = Math.max(this.lastTime + 1, now);
          const { videoWidth: w, videoHeight: h } = video;
          const found = await detect(video, this.lastTime);
          if (!current()) return;
          this.points = found && found.map((p) => [p.x * w, p.y * h]);
          onHand(this.track(this.points, w, h, now / 1000));
        } catch (error) {
          HandTracker.loading = null;
          fail(error);
        } finally { busy = false; }
        if (missed && current()) look();
      };
      const nextFrame = (fn) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(fn) : requestAnimationFrame(fn));
      const step = () => {
        if (!current()) return;
        nextFrame(step);
        if (!video.videoWidth) return;
        onFrame();
        if (busy) missed = true;
        else look();
      };
      step();
    } catch (error) { fail(error); }
  }

  async stayAwake(current) {
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (current()) this.lock = lock;
      else lock.release();
    } catch { this.lock = null; }
  }

  stop() {
    this.run += 1;
    if (this.lock) this.lock.release();
    this.lock = null;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  static box(w, h) {
    const { top, shape, widest } = HandTracker.BOX;
    const height = h * HandTracker.BOX.height;
    const width = Math.min(height * shape, w * widest);
    return { x: (w - width) / 2, y: h * top, width, height };
  }

  track(points, w, h, now) {
    if (!points) { this.steady('pause'); return null; }
    const box = HandTracker.box(w, h);
    const limit = (v) => Math.max(0, Math.min(1000, v));
    const x = limit(1000 - ((points[8][0] - box.x) * 1000) / box.width);
    const y = limit(((points[8][1] - box.y) * 1000) / box.height);
    const found = this.findGesture(points);
    if (this.x === null || !['draw', 'erase'].includes(this.gesture) || found === this.gesture) this.smooth(x, y, now);
    return { x: this.x, y: this.y, gesture: this.steady(found) };
  }

  findGesture(points) {
    const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    HandTracker.TIPS.forEach((tip, i) => {
      const ratio = far(points[tip], points[0]) / Math.max(1, far(points[HandTracker.JOINTS[i]], points[0]));
      if (ratio > 1.15) this.fingers[i] = true;
      else if (ratio < 1.03) this.fingers[i] = false;
    });
    const [index, middle, ring, little] = this.fingers;
    if (index && middle && ring && little) return 'erase';
    if (index && !middle && !ring) return 'draw';
    return index || middle ? 'move' : 'pause';
  }

  steady(found) {
    if (found !== this.newGesture) { this.newGesture = found; this.newCount = 0; }
    this.newCount += 1;
    if (this.newCount >= 3) this.gesture = found;
    return this.gesture;
  }

  smooth(x, y, now) {
    const seconds = Math.max(0.005, now - this.seenTime);
    this.seenTime = now;
    if (this.x === null || seconds > 0.25) {
      Object.assign(this, { x, y, rawX: x, rawY: y, speedX: 0, speedY: 0 });
      return;
    }
    const blend = (a, b, t) => a + (b - a) * t;
    const amount = (cutoff) => { const step = 2 * Math.PI * cutoff * seconds; return step / (step + 1); };
    this.speedX = blend(this.speedX, (x - this.rawX) / seconds, amount(1));
    this.speedY = blend(this.speedY, (y - this.rawY) / seconds, amount(1));
    this.rawX = x;
    this.rawY = y;
    const speed = Math.max(0, Math.hypot(this.speedX, this.speedY) - 60);
    const t = amount(0.8 + 0.015 * speed);
    this.x = blend(this.x, x, t);
    this.y = blend(this.y, y, t);
  }

  paint(canvas, width) {
    const { points, video: { videoWidth: w, videoHeight: h } } = this;
    const scale = width / w;
    const height = Math.round(h * scale);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.video, 0, 0, width, height);
    ctx.scale(scale, scale);
    const box = HandTracker.box(w, h);
    const thin = w / 320;
    Object.assign(ctx, { lineWidth: 2 * thin, strokeStyle: '#ffff00' });
    ctx.strokeRect(box.x, box.y, box.width, box.height);
    if (!points) return;
    ctx.strokeStyle = '#3ddc97';
    HandTracker.BONES.forEach((bone) => {
      ctx.beginPath();
      bone.forEach((i) => ctx.lineTo(...points[i]));
      ctx.stroke();
    });
    ctx.fillStyle = '#ff5c5c';
    ctx.beginPath();
    ctx.arc(...points[8], 5 * thin, 0, 7);
    ctx.fill();
  }

  picture(send) {
    this.paint(this.canvas, 320);
    this.canvas.toBlob((jpeg) => { if (jpeg) send(jpeg); }, 'image/jpeg', 0.7);
  }
}
