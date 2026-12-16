'use strict';
const hevc = 'video/mp4; codecs="hvc1.1.6.L120.B0"';
let releaseMedia = () => {};

function startVideo(params, onFail) {
  const supported = window.MediaSource && MediaSource.isTypeSupported(hevc) && window.ReadableStream;
  if (!supported) return playHls(params, onFail);
  const id = generation;
  const source = new MediaSource();
  const objectUrl = URL.createObjectURL(source);
  const controller = new AbortController();
  let finished = false;
  let watchdog;
  let started = false;
  let recovering = false;
  function rebuffer() {
    if (!started || finished || recovering || source.readyState !== 'open') return;
    if (video.buffered.length && video.buffered.end(video.buffered.length - 1) - video.currentTime > 0.5) return;
    recovering = true;
    video.pause();
    el('status').textContent = 'Buffering…';
    monitor();
  }
  function fallback(event) {
    if (id !== generation || finished) return;
    if (event) event.stopImmediatePropagation();
    const resume = params.recording ? position() : null;
    stop();
    if (params.recording) {
      playStart = resume;
      params.recording.start = stamp(resume);
      state = 'loading';
    }
    if (params.channel !== '0') el('status').textContent = 'Buffering video…';
    playHls(params, onFail);
  }
  function monitor() {
    clearTimeout(watchdog);
    watchdog = setTimeout(fallback, params.channel === '0' ? 6000 : 10000);
  }
  releaseMedia = () => {
    finished = true;
    clearTimeout(watchdog);
    controller.abort();
    video.removeEventListener('error',fallback,true);
    video.removeEventListener('waiting',rebuffer);
    video.removeEventListener('timeupdate',monitor);
    URL.revokeObjectURL(objectUrl);
    releaseMedia = () => {};
  };
  video.addEventListener('error',fallback,true);
  video.addEventListener('waiting',rebuffer);
  video.addEventListener('timeupdate',monitor);
  monitor();
  source.addEventListener('sourceopen', () => {
    if (finished) return;
    connect('watch',{...params,format:'mp4'},async url => {
      try {
        const buffer = source.addSourceBuffer(hevc);
        buffer.addEventListener('error',fallback);
        const response = await fetch(url,{signal:controller.signal});
        if (!response.ok) return fallback();
        const reader = response.body.getReader();

        function update(operation) {
          return new Promise((resolve,reject) => {
            buffer.addEventListener('updateend',resolve,{once:true});
            try { operation(); } catch (error) { reject(error); }
          });
        }
        while (!finished) {
          const {value,done} = await reader.read();
          if (finished) return;
          if (done) {
            if (!params.recording || !buffer.buffered.length) return fallback();
            source.endOfStream();
            clearTimeout(watchdog);
            video.removeEventListener('timeupdate',monitor);
            if (!started || recovering) video.play().catch(() => fallback());
            return;
          }
          await update(() => buffer.appendBuffer(value));
          if (finished || !buffer.buffered.length) continue;
          const ahead = buffer.buffered.end(buffer.buffered.length - 1) - video.currentTime;
          if ((!started && ahead >= 1.55) || (recovering && ahead >= 2.8)) {
            recovering = false;
            started = true;
            remember();
            video.play().catch(() => fallback());
          }
          // Keep memory bounded while leaving room for decoder references.
          if (video.currentTime - buffer.buffered.start(0) > 35) {
            await update(() => buffer.remove(0,video.currentTime - 15));
          }
        }
      } catch (error) {
        if (!finished) fallback();
      }
    },fallback);
  },{once:true});
  video.autoplay = false;
  video.src = objectUrl;
}

function playHls(params, onFail) {
  let onVideoError;
  if (onFail) {
    const id = generation;
    onVideoError = () => {
      if (generation !== id) return;
      onFail();
    };
    video.addEventListener('error', onVideoError, {once: true});
    releaseMedia = () => {
      video.removeEventListener('error', onVideoError);
      releaseMedia = () => {};
    };
  }
  connect('watch', params, (url, id) => {
    remember();
    video.src = url;
    video.play().catch(() => {
      if (generation !== id) return;
      if (onFail) return onFail();
      if (params.recording) playbackError();
      else el('status').textContent = 'Playback interrupted · OK for all cameras';
    });
  }, onFail);
}
