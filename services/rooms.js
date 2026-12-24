const Room = require('./Room');
const rooms = new Map();
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const random = (n) => Math.floor(Math.random() * n);

function newCode() {
  const letters = [1, 2, 3].map(() => LETTERS[random(LETTERS.length)]).join('');
  const code = `${letters}-${1000 + random(9000)}`;
  return rooms.has(code) ? newCode() : code;
}

function create(options) {
  const room = new Room({ ...options, code: newCode(), onEmpty: (r) => rooms.delete(r.code) });
  rooms.set(room.code, room);
  return room;
}

function find(code) {
  const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return rooms.get(`${clean.slice(0, 3)}-${clean.slice(3)}`);
}

function findPublic() {
  return [...rooms.values()]
    .filter((r) => r.isPublic && !r.full)
    .sort((a, b) => b.players.length - a.players.length)[0];
}

module.exports = { create, find, findPublic };
