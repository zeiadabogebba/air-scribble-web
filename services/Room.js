const crypto = require('crypto');
const { FACES, OPTIONS, DEFAULT_SETTINGS, SPEED_BONUS, TIMING, LIMITS } = require('../config/game');
const { chooseThree } = require('./words');
const { isCorrect, isClose, mask, hintPositions } = require('./guess');
const Drawing = require('../public/js/drawing');

class Room {
  constructor({ code, isPublic = false, practice = false, send, onEmpty = () => {} }) {
    Object.assign(this, { code, isPublic, practice, send, onEmpty, players: [], hostId: null, phase: 'lobby', endsAt: null, timer: null, hintTimers: [] });
    this.settings = { ...DEFAULT_SETTINGS, ...(practice && { drawTime: 0, pickTime: 0, hints: 0 }) };
    this.resetGame();
  }

  resetGame() {
    Object.assign(this, { round: 0, drawn: new Set(), used: new Set(), gallery: [], fastest: null, longest: null, results: null });
    this.clearTurn();
    this.players.forEach((p) => { p.score = 0; p.correct = 0; });
  }

  clearTurn() {
    Object.assign(this, { drawerId: null, choices: null, word: null, reveal: null, revealed: new Set(), drawing: Drawing.create(), ratings: new Map() });
    this.players.forEach((p) => { p.guessed = false; p.gain = 0; });
  }

  get(id) { return this.players.find((p) => p.id === id); }
  get online() { return this.players.filter((p) => p.connected); }
  get playing() { return ['choosing', 'drawing', 'reveal'].includes(this.phase); }
  get full() { return this.players.length >= LIMITS.maxPlayers; }
  get minPlayers() { return this.practice ? 1 : LIMITS.minPlayers; }
  get drawer() { return this.get(this.drawerId); }
  likes() { return [...this.ratings.values()].filter((v) => v === 1).length; }

  broadcast(event, data, filter = () => true) {
    this.players.forEach((p) => { if (p.connected && filter(p)) this.send(p, event, data); });
  }

  say(type, name, text, filter) { this.broadcast('chat', { type, name, text }, filter); }

  setPhase(phase, ms, then) {
    this.stopTimers();
    this.phase = phase;
    if (!ms) return;
    this.endsAt = Date.now() + ms;
    this.timer = setTimeout(then, ms);
  }

  stopTimers() {
    clearTimeout(this.timer);
    this.hintTimers.forEach(clearTimeout);
    this.hintTimers = [];
    this.timer = null;
    this.endsAt = null;
  }

  showsCamera(player) {
    return this.settings.showCamera && player.cameraOk && this.phase === 'drawing' && this.drawerId === player.id;
  }

  acceptCamera(player) { player.cameraOk = true; this.sync(); }

  stateFor(me) {
    const { code, isPublic, practice, phase, hostId, settings, round, drawerId, word } = this;
    const knowsWord = phase === 'reveal' || me.id === drawerId || me.guessed;
    return {
      code, isPublic, practice, phase, hostId, settings, round, drawerId,
      you: me.id,
      maxPlayers: LIMITS.maxPlayers,
      cameraOk: me.cameraOk,
      msLeft: this.endsAt && Math.max(0, this.endsAt - Date.now()),
      players: this.players.map(({ id, name, face, score, guessed, connected, cameraOn, cameraOk }) => ({
        id, name, face, score, guessed, connected,
        rank: 1 + this.players.filter((o) => o.score > score).length,
        ...(settings.showCamera && { cameraOn, cameraOk }),
      })),
      word: word && knowsWord ? word.word : null,
      mask: word && mask(word.word, this.revealed),
      hintsShown: this.revealed.size,
      choices: phase === 'choosing' && me.id === drawerId ? this.choices : null,
      myRating: this.ratings.get(me.id) || 0,
      reveal: phase === 'reveal' ? this.reveal : null,
      results: phase === 'gameover' ? this.results : null,
    };
  }

  sync() { this.players.forEach((p) => { if (p.connected) this.send(p, 'state', this.stateFor(p)); }); }

  join({ name, face }) {
    const base = name;
    for (let n = 2; this.players.some((p) => p.name.toLowerCase() === name.toLowerCase()); n += 1) name = `${base} ${n}`;
    const player = {
      id: crypto.randomBytes(6).toString('hex'),
      token: crypto.randomBytes(18).toString('hex'),
      name,
      face: FACES.includes(face) ? face : FACES[0],
      score: 0, gain: 0, correct: 0, guessed: false,
      connected: true, socketId: null, dropTimer: null,
      cameraOn: false, cameraOk: false,
      votes: new Set(),
    };
    this.players.push(player);
    if (!this.hostId) this.hostId = player.id;
    return player;
  }

  welcome(player, isNew) {
    clearTimeout(player.dropTimer);
    player.connected = true;
    if (isNew) this.say('system', player.name, 'joined the room!');
    this.send(player, 'draw:sync', this.drawing.done);
    if (this.isPublic) this.queuePublicStart();
    this.sync();
  }

  disconnect(player) {
    if (!player.connected) return;
    player.connected = false;
    player.dropTimer = setTimeout(() => this.remove(player), TIMING.reconnectGrace);
    this.checkAllGuessed();
    this.sync();
  }

  remove(player, reason = 'left the room.') {
    if (!this.players.includes(player)) return;
    clearTimeout(player.dropTimer);
    const wasDrawer = player.id === this.drawerId;
    this.players = this.players.filter((p) => p !== player);
    this.players.forEach((p) => p.votes.delete(player.id));
    this.ratings.delete(player.id);
    if (!this.players.length) {
      this.stopTimers();
      this.onEmpty(this);
      return;
    }
    this.say('leave', player.name, reason);
    if (this.hostId === player.id) {
      const next = this.online[0] || this.players[0];
      this.hostId = next.id;
      if (!this.isPublic) this.say('system', next.name, 'is the host now.');
    }
    if (this.playing && this.players.length < this.minPlayers) {
      this.say('leave', 'Game', 'stopped: not enough players.');
      this.backToLobby();
    } else if (wasDrawer && this.phase === 'choosing') {
      this.nextTurn();
    } else if (wasDrawer && this.phase === 'drawing') {
      this.endTurn('left', player);
    } else {
      this.checkAllGuessed();
    }
    if (this.isPublic) this.queuePublicStart();
    this.sync();
  }

  updateSettings(player, patch) {
    if (player.id !== this.hostId || this.isPublic || this.phase !== 'lobby') return;
    Object.keys(OPTIONS).forEach((key) => { if (OPTIONS[key].includes(patch[key])) this.settings[key] = patch[key]; });
    if (typeof patch.showCamera === 'boolean' && patch.showCamera !== this.settings.showCamera) {
      this.settings.showCamera = patch.showCamera;
      this.players.forEach((p) => { p.cameraOk = p === player; });
    }
    this.sync();
  }

  queuePublicStart() {
    if (this.phase !== 'lobby') return;
    if (this.online.length < LIMITS.minPlayers) this.stopTimers();
    else if (!this.timer) this.setPhase('lobby', TIMING.publicStart, () => this.start());
  }

  hostStart(player) {
    if (player.id !== this.hostId || this.isPublic) return 'Only the host can start the game.';
    if (this.playing) return 'The game is already running.';
    if (this.online.length < LIMITS.minPlayers) return 'You need at least 2 players. Invite a friend!';
    this.start();
    return null;
  }

  start() {
    if (this.online.length < this.minPlayers) { this.backToLobby(); return; }
    this.resetGame();
    this.round = 1;
    this.nextTurn();
  }

  hostToLobby(player) {
    if (player.id === this.hostId && !this.isPublic && this.phase === 'gameover') this.backToLobby();
  }

  backToLobby() {
    this.resetGame();
    this.setPhase('lobby');
    this.broadcast('draw:sync', []);
    if (this.isPublic) this.queuePublicStart();
    this.sync();
  }

  nextInLine() {
    const waiting = this.online.find((p) => !this.drawn.has(p.id));
    return waiting || ((this.practice || this.round < this.settings.rounds) && this.online[0]) || null;
  }

  nextTurn() {
    const next = this.nextInLine();
    this.clearTurn();
    if (!next) { this.gameOver(); return; }
    if (this.drawn.has(next.id)) { this.round += 1; this.drawn.clear(); }
    this.drawerId = next.id;
    this.drawn.add(next.id);
    this.choices = chooseThree(this.settings, this.used);
    this.broadcast('draw:sync', []);
    this.say('system', next.name, 'is choosing a word.');
    this.setPhase('choosing', this.settings.pickTime * 1000, () => this.beginDrawing(Math.floor(Math.random() * 3)));
    this.sync();
  }

  skip() { if (this.practice && this.phase === 'drawing') this.nextTurn(); }

  choose(player, index) {
    if (this.phase === 'choosing' && player.id === this.drawerId && [0, 1, 2].includes(index)) this.beginDrawing(index);
  }

  beginDrawing(index) {
    this.word = this.choices[index];
    this.used.add(this.word.word);
    const ms = this.settings.drawTime * 1000;
    this.setPhase('drawing', ms, () => this.endTurn('time'));
    const hints = hintPositions(this.word.word, this.settings.hints);
    hints.forEach((position, i) => {
      this.hintTimers.push(setTimeout(() => { this.revealed.add(position); this.sync(); }, (ms * (i + 1)) / (hints.length + 1)));
    });
    this.say('system', this.drawer.name, 'is drawing now!');
    this.sync();
  }

  draw(player, op) {
    if (this.phase !== 'drawing' || player.id !== this.drawerId || !Drawing.valid(op)) return;
    if (Drawing.apply(this.drawing, op)) this.broadcast('draw', op, (p) => p !== player);
    else if (['b', 'f'].includes(op[0])) this.send(player, 'draw:sync', this.drawing.done);
  }

  rate(player, value) {
    if (this.phase !== 'drawing' || player.id === this.drawerId || ![1, -1].includes(value) || this.ratings.get(player.id) === value) return;
    this.ratings.set(player.id, value);
    this.say(value === 1 ? 'like' : 'dislike', player.name, value === 1 ? 'liked the drawing!' : 'disliked the drawing.');
    this.sync();
  }

  chat(player, text) {
    if (player.id === this.drawerId && ['choosing', 'drawing'].includes(this.phase)) return;
    if (this.phase !== 'drawing') { this.say('guess', player.name, text); return; }
    if (player.guessed) {
      this.say('inside', player.name, text, (p) => p.guessed || p.id === this.drawerId);
    } else if (isCorrect(text, this.word.word)) {
      this.guessedRight(player);
    } else {
      this.say('guess', player.name, text);
      if (isClose(text, this.word.word)) this.send(player, 'chat', { type: 'close', name: player.name, text: `'${text}' is close!` });
    }
  }

  guessedRight(player) {
    const total = this.settings.drawTime * 1000;
    const left = Math.max(0, this.endsAt - Date.now());
    player.guessed = true;
    player.correct += 1;
    player.gain = this.word.points + Math.round((SPEED_BONUS * left) / total);
    player.score += player.gain;
    if (!this.fastest || total - left < this.fastest.ms) this.fastest = { name: player.name, ms: total - left };
    this.say('correct', player.name, 'guessed the word!');
    this.checkAllGuessed();
    this.sync();
  }

  checkAllGuessed() {
    if (this.phase !== 'drawing') return;
    const guessers = this.online.filter((p) => p.id !== this.drawerId);
    if (guessers.length && guessers.every((p) => p.guessed)) this.endTurn('all');
  }

  endTurn(reason, artist = this.drawer) {
    const guessers = this.players.filter((p) => p.id !== artist.id);
    if (this.players.includes(artist) && guessers.length) {
      artist.gain = Math.round(guessers.reduce((sum, p) => sum + p.gain, 0) / guessers.length);
      artist.score += artist.gain;
    }
    const items = this.drawing.done;
    const length = Drawing.longestStroke(items);
    if (length && (!this.longest || length > this.longest.px)) this.longest = { name: artist.name, px: length };
    if (items.length) this.gallery.push({ word: this.word.word, by: artist.name, likes: this.likes(), items });
    const next = this.nextInLine();
    this.reveal = {
      word: this.word.word,
      reason,
      artistId: artist.id,
      nextId: next && next.id,
      nextName: next && next.name,
      gains: this.players.map(({ id, name, face, gain }) => ({ id, name, face, gain })).sort((a, b) => b.gain - a.gain),
    };
    this.say('system', reason === 'time' ? "Time's up!" : 'Turn over!', `The word was ${this.word.word}`);
    this.setPhase('reveal', TIMING.reveal, () => this.nextTurn());
    this.sync();
  }

  gameOver() {
    const sharpest = [...this.players].sort((a, b) => b.correct - a.correct)[0];
    this.results = {
      best: [...this.gallery].sort((a, b) => b.likes - a.likes)[0],
      fastest: this.fastest,
      longest: this.longest,
      sharpest: sharpest.correct ? { name: sharpest.name, count: sharpest.correct } : null,
    };
    this.setPhase('gameover', this.isPublic ? TIMING.publicRestart : 0, () => this.start());
    this.sync();
  }

  kick(player, targetId) {
    const target = this.get(targetId);
    if (!target || target === player) return;
    if (!this.isPublic && player.id === this.hostId) { this.kickOut(target); return; }
    const others = this.players.length - 1;
    if (others < 2 || target.votes.has(player.id)) return;
    target.votes.add(player.id);
    const needed = Math.floor(others / 2) + 1;
    this.say('leave', player.name, `is voting to kick ${target.name} (${target.votes.size}/${needed})`);
    if (target.votes.size >= needed) this.kickOut(target);
  }

  kickOut(target) {
    this.send(target, 'kicked');
    this.remove(target, 'was kicked.');
  }
}

module.exports = Room;
