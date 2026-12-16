'use strict';

// The native HLS video plane can pillarbox 704x576 even with object-fit:fill.
// Draw each complete Zero-Channel frame into the exact grid rectangle.
function startMosaic(fallback) {
  if (login.original) return playHls({channel:'0'},fallback);
  if (!window.VideoDecoder || !window.EncodedVideoChunk) return playHls({channel:'0'},fallback);
  const canvas = el('mosaic');
  const context = canvas.getContext('2d',{alpha:false});
  if (!context) return fallback();
  const controller = new AbortController();
  let decoder, timer, previous, elapsed = 0, closed = false;
  let busySince;
  function fail() {
    if (!closed) fallback();
  }
  function monitor() {
    clearTimeout(timer);
    timer = setTimeout(fail,6000);
  }
  releaseMedia = () => {
    closed = true;
    clearTimeout(timer);
    controller.abort();
    if (decoder && decoder.state !== 'closed') decoder.close();
    canvas.hidden = true;
    video.hidden = false;
    releaseMedia = () => {};
  };
  function output(frame) {
    try {
      if (closed) return;
      if (canvas.hidden) {
        canvas.width = frame.displayWidth;
        canvas.height = frame.displayHeight;
        video.hidden = true;
        canvas.hidden = false;
        el('status').textContent = '';
        remember();
      }
      context.drawImage(frame,0,0,canvas.width,canvas.height);
      monitor();
    } catch (error) {
      fail();
    } finally {
      frame.close();
    }
  }
  function decode(data,stamp,key) {
    // Delta frames can depend on every frame since the last keyframe.
    // Discard the whole backlog and start a fresh decoder at the next key.
    // A single fetch can deliver several frames in the same JS turn.
    // Give short bursts time to drain, with a hard cap of one second at 12 fps.
    const queued = decoder ? decoder.decodeQueueSize : 0;
    if (queued <= 3) {
      busySince = undefined;
    } else {
      const now = performance.now();
      if (busySince === undefined) busySince = now;
      if (queued >= 12 || now - busySince >= 250) {
        decoder.close();
        decoder = null;
        busySince = undefined;
      }
    }
    if (!decoder) {
      if (!key) return;
      // stream.js orders the parameter sets. Ignore incomplete keyframes
      // until a complete SPS arrives or the startup timer expires.
      if (data.length < 8 || (data[4] & 31) !== 7) return;
      const profile = Array.from(data.subarray(5,8),b=>b.toString(16).padStart(2,'0')).join('');
      decoder = new VideoDecoder({output,error:fail});
      decoder.configure({codec:'avc1.' + profile,optimizeForLatency:true});
    }
    if (previous !== undefined) {
      // Signed subtraction handles the 32-bit RTP clock wrapping at 90 kHz.
      const delta = (stamp - previous) | 0;
      elapsed += delta > 0 && delta < 90000 ? delta : 7500;
    }
    previous = stamp;
    decoder.decode(new EncodedVideoChunk({data,type:key?'key':'delta',timestamp:Math.round(elapsed*100/9)}));
  }
  monitor();
  connect('watch',{channel:'0',format:'annexb'},async url => {
    try {
      const response = await fetch(url,{signal:controller.signal});
      if (!response.ok) return fail();
      const reader = response.body.getReader();
      let pending = new Uint8Array(0);
      while (!closed) {
        const {value,done} = await reader.read();
        if (closed || done) return fail();
        const bytes = new Uint8Array(pending.length + value.length);
        bytes.set(pending);
        bytes.set(value,pending.length);
        let pos = 0;
        const view = new DataView(bytes.buffer);
        while (bytes.length - pos >= 9) {
          const length = view.getUint32(pos);
          if (!length || length > 4000000) return fail();
          if (bytes.length - pos < 9 + length) break;
          const flags = bytes[pos+8];
          if (flags & 2) {
            // HEVC uses the existing MP4/HLS player, then JPEG if both fail.
            stop();
            return startVideo({channel:'0'},fallback);
          }
          decode(bytes.subarray(pos+9,pos+9+length),view.getUint32(pos+4),flags & 1);
          pos += length + 9;
        }
        pending = bytes.subarray(pos);
      }
    } catch (error) {
      fail();
    }
  },fail);
}
