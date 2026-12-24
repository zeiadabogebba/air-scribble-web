window.Sound = (() => {
  let ctx = null;
  const TUNES = {
    join: [[520, 0, 0.09], [700, 0.08, 0.1]],
    leave: [[420, 0, 0.1], [300, 0.09, 0.12]],
    correct: [[660, 0, 0.1], [880, 0.09, 0.1], [1180, 0.18, 0.16]],
    turn: [[440, 0, 0.1], [660, 0.1, 0.16]],
    tick: [[1000, 0, 0.04]],
    good: [[523, 0, 0.1], [659, 0.1, 0.1], [784, 0.2, 0.2]],
    bad: [[392, 0, 0.16], [311, 0.15, 0.26]],
    win: [[523, 0, 0.14], [659, 0.13, 0.14], [784, 0.26, 0.14], [1047, 0.39, 0.4]],
  };
  const sound = { muted: localStorage.getItem('as-muted') === '1', volume: Number(localStorage.getItem('as-volume') ?? 60) };
  sound.save = () => {
    localStorage.setItem('as-muted', sound.muted ? '1' : '0');
    localStorage.setItem('as-volume', sound.volume);
  };
  sound.play = (name) => {
    if (sound.muted || !sound.volume) return;
    ctx = ctx || new AudioContext();
    ctx.resume();
    TUNES[name].forEach(([freq, start, length]) => {
      const at = ctx.currentTime + start;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.25 * (sound.volume / 100), at);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + length);
    });
  };
  return sound;
})();
