'use strict';
const dayLength = 86400;
const pad = value => String(value).padStart(2, '0');
let day, offset, ranges = [], playStart, playEnd, pausedAt;
function dateKey(date) {
  return [date.getFullYear(), pad(date.getMonth()+1), pad(date.getDate())].join('-');
}
function moveDay(key, delta) {
  const date = new Date(key + 'T12:00:00');
  date.setDate(date.getDate() + delta);
  return dateKey(date);
}
function timeLabel(seconds, exact = false) {
  const hour = Math.floor(seconds / 3600);
  const minutes = pad(Math.floor(seconds / 60) % 60);
  const suffix = exact ? ':' + pad(Math.floor(seconds) % 60) : '';
  return (hour % 12 || 12) + ':' + minutes + suffix + (hour >= 12 ? ' PM' : ' AM');
}
function stamp(seconds) {
  return new Date(Date.parse(day + 'T00:00:00Z') + seconds * 1000)
    .toISOString().replace(/[-:]/g,'').slice(0,15) + 'Z';
}
function recent() {
  const now = new Date(Date.now() - 600000);
  day = dateKey(now);
  offset = now.getHours() * 3600 + now.getMinutes() * 60;
}
function available() {
  return ranges.find(([from, to]) => offset >= from && offset < to);
}
let state = 'idle';
let adjusting = false;
function renderTime() {
  const label = timeLabel(offset,true);
  const percent = offset / dayLength * 100;
  el('chosen').textContent = 'Selected · ' + label;
  el('cursor').style.left = percent + '%';
  el('bubble').textContent = label;
  el('bubble').style.left = Math.max(5, Math.min(95, percent)) + '%';
  el('timeline').classList.toggle('adjusting',adjusting);
  el('timeline').setAttribute('aria-valuenow',offset);
  el('timeline').setAttribute('aria-valuetext',label);
  if (ranges.length) el('archiveNote').textContent = available() ? '' : 'No recording here · Choose a green section';
}
function changeTime(value, step = 60) {
  if (alarms.length) showEventCount();
  adjusting = true;
  offset = Math.max(0,Math.min(dayLength - 1, Math.floor(value / step) * step));
  renderTime();
  displayPosition();
}
function loadDay() {
  clearEvents();
  stop();
  const id = generation;
  state = 'idle';
  adjusting = false;
  ranges = [];
  el('position').textContent = '';
  el('paused').hidden = true;
  el('pause').textContent = 'Play';
  el('playingCamera').textContent = cameraName(login.channels[selected]);
  const today = dateKey(new Date());
  el('today').setAttribute('aria-pressed', day === today);
  el('yesterday').setAttribute('aria-pressed', day === moveDay(today,-1));
  el('dateLabel').textContent = new Date(day + 'T12:00:00').toLocaleDateString('en-GB',
    {weekday:'short', day:'numeric', month:'short', year:'numeric'});
  el('timeline').innerHTML = '<div id="playingMarker" hidden></div><div id="cursor"></div><span id="bubble"></span>';
  el('archiveNote').textContent = 'Finding recordings…';
  el('status').textContent = 'Finding recordings…';
  renderTime();
  request = webOS.service.request(service, {
    method:'recordings',
    parameters:{host:login.host,user:login.user,password:login.password,channel:login.channels[selected],day},
    onSuccess(result) {
      if (generation !== id) return;
      ranges = result.ranges;
      for (const [from,to] of ranges) {
        const block = document.createElement('i');
        block.style.left = from / dayLength * 100 + '%';
        block.style.width = (to - from) / dayLength * 100 + '%';
        el('timeline').insertBefore(block,el('cursor'));
      }
      if (!ranges.length) {
        el('archiveNote').textContent = 'Choose another camera or date.';
        el('eventInfo').textContent = '';
        el('status').textContent = 'No recordings on this date';
        return;
      }
      if (!available()) {
        const next = ranges.find(([from]) => from > offset);
        const last = ranges[ranges.length - 1];
        offset = next ? next[0] : Math.max(last[0],last[1] - 600);
      }
      replay(offset);
      loadEvents();
    },
    onFailure() {
      if (generation !== id) return;
      el('eventInfo').textContent = '';
      el('status').textContent = 'Unable to load recordings';
      el('archiveNote').textContent = 'Select the camera to retry.';
    }
  });
}
function openArchive(reset) {
  show('archive');
  if (reset || !day) recent();
  const cameras = el('cameraList');
  cameras.textContent = '';
  login.channels.forEach((channel,index) => {
    const button = document.createElement('button');
    button.textContent = channel + ' · ' + cameraName(channel);
    button.setAttribute('aria-pressed', selected === index);
    button.onclick = () => {
      selected = index;
      for (const item of cameras.children) item.setAttribute('aria-pressed',item === button);
      loadDay();
    };
    cameras.appendChild(button);
  });
  el('pause').focus();
  loadDay();
}
el('recordings').onclick = () => openArchive(true);
el('toLive').onclick = grid;
el('today').onclick = () => { day = dateKey(new Date()); loadDay(); };
el('yesterday').onclick = () => { day = moveDay(dateKey(new Date()),-1); loadDay(); };
el('earlier').onclick = () => { day = moveDay(day,-1); loadDay(); };
el('later').onclick = () => {
  if (day < dateKey(new Date())) { day = moveDay(day,1); loadDay(); }
};
el('recent').onclick = () => { recent(); loadDay(); };
for (const button of document.querySelectorAll('[data-offset]')) {
  button.onclick = () => jump(Number(button.dataset.offset));
}
el('timeline').onclick = event => {
  const rect = el('timeline').getBoundingClientRect();
  // Ignore keyboard-generated clicks without pointer coordinates.
  if (!rect.width || event.clientX < rect.left || event.clientX > rect.right) return;
  el('timeline').focus();
  changeTime((event.clientX - rect.left) / rect.width * dayLength, 1);
  if (available()) replay(offset);
};
function position() {
  return pausedAt ?? Math.min(playEnd - 1, playStart + Math.floor(video.currentTime || 0));
}
function savePosition() {
  if (state !== 'idle' && !adjusting) offset = position();
}
function displayPosition() {
  if (state === 'idle') return;
  const now = position();
  el('paused').hidden = state !== 'paused';
  const status = state === 'paused' ? 'PAUSED' : state === 'loading' ? 'Opening' : 'Playing';
  el('position').textContent = status + ' · ' + timeLabel(now,true);
  el('playingMarker').hidden = !adjusting;
  el('playingMarker').style.left = now / dayLength * 100 + '%';
  if (!adjusting && offset !== now) {
    offset = now;
    renderTime();
  }
}
function playbackError() {
  state = 'idle';
  el('position').textContent = '';
  el('paused').hidden = true;
  el('pause').textContent = 'Retry';
  el('status').textContent = 'Recording unavailable · Choose another time or retry';
}
function replay(seconds, eventItem = null) {
  const range = ranges.find(([from,to]) => seconds >= from && seconds < to);
  if (!range) return;
  stop();
  state = 'loading';
  adjusting = false;
  activeEvent = eventItem;
  if (eventItem) showEvent(eventItem);
  else if (alarms.length) showEventCount();
  offset = playStart = seconds;
  playEnd = range[1];
  pausedAt = null;
  el('pause').textContent = 'Loading…';
  el('status').textContent = 'Opening recording · ' + timeLabel(seconds,true);
  renderTime();
  displayPosition();
  const recording = {start:stamp(seconds),end:stamp(playEnd)};
  startVideo({channel:login.channels[selected],recording});
}
// Jump relative to playback, independently of an unconfirmed timeline cursor.
function jump(delta) {
  if (!ranges.length) return;
  const now = state === 'idle' ? offset : position();
  const target = now + delta;
  // Across a gap, prefer the next playable second in the requested direction.
  const range = delta > 0
    ? ranges.find(([,end]) => end > target) || ranges[ranges.length - 1]
    : ranges.slice().reverse().find(([start]) => start <= target) || ranges[0];
  const seconds = Math.max(range[0], Math.min(range[1] - 1, target));
  if (seconds !== now || state === 'idle') replay(seconds);
}
function skip(delta) {
  if (state === 'idle') return;
  const range = ranges.find(([from,to]) => playStart >= from && playStart < to);
  replay(Math.max(range[0], Math.min(playEnd - 1,position() + delta)));
}
el('rewind').onclick = () => skip(-30);
el('forward').onclick = () => skip(30);
el('pause').onclick = () => {
  if (state === 'idle') return replay(offset);
  if (state === 'paused') return replay(pausedAt);
  if (state !== 'playing') return;
  pausedAt = position();
  state = 'paused';
  video.pause();
  releaseMedia();
  if (request) request.cancel();
  request = null;
  generation++;
  el('pause').textContent = '▶ Resume';
  displayPosition();
};
video.addEventListener('timeupdate', () => {
  if (mode === 'archive' && state === 'playing') displayPosition();
});
video.addEventListener('playing', () => {
  if (mode !== 'archive') return;
  state = 'playing';
  el('pause').textContent = 'Ⅱ Pause';
  displayPosition();
});
video.addEventListener('ended', () => {
  if (mode !== 'archive') return;
  state = 'idle';
  el('position').textContent = '';
  el('paused').hidden = true;
  el('status').textContent = 'End of recording';
  el('pause').textContent = 'Play';
});
video.addEventListener('error', () => {
  if (mode === 'archive' && state !== 'paused' && video.hasAttribute('src')) playbackError();
});
function archiveKey(event) {
  const key = event.keyCode;
  if (key === 461 || key === 27) {
    event.preventDefault();
    grid();
    return;
  }
  if ([19,415,412,417].includes(key)) {
    event.preventDefault();
    if (event.repeat) return;
    if (key === 412 || key === 417) skip(key === 412 ? -30 : 30);
    else if ((key === 19 && state === 'playing') || (key === 415 && state === 'paused')) el('pause').click();
    return;
  }
  const active = document.activeElement;
  if (active === el('timeline') && [13,37,39].includes(key)) {
    event.preventDefault();
    if (key === 13) {
      if (!available()) return;
      if (state === 'idle' || (adjusting && offset !== position())) replay(offset);
      el('pause').focus();
    } else changeTime(offset + (key === 37 ? -1 : 1) * (event.repeat ? 900 : 60));
    return;
  }
  if (![37,38,39,40].includes(key)) return;
  event.preventDefault();
  const buttons = [...el('archive').querySelectorAll('button:not(:disabled), #timeline')];
  if (!buttons.includes(active)) return el('pause').focus();
  const pos = active.getBoundingClientRect();
  const center = pos.left + pos.width / 2;
  const candidates = buttons.filter(button => {
    const rect = button.getBoundingClientRect();
    if (key === 38) return rect.bottom < pos.top;
    if (key === 40) return rect.top > pos.bottom;
    return Math.abs(rect.top - pos.top) < 5 && (key === 37 ? rect.left < pos.left : rect.left > pos.left);
  });
  function distance(button) {
    const rect = button.getBoundingClientRect();
    return Math.abs(rect.top - pos.top) * 100 + Math.abs(rect.left + rect.width / 2 - center);
  }
  candidates.sort((a,b) => distance(a) - distance(b));
  if (candidates.length) candidates[0].focus();
}

// Alarm history belongs to a camera/day. Seeking within it only restarts video.
let activeEvent = null;
let eventRequest, eventGeneration = 0, alarms = [];
function clearEvents() {
  activeEvent = null;
  eventGeneration++;
  if (eventRequest) eventRequest.cancel();
  eventRequest = null;
  alarms = [];
  el('prevEvent').disabled = el('nextEvent').disabled = true;
  el('eventInfo').textContent = 'Checking events…';
}
function loadEvents() {
  const id = eventGeneration;
  const channel = login.channels[selected];
  eventRequest = webOS.service.request(service, {
    method:'events',
    parameters:{host:login.host,user:login.user,password:login.password,channel,day},
    onSuccess(result) {
      if (id !== eventGeneration || mode !== 'archive') return;
      alarms = result.events.filter(item => ranges.some(([from,to]) => item.second >= from && item.second < to));
      const marks = document.createDocumentFragment();
      for (const item of alarms) {
        const marker = document.createElement('span');
        marker.className = 'event';
        marker.style.left = item.second / dayLength * 100 + '%';
        marker.title = item.type + ' · ' + timeLabel(item.second,true);
        marker.onclick = event => {
          event.stopPropagation();
          el('timeline').focus();
          replay(item.second,item);
        };
        marks.appendChild(marker);
      }
      el('timeline').appendChild(marks);
      el('prevEvent').disabled = el('nextEvent').disabled = !alarms.length;
      showEventCount();
    },
    onFailure() {
      if (id === eventGeneration) el('eventInfo').textContent = 'Event history unavailable';
    }
  });
}
function showEventCount() {
  el('eventInfo').textContent = alarms.length ? alarms.length + ' events' : 'No events in recorded footage';
}
function showEvent(item) {
  el('eventInfo').textContent = item.type + ' · ' + timeLabel(item.second,true);
}
function jumpEvent(direction) {
  if (!alarms.length) return;
  const now = state === 'idle' ? offset : position();
  // Skip the event we just opened, even after playback advances a few seconds.
  const item = direction > 0
    ? alarms.find(event => event.second > now) || alarms[0]
    : alarms.slice().reverse().find(event => event.second < now &&
        (!activeEvent || event.second !== activeEvent.second)) || alarms[alarms.length - 1];
  replay(item.second,item);
}
el('prevEvent').onclick = () => jumpEvent(-1);
el('nextEvent').onclick = () => jumpEvent(1);
