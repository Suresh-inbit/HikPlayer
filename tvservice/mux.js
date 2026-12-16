// Package encoded frames into MPEG transport stream segments without transcoding.
function table(hex) {
  const bytes = Buffer.from(hex, 'hex');
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte << 24;
    for (let i = 0; i < 8; i++) crc = (crc << 1) ^ (crc < 0 ? 0x04c11db7 : 0);
  }
  const result = Buffer.alloc(bytes.length + 5);
  bytes.copy(result, 1);
  result.writeUInt32BE(crc >>> 0, bytes.length + 1);
  return result;
}
module.exports = function mux(complete, continuous = false) {
  const counters = {};
  let packets = [], first, last, ticks = 90000;
  function packetize(pid, bytes, clock) {
    let pos = 0;
    while (pos < bytes.length) {
      const packet = Buffer.alloc(188, 255);
      packet[0] = 0x47;
      packet[1] = (pid >> 8) | (pos === 0 ? 64 : 0);
      packet[2] = pid & 255;
      const pcr = clock !== undefined && pos === 0;
      const size = Math.min(bytes.length - pos, pcr ? 176 : 184);
      const padding = 184 - size;
      const count = counters[pid] || 0;
      packet[3] = (padding ? 0x30 : 0x10) | count;
      counters[pid] = (count + 1) & 15;
      if (padding) packet[4] = padding - 1;
      if (padding > 1) packet[5] = pcr ? 16 : 0;
      if (pcr) {
        packet.writeUInt32BE(Math.floor(clock / 2) >>> 0, 6);
        packet[10] = ((clock & 1) << 7) | 126;
        packet[11] = 0;
      }
      bytes.copy(packet, 188 - size, pos, pos + size);
      packets.push(packet);
      pos += size;
    }
  }
  function frame(data, timestamp, key, codec) {
    if (!key && first === undefined) return;
    if (last !== undefined) ticks += (timestamp - last) | 0;
    last = timestamp;
    // Recordings can have five seconds between keyframes. Start on a keyframe,
    // then keep the decoder running across short, contiguous TS segments.
    if (first !== undefined && (key || continuous) && ticks - first >= 89900) {
      complete(Buffer.concat(packets), (ticks - first) / 90000);
      packets = [];
      first = undefined;
    }
    if (first === undefined) {
      first = ticks;
      packetize(0, table('00b00d0001c100000001f000'));
      packetize(4096, table('02b0120001c10000e100f000' + (codec === 'HEVC' ? '24' : '1b') + 'e100f000'));
    }
    if (ticks - first > 1800000 || packets.length > 60000) throw Error('Keyframe interval too long');
    const pts = ticks + 18000;
    const header = Buffer.from([0,0,1,224,0,0,128,128,5,
      33 | ((Math.floor(pts / 1073741824) & 7) << 1),
      (pts >>> 22) & 255, ((pts >>> 14) & 254) | 1,
      (pts >>> 7) & 255, ((pts << 1) & 254) | 1]);
    packetize(256, Buffer.concat([header, data]), ticks);
  };
  frame.finish = () => {
    if (packets.length) complete(Buffer.concat(packets), (ticks - first + 3600) / 90000);
  };
  return frame;
};
