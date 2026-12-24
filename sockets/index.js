const { LIMITS } = require('../config/game');
const rooms = require('../services/rooms');
const camera = require('./camera');
const clean = (text, max) => (typeof text === 'string' ? text.replace(/[\s\p{Cc}]+/gu, ' ').trim().slice(0, max).trim() : '');

function limiter(max, ms) {
  let hits = [];
  return () => {
    const now = Date.now();
    hits = hits.filter((t) => now - t < ms);
    return hits.length < max && Boolean(hits.push(now));
  };
}

module.exports = (io) => {
  const send = (player, event, data) => { if (player.socketId) io.to(player.socketId).emit(event, data); };

  io.on('connection', (socket) => {
    let room = null;
    let player = null;
    const canChat = limiter(6, 4000);
    const canDraw = limiter(120, 1000);
    const canShow = limiter(15, 1000);
    const seated = () => Boolean(player && room.players.includes(player) && player.socketId === socket.id);
    const attach = (r, p, isNew, reply) => {
      if (p.socketId && p.socketId !== socket.id) send(p, 'replaced');
      room = r;
      player = p;
      player.socketId = socket.id;
      player.cameraOn = false;
      reply({ ok: true, code: room.code, token: player.token });
      room.welcome(player, isNew);
    };
    const on = (event, handler) => socket.on(event, (data, ack) => {
      const reply = [ack, data].find((x) => typeof x === 'function') || (() => {});
      try { handler(data && typeof data === 'object' ? data : {}, reply, data); } catch (err) { console.error(event, err); }
    });
    const inRoom = (event, handler) => on(event, (...args) => { if (seated()) handler(...args); });
    on('enter', (data, reply) => {
      if (seated()) return;
      const fail = (message) => reply({ ok: false, message });
      const name = clean(data.name, LIMITS.name);
      if (!name) { fail('Pick a nickname first.'); return; }
      let target;
      if (data.mode === 'join') {
        target = rooms.find(data.code);
        if (!target || target.practice) { fail("We couldn't find that room. Check the code."); return; }
        if (target.full) { fail('That room is full.'); return; }
      } else if (data.mode === 'create') {
        target = rooms.create({ isPublic: false, send });
      } else if (data.mode === 'practice') {
        target = rooms.create({ practice: true, send });
      } else {
        target = rooms.findPublic() || rooms.create({ isPublic: true, send });
      }
      attach(target, target.join({ name, face: data.face }), true, reply);
      if (target.practice) target.start();
    });
    on('resume', (data, reply) => {
      const target = rooms.find(data.code);
      const seat = target && target.players.find((p) => p.token === data.token);
      if (seat) attach(target, seat, false, reply);
      else reply({ ok: false });
    });
    inRoom('settings', (data) => room.updateSettings(player, data));
    inRoom('start', (data, reply) => { const message = room.hostStart(player); reply({ ok: !message, message }); });
    inRoom('lobby', () => room.hostToLobby(player));
    inRoom('choose', (data, reply, index) => room.choose(player, index));
    inRoom('draw', (data, reply, op) => { if (canDraw()) room.draw(player, op); });
    inRoom('skip', () => room.skip());
    inRoom('rate', (data, reply, value) => room.rate(player, value));
    inRoom('kick', (data, reply, id) => room.kick(player, id));
    inRoom('gallery', (data, reply) => reply(room.phase === 'gameover' ? room.gallery : []));
    inRoom('chat', (data, reply, raw) => {
      const text = clean(raw, LIMITS.message);
      if (!text) return;
      if (canChat()) room.chat(player, text);
      else send(player, 'chat', { type: 'leave', name: 'Slow down!', text: 'Too many messages.' });
    });
    inRoom('leave', () => { player.connected = false; room.remove(player); });
    inRoom('camera:ok', () => room.acceptCamera(player));
    camera(io, inRoom, () => ({ room, player }), canShow);
    socket.on('disconnect', () => { if (seated()) room.disconnect(player); });
  });
};
