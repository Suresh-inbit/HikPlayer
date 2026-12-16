'use strict';

// ISO BMFF boxes for a single HEVC track. RTP and the MP4 track both use 90 kHz.
const zeros = n => Buffer.alloc(n);
function u32(...values) {
  const bytes = zeros(values.length * 4);
  values.forEach((value, i) => bytes.writeUInt32BE(value >>> 0, i * 4));
  return bytes;
}
function u16(value) {
  const bytes = zeros(2);
  bytes.writeUInt16BE(value);
  return bytes;
}
function box(type, ...parts) {
  const payload = Buffer.concat(parts);
  return Buffer.concat([u32(payload.length + 8), Buffer.from(type), payload]);
}
const matrix = u32(65536,0,0,0,65536,0,0,0,0x40000000);

function parseSps(sps) {
  const bytes = [];
  for (let i = 2; i < sps.length; i++) {
    if (sps[i] === 3 && sps[i-1] === 0 && sps[i-2] === 0) continue;
    bytes.push(sps[i]);
  }
  const layers = (bytes[0] >> 1) & 7;
  let bit = 104;
  function read(count) {
    if (bit + count > bytes.length * 8) throw Error('Incomplete SPS');
    let n = 0;
    while (count--) {
      n = n * 2 + ((bytes[bit >> 3] >> (7 - bit % 8)) & 1);
      bit++;
    }
    return n;
  }
  function expGolomb() {
    let count = 0;
    while (!read(1)) if (++count > 24) throw Error('Invalid SPS');
    return 2 ** count - 1 + read(count);
  }
  if (layers) {
    const flags = Array.from({length:layers}, () => read(2));
    bit += (8 - layers) * 2;
    for (const flag of flags) bit += (flag & 2 ? 88 : 0) + (flag & 1 ? 8 : 0);
  }
  expGolomb();
  const chroma = expGolomb();
  if (chroma === 3) read(1);
  let width = expGolomb(), height = expGolomb();
  if (read(1)) {
    width -= (expGolomb() + expGolomb()) * (chroma === 1 || chroma === 2 ? 2 : 1);
    height -= (expGolomb() + expGolomb()) * (chroma === 1 ? 2 : 1);
  }
  const lumaDepth = expGolomb(), chromaDepth = expGolomb();
  const config = Buffer.from([1, ...bytes.slice(1,13), 252,0,252,252 | chroma,
    248 | lumaDepth,248 | chromaDepth,0,0,((layers+1)<<3) | ((bytes[0]&1)<<2) | 3,3]);
  return {width,height,config};
}
function init(units) {
  const {width,height,config} = parseSps(units.get(33));
  const arrays = [32,33,34].map(type => {
    const nal = units.get(type);
    return Buffer.concat([Buffer.from([128 | type,0,1]),u16(nal.length),nal]);
  });
  const entry = box('hvc1',zeros(6),u16(1),zeros(16),u16(width),u16(height),
    u32(0x480000,0x480000,0),u16(1),zeros(32),u16(24),u16(65535),box('hvcC',config,...arrays));
  const stbl = box('stbl',box('stsd',u32(0,1),entry),box('stts',u32(0,0)),
    box('stsc',u32(0,0)),box('stsz',u32(0,0,0)),box('stco',u32(0,0)));
  const minf = box('minf',box('vmhd',u32(1,0,0)),
    box('dinf',box('dref',u32(0,1),box('url ',u32(1)))),stbl);
  const mdia = box('mdia',box('mdhd',u32(0,0,0,90000,0,0x55c40000)),
    box('hdlr',u32(0,0),Buffer.from('vide'),zeros(13)),minf);
  const tkhd = box('tkhd',u32(7,0,0,1,0,0),zeros(16),matrix,u32(width<<16,height<<16));
  const mvhd = box('mvhd',u32(0,0,0,90000,0,65536),u16(256),zeros(10),matrix,zeros(24),u32(2));
  return Buffer.concat([box('ftyp',Buffer.from('iso6'),u32(1),Buffer.from('iso6mp41hvc1')),
    box('moov',mvhd,box('trak',tkhd,mdia),box('mvex',box('trex',u32(0,1,1,0,0,0))))]);
}
function fragment(sequence, time, samples) {
  const entries = samples.map(s => u32(s.duration,s.data.length,s.key ? 0x02000000 : 0x01010000));
  const trun = box('trun',u32(0x701,samples.length,0),...entries);
  const moof = box('moof',box('mfhd',u32(0,sequence)),box('traf',box('tfhd',u32(0x20000,1)),
    box('tfdt',u32(0x1000000,Math.floor(time / 4294967296),time)),trun));
  moof.writeUInt32BE(moof.length + 8, moof.length - trun.length + 16);
  return Buffer.concat([moof,box('mdat',...samples.map(s => s.data))]);
}
module.exports = function mp4(emit) {
  const params = new Map();
  let sequence = 1, time = 0, duration = 0, previous, samples = [], started = false;
  function flush() {
    if (!samples.length) return;
    emit(fragment(sequence++,time,samples));
    time += duration;
    samples = [];
    duration = 0;
  }
  function append(ticks) {
    previous.duration = ticks;
    samples.push(previous);
    duration += ticks;
    if (duration >= 18000) flush();
  }
  function frame(data, timestamp, key, codec, units) {
    if (codec !== 'HEVC') throw Error('Use HLS for this codec');
    if (!started && !key) return;
    const parts = [];
    let hasVideo = false;
    for (const unit of units) {
      const type = (unit[0] >> 1) & 63;
      if ([32,33,34].includes(type)) params.set(type,unit);
      else {
        if (type <= 31) hasVideo = true;
        parts.push(u32(unit.length),unit);
      }
    }
    if (!hasVideo) return;
    if (!started) {
      emit(init(params));
      started = true;
    }
    if (previous) {
      const delta = (timestamp - previous.timestamp) | 0;
      if (delta <= 0 || delta > 90000) throw Error('Unsupported frame timing');
      append(delta);
    }
    previous = {data:Buffer.concat(parts),timestamp,key};
  }
  frame.finish = () => {
    if (previous) append(3600);
    flush();
  };
  return frame;
};
