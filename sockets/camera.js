const MAX_PICTURE = 60000;
const isJpeg = (data) => Buffer.isBuffer(data) && data.length <= MAX_PICTURE && data[0] === 0xff && data[1] === 0xd8;

module.exports = (io, inRoom, seat, canShow) => {
  inRoom('camera:on', (data, reply, value) => {
    const { room, player } = seat();
    const cameraOn = value === true;
    if (player.cameraOn === cameraOn) return;
    player.cameraOn = cameraOn;
    room.sync();
  });
  inRoom('camera:picture', (data, reply, jpeg) => {
    const { room, player } = seat();
    if (!player.cameraOn || !room.showsCamera(player) || !isJpeg(jpeg) || !canShow()) return;
    room.online.forEach((p) => { if (p !== player) io.to(p.socketId).volatile.emit('artist:camera', jpeg); });
  });
};
