const net = require('net');
const crypto = require('crypto');
const md5 = value => crypto.createHash('md5').update(value).digest('hex');
const startCode = Buffer.from([0, 0, 0, 1]);

// RTSP over TCP keeps video and control traffic on a single connection.
module.exports = function stream(host, user, password, channel, onFrame, fail, recording) {
  const root = 'rtsp://' + host + ':554/Streaming/';
  const base = recording
    ? root + 'tracks/' + channel + '01/?starttime=' + recording.start + '&endtime=' + recording.end
    : root + 'channels/' + channel + '01';
  const socket = net.connect(554, host);
  let seq = 0, session, challenge, method, uri, headers, timer;
  let pending = Buffer.alloc(0), fragments = [], frame = [], stamp;
  const params = new Map();
  let codec = 'HEVC';
  function send(verb, target, extra = '') {
    method = verb;
    uri = target;
    headers = extra;
    let request = verb + ' ' + target + ' RTSP/1.0\r\nCSeq: ' + (++seq) + '\r\n';
    if (session) request += 'Session: ' + session + '\r\n';
    if (challenge) {
      const {realm, nonce} = challenge;
      const a1 = md5(user + ':' + realm + ':' + password);
      const a2 = md5(verb + ':' + target);
      const response = md5(a1 + ':' + nonce + ':' + a2);
      request += 'Authorization: Digest username="' + user + '", realm="' + realm +
        '", nonce="' + nonce + '", uri="' + target + '", response="' + response + '"\r\n';
    }
    socket.write(request + extra + '\r\n');
  }
  function response(head, body) {
    if (/^RTSP\/1.0 401/.test(head) && !challenge) {
      const realm = /realm="([^"]+)"/i.exec(head);
      const nonce = /nonce="([^"]+)"/i.exec(head);
      if (!realm || !nonce) throw Error('Digest login unavailable');
      challenge = {realm: realm[1], nonce: nonce[1]};
      return send(method, uri, headers);
    }
    if (!/^RTSP\/1.0 200/.test(head)) throw Error('DVR response ' + head.slice(9, 12));
    if (method === 'DESCRIBE') {
      const video = body.split('m=video')[1].split(/\r?\nm=/)[0];
      codec = /H264/i.test(video) ? 'H264' : 'HEVC';
      const control = /a=control:([^\r\n]+)/.exec(video)[1].trim();
      const target = control.startsWith('rtsp:') ? control : base + '/' + control;
      send('SETUP', target, 'Transport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n');
    } else if (method === 'SETUP') {
      session = /Session:\s*([^;\r\n]+)/i.exec(head)[1];
      send('PLAY', base, 'Range: npt=0.000-\r\n');
      timer = setInterval(() => send('OPTIONS', base), 20000);
    }
  }
  function add(nal) {
    if (!nal.length) return;
    const type = codec === 'HEVC' ? (nal[0] >> 1) & 63 : nal[0] & 31;
    if (codec === 'HEVC' ? [32,33,34].includes(type) : [7,8].includes(type)) {
      params.set(type, nal);
    } else {
      frame.push({type, nal});
    }
  }
  function flush() {
    if (!frame.length) return;
    const key = frame.some(({type}) => codec === 'HEVC' ? type >= 16 && type <= 21 : type === 5);
    // Always emit VPS/SPS/PPS (or SPS/PPS) in decoder order.
    const units = [];
    if (key) {
      for (const type of codec === 'HEVC' ? [32,33,34] : [7,8]) {
        if (params.has(type)) units.push(params.get(type));
      }
    }
    for (const part of frame) units.push(part.nal);
    const data = [];
    for (const unit of units) data.push(startCode, unit);
    onFrame(Buffer.concat(data), stamp, key, codec, units);
    frame = [];
  }
  function rtp(packet) {
    const timestamp = packet.readUInt32BE(4);
    if (timestamp !== stamp) flush();
    stamp = timestamp;
    let offset = 12 + 4 * (packet[0] & 15);
    if (packet[0] & 16) offset += 4 + 4 * packet.readUInt16BE(offset + 2);
    const data = packet.slice(offset);
    const hevc = codec === 'HEVC';
    const type = hevc ? (data[0] >> 1) & 63 : data[0] & 31;
    if (type === (hevc ? 49 : 28)) {
      const header = data[hevc ? 2 : 1];
      if (header & 128) {
        fragments = [Buffer.from(hevc ? [(data[0] & 129) | ((header & 63) << 1), data[1]]
          : [(data[0] & 224) | (header & 31)])];
      }
      fragments.push(data.slice(hevc ? 3 : 2));
      if (header & 64) {
        add(Buffer.concat(fragments));
        fragments = [];
      }
    } else if (type === (hevc ? 48 : 24)) {
      for (let i = hevc ? 2 : 1; i + 2 <= data.length;) {
        const size = data.readUInt16BE(i);
        i += 2;
        add(data.slice(i, i + size));
        i += size;
      }
    } else add(data);
    if (packet[1] & 128) flush();
  }
  socket.on('connect', () => send('DESCRIBE', base, 'Accept: application/sdp\r\n'));
  socket.on('data', buffer => {
    try {
      pending = Buffer.concat([pending, buffer]);
      while (pending.length >= 4) {
        if (pending[0] === 36) {
          const end = 4 + pending.readUInt16BE(2);
          if (pending.length < end) break;
          if (pending[1] === 0) rtp(pending.slice(4, end));
          pending = pending.slice(end);
        } else {
          const split = pending.indexOf('\r\n\r\n');
          if (split < 0) break;
          const head = pending.slice(0, split).toString();
          const length = /Content-Length:\s*(\d+)/i.exec(head);
          const end = split + 4 + (length ? Number(length[1]) : 0);
          if (pending.length < end) break;
          response(head, pending.slice(split + 4, end).toString());
          pending = pending.slice(end);
        }
      }
    } catch (error) { socket.destroy(error); }
  });
  socket.setTimeout(15000, () => socket.destroy(Error('DVR timeout')));
  socket.on('error', error => fail(error.message));
  socket.on('close', () => clearInterval(timer));
  return socket;
};
