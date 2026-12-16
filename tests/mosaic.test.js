'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const {EventEmitter} = require('node:events');

test('RTSP puts SPS before PPS even if the DVR sends PPS first', () => {
  const socket = Object.assign(new EventEmitter(), {write(){}, setTimeout(){}});
  const context = {module:{},Buffer,clearInterval,require:name =>
    name === 'net' ? {connect:()=>socket} : require(name)};
  vm.runInNewContext(readFileSync(require.resolve('../tvservice/stream'),'utf8'),context);
  let frame;
  context.module.exports('192.0.2.1','user','pass','0',data=>{frame=data},assert.fail);
  socket.emit('connect');
  const sdp = 'm=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\na=control:track1\r\n';
  socket.emit('data',Buffer.from('RTSP/1.0 200 OK\r\nContent-Length: '+sdp.length+'\r\n\r\n'+sdp));
  for (const nal of [0x68,0x67,0x65]) {
    const packet = Buffer.alloc(17);
    packet[0] = 36;
    packet.writeUInt16BE(13,2);
    packet[4] = 128;
    packet[5] = nal === 0x65 ? 224 : 96;
    packet[16] = nal;
    socket.emit('data',packet);
  }
  assert.equal(frame.toString('hex'),'000000016700000001680000000165');
});

function packet(stamp,flags=0) {
  const data = Buffer.from(flags & 1 ? '00000001676400160000000165' : '0000000141','hex');
  const header = Buffer.alloc(9);
  header.writeUInt32BE(data.length);
  header.writeUInt32BE(stamp,4);
  header[8] = flags;
  return Buffer.concat([header,data]);
}

// Exercise the real reader with split headers and coalesced access units.
async function run(packets, queues=[], times=[]) {
  const data = Buffer.concat(packets);
  const parts = [data.subarray(0,4),data.subarray(4)];
  const chunks = [], actions = [];
  let pending;
  class VideoDecoder {
    configure(config) { actions.push(config.codec); }
    decode(chunk) {
      chunks.push(chunk);
      this.decodeQueueSize = queues.shift() || 0;
    }
    close() { actions.push('close'); }
  }
  const context = {
    performance:{now:()=>times.shift() || 0},login:{},video:{},el:()=>({getContext:()=>({})}),AbortController,
    setTimeout(){},clearTimeout(){},VideoDecoder,EncodedVideoChunk:class {
      constructor(init) { Object.assign(this,init); }
    },
    connect(method,params,callback) { pending = callback('local'); },
    fetch:async()=>({ok:true,body:{getReader:()=>({
      read:async()=>({done:!parts.length,value:parts.shift()})
    })}}),
    stop(){ context.releaseMedia(); },
    startVideo(params){ actions.push('video '+params.channel); },
    releaseMedia:null
  };
  context.window = context;
  vm.runInNewContext(readFileSync(require.resolve('../player/mosaic'),'utf8'),context);
  context.startMosaic(()=>actions.push('fallback'));
  await pending;
  return {chunks,actions};
}

test('RTP wrap, repeated stamps, backwards jumps and large gaps stay monotonic',async()=>{
  const {chunks}=await run([packet(0xffffffff-4499,1),packet(0),packet(0),packet(1e6),packet(2)]);
  assert.deepEqual(chunks.map(x=>x.timestamp),[0,50000,133333,216667,300000]);
});

test('overload discards dependent frames until a new keyframe',async()=>{
  const {chunks,actions}=await run([packet(0,1),packet(7500),packet(15000),packet(22500,1),packet(30000)],[12]);
  assert.deepEqual(chunks.map(x=>x.timestamp),[0,250000,333333]);
  assert.deepEqual(actions,['avc1.640016','close','avc1.640016','fallback']);
});

test('HEVC selects the existing video path before JPEG fallback',async()=>{
  const {chunks,actions}=await run([packet(0,3)]);
  assert.equal(chunks.length,0);
  assert.deepEqual(actions,['video 0']);
});

test('short bursts drain without resetting, sustained pressure restarts at a key',async()=>{
  const packets = [packet(0,1),packet(7500),packet(15000),packet(22500),packet(30000),packet(37500,1)];
  const burst = await run(packets,[4,5,0],[0,5]);
  assert.equal(burst.chunks.length,6);
  assert.ok(!burst.actions.includes('close'));
  const busy = await run(packets,[4,5,6],[0,100,260]);
  assert.deepEqual(busy.chunks.map(x=>x.timestamp),[0,83333,166667,416667]);
  assert.ok(busy.actions.includes('close'));
});
