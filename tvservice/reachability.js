'use strict';
const net = require('net');

// A 401 challenge also proves the recorder answered. Never send credentials.
module.exports = function checkRecorder(host, report) {
  const socket = net.connect(554,host);
  let finished = false, line = '';
  function finish(reachable) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    socket.destroy();
    report(reachable);
  }
  const timer = setTimeout(() => finish(false),3500);
  socket.on('error',()=>finish(false));
  socket.on('close',()=>finish(false));
  socket.on('connect',()=>socket.write('OPTIONS rtsp://' + host + ':554/Streaming/ RTSP/1.0\r\nCSeq: 1\r\n\r\n'));
  socket.on('data',chunk=>{
    line += chunk.toString('ascii',0,128);
    if (line.includes('\n') || line.length >= 128) finish(/^RTSP\/1\.0 [1-5]\d\d\b/.test(line));
  });
};
