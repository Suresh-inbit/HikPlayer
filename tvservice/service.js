const Service = require('webos-service');
const service = new Service(require('./package.json').name);
const http = require('http');
const crypto = require('crypto');
const stream = require('./stream');
const mux = require('./mux');
const mp4 = require('./mp4');
const validAddress = require('./address');
let current;

function withAddress(handler) {
  return message => {
    if (!validAddress(message.payload.host)) {
      return message.respond({returnValue:false,errorCode:1,errorText:'Invalid DVR address.'});
    }
    return handler(message);
  };
}

const checkRecorder = require('./reachability');
service.register('reachability', withAddress(message => {
  checkRecorder(message.payload.host, reachable => message.respond({returnValue:true,reachable}));
}));

service.register('watch', withAddress(message => {
  const {host, user, password, channel, recording} = message.payload;
  const stamp = /^\d{8}T\d{6}Z$/;
  if (recording && (!stamp.test(recording.start) || !stamp.test(recording.end) || recording.start >= recording.end)) {
    return message.respond({returnValue:false, errorText:'Invalid playback time.', errorCode:1});
  }
  if (!/^[^"\r\n]{1,64}$/.test(user) || !password || !/^(?:0|[1-9]\d?)$/.test(channel) || (recording && channel === '0')) {
    return message.respond({returnValue:false, errorText:'Check the login and camera number.', errorCode:1});
  }
  if (current) current.stop();
  const prefix = '/' + crypto.randomBytes(18).toString('hex') + '/';
  const segments = [];
  let ended = false;
  let output;
  const annexB = channel === '0' && message.payload.format === 'annexb';
  const direct = annexB || message.payload.format === 'mp4';
  const path = prefix + (annexB ? 'grid.bin' : 'video.mp4');
  let sequence = 0, socket, ready = false, stopped = false;
  const server = http.createServer((request, response) => {
    response.setHeader('Cache-Control','no-store');
    response.setHeader('Access-Control-Allow-Origin','*');
    if (direct) {
      if (output || request.url !== path) return response.writeHead(404).end();
      output = response;
      response.writeHead(200, {'Content-Type':annexB ? 'application/octet-stream' : 'video/mp4', 'Connection':'close'});
      response.flushHeaders();
      function write(data) {
        clearTimeout(timeout);
        if (!response.write(data)) {
          socket.pause();
          response.once('drain', () => socket.resume());
        }
      }
      // Preserve RTSP access unit boundaries across arbitrary fetch chunks.
      function writeAccessUnit(data, stamp, key, codec) {
        const header = Buffer.alloc(9);
        header.writeUInt32BE(data.length,0);
        header.writeUInt32BE(stamp,4);
        // Flags shared with player/mosaic.js: bit 0 = keyframe, bit 1 = HEVC.
        header[8] = (key ? 1 : 0) | (codec === 'HEVC' ? 2 : 0);
        write(Buffer.concat([header,data]));
      }
      const frame = annexB ? writeAccessUnit : mp4(write);
      socket = stream(host, user,password,channel,frame,fail,recording);
      response.on('close',stop);
      socket.on('close', () => {
        if (stopped) return;
        if (!recording) return fail('Camera disconnected.');
        frame.finish();
        response.end();
      });
      return;
    }
    if (request.url === prefix + 'live.m3u8') {
      response.setHeader('Content-Type','application/vnd.apple.mpegurl');
      const target = Math.max(1, ...segments.map(item => Math.round(item.seconds)));
      const lines = ['#EXTM3U','#EXT-X-VERSION:3','#EXT-X-TARGETDURATION:' + target,
        '#EXT-X-MEDIA-SEQUENCE:' + segments[0].id];
      for (const item of segments) lines.push('#EXTINF:' + item.seconds.toFixed(3) + ',', item.id + '.ts');
      if (ended) lines.push('#EXT-X-ENDLIST');
      return response.end(lines.join('\n') + '\n');
    }
    const item = segments.find(part => request.url === prefix + part.id + '.ts');
    if (!item) {
      response.writeHead(404);
      return response.end();
    }
    response.setHeader('Content-Type','video/mp2t');
    response.setHeader('Content-Length', item.data.length);
    response.end(item.data);
  });
  function stop() {
    if (stopped) return;
    stopped = true;
    if (socket) socket.destroy();
    if (output && !output.writableEnded) output.destroy();
    server.close();
    clearTimeout(timeout);
    current = null;
  }
  function fail(reason) {
    if (stopped) return;
    stop();
    message.respond({returnValue:false, errorCode:2, errorText:reason});
  }
  const timeout = setTimeout(() => fail('Camera took too long to start.'), channel === '0' ? 8000 : 25000);
  current = {stop, token:message.uniqueToken};
  server.on('error', () => fail('TV video service could not start.'));
  server.listen(0, '127.0.0.1', () => {
    if (stopped) return;
    if (direct) {
      const url = 'http://127.0.0.1:' + server.address().port + path;
      message.respond({returnValue:true, subscribed:true, url});
      return;
    }
    const frame = mux((data, seconds) => {
      segments.push({id:sequence++, data, seconds});
      if (segments.length > 10) segments.shift();
      if (!ready && (ended || segments.length >= 4)) {
        ready = true;
        clearTimeout(timeout);
        const url = 'http://127.0.0.1:' + server.address().port + prefix + 'live.m3u8';
        message.respond({returnValue:true, subscribed:true, url});
      }
    }, Boolean(recording));
    socket = stream(host, user, password, channel, frame, fail, recording);
    socket.on('close', () => {
      if (stopped) return;
      if (!recording) return fail('Camera disconnected.');
      ended = true;
      frame.finish();
      if (!ready) fail('No video at this time.');
    });
  });
}), message => {
  if (current && current.token === message.uniqueToken) current.stop();
});

const previews = require('./previews');
service.register('grid', withAddress(message => {
  const {host, user, password, channels} = message.payload;
  if (!/^[^"\r\n]{1,64}$/.test(user) || !password || !Array.isArray(channels) ||
      !channels.length || channels.length > 4 || channels.some(c => !/^[1-9]\d?$/.test(c))) {
    return message.respond({returnValue:false, errorCode:1, errorText:'Check the camera list.'});
  }
  if (current) current.stop();
  const prefix = '/' + crypto.randomBytes(18).toString('hex') + '/';
  const picture = previews(host, user, password, message.payload.quality === 'HD');
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Allow-Origin', '*');
    const channel = channels.find(c => req.url === prefix + c);
    if (!channel) return res.writeHead(404).end();
    try {
      const result = await picture(channel);
      if (result.status === 401) return res.writeHead(401).end();
      if (result.status !== 200 || result.data[0] !== 255 || result.data[1] !== 216) {
        return res.writeHead(502).end();
      }
      res.writeHead(200, {'Content-Type':'image/jpeg', 'Content-Length':result.data.length});
      res.end(result.data);
    } catch (error) {
      res.writeHead(503).end();
    }
  });
  function stop() {
    picture.close();
    server.close();
    current = null;
  }
  current = {stop, token:message.uniqueToken};
  server.on('error', () => {
    if (!current || current.stop !== stop) return;
    stop();
    message.respond({returnValue:false, errorCode:2, errorText:'Unable to start camera previews.'});
  });
  server.listen(0, '127.0.0.1', () => {
    const url = 'http://127.0.0.1:' + server.address().port + prefix;
    message.respond({returnValue:true, subscribed:true, url});
  });
}), message => {
  if (current && current.token === message.uniqueToken) current.stop();
});

service.register('recordings', withAddress(async message => {
  const {host, user, password, channel, day} = message.payload;
  try {
    const ranges = await previews.search(host, user, password, channel, day);
    message.respond({returnValue:true, ranges});
  } catch (error) {
    message.respond({returnValue:false, errorCode:3, errorText:'Cannot read recordings. Check the DVR connection and playback permission.'});
  }
}));

let alarmQuery;
service.register('events', withAddress(async message => {
  const {host, user,password,day,channel} = message.payload;
  const token = message.uniqueToken;
  alarmQuery = token;
  const cancelled = () => alarmQuery !== token;
  try {
    const entries = await previews.events(host, user,password,day,cancelled);
    if (!cancelled()) {
      const events = entries.filter(entry => entry.channel === channel);
      message.respond({returnValue:true,events});
    }
  } catch (error) {
    if (!cancelled()) message.respond({returnValue:false,errorCode:4,errorText:'Alarm history unavailable.'});
  }
}), message => {
  if (alarmQuery === message.uniqueToken) alarmQuery = null;
});
