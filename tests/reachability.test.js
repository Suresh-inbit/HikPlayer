'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const vm = require('node:vm');
const fs = require('node:fs');
function sample() {
  const socket = new EventEmitter();
  const calls = [];
  let timeout;
  socket.destroy = () => socket.emit('close');
  socket.write = data => assert.match(data,/^OPTIONS rtsp:\/\/10\.0\.0\.8:554\/Streaming\/ RTSP\/1.0\r\nCSeq: 1\r\n\r\n$/);
  const ctx = {module:{},require:()=>({connect:()=>socket}),setTimeout(fn){timeout=fn;},clearTimeout(){}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../tvservice/reachability'),'utf8'),ctx);
  ctx.module.exports('10.0.0.8',ok=>calls.push(ok));
  socket.emit('connect');
  return {socket,calls,timeout};
}
test('fragmented authentication challenge confirms RTSP without credentials',()=>{
  const {socket,calls,timeout}=sample();
  socket.emit('data',Buffer.from('RTSP/'));
  socket.emit('data',Buffer.from('1.0 401 Unauthorized\r\n'));
  timeout();
  assert.deepEqual(calls,[true]);
});
test('timeouts, wrong services and connection errors each report once',()=>{
  for (const fault of ['timeout','data','error']) {
    const {socket,calls,timeout}=sample();
    if (fault==='timeout') timeout();
    else socket.emit(fault,Buffer.from('HTTP/1.1 200 OK\r\n'));
    socket.emit('close');
    assert.deepEqual(calls,[false]);
  }
});
