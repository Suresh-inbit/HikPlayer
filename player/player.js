'use strict';
const el = id => document.getElementById(id);
const video = document.querySelector('video');
const service = 'luna://com.home.parentcameras.player.service';
const defaults = ['1','2','3','4'];
let saved, login, request, selected = 0, generation = 0, gridSession = 0, hideTimer;
let mode = 'setup';
const locations = defaults.map(channel => 'Camera ' + channel);
function cameraName(channel) {
  const names = login && login.names || locations;
  return names[Number(channel) - 1] || 'Camera ' + channel;
}
function clock() {
  el('clock').textContent = new Date().toLocaleTimeString('en-US', {hour:'numeric', minute:'2-digit'});
}
clock();
setInterval(clock, 10000);
function setFit(original) {
  el('fit').setAttribute('aria-pressed', String(original));
  el('fit').textContent = original ? 'Original' : 'Widescreen';
}
el('fit').onclick = () => setFit(el('fit').getAttribute('aria-pressed') !== 'true');
function setQuality(hd) {
  el('quality').setAttribute('aria-pressed',String(hd));
  el('quality').textContent = hd ? 'HD' : 'SD';
}
el('quality').onclick = () => setQuality(el('quality').getAttribute('aria-pressed') !== 'true');
function stop() {
  generation++;
  releaseMedia();
  clearTimeout(hideTimer);
  if (request) request.cancel();
  request = null;
  video.removeAttribute('src');
  video.load();
  el('status').textContent = '';
}
function show(name) {
  stop();
  gridSession++;
  mode = name;
  el('tiles').textContent = '';
  el('grid').classList.remove('composite', 'original');
  el('paused').hidden = true;
  for (const id of ['setup','grid','single','archive']) {
    el(id).hidden = id !== name && !(name === 'archive' && id === 'single');
  }

  el('bar').hidden = name !== 'single';
}
function remember() {
  if (saved === login) return;
  try {
    localStorage.setItem('cameraLogin', JSON.stringify(login));
    saved = login;
  } catch (error) {
    el('hint').textContent = 'Could not save the login on this TV.';
  }
}
function settings(message = '') {
  show('setup');
  el('host').value = login && login.host || '';
  el('user').value = login ? login.user : '';
  el('password').value = '';
  el('password').required = !saved || !saved.host;
  el('password').placeholder = saved && saved.host ? 'Blank keeps password' : '';
  el('channels').value = (login ? login.channels : defaults).join(', ');
  el('cancel').hidden = !saved || !saved.host;
  el('forget').hidden = !saved;
  el('forget').textContent = 'Forget login';
  el('warning').textContent = message;
  setFit(Boolean(login && login.original));
  setQuality(login && login.quality === 'HD');
  for (const channel of defaults) el('name' + channel).value = cameraName(channel);
  el(saved && saved.host ? 'name1' : 'host').focus();
}
el('settings').onclick = () => settings();
el('cancel').onclick = () => {
  login = saved;
  grid();
};
el('forget').onclick = () => {
  if (el('forget').textContent === 'Forget login') {
    el('forget').textContent = 'Confirm removal';
    return;
  }
  localStorage.removeItem('cameraLogin');
  saved = login = null;
  selected = 0;
  settings('Login removed from this TV.');
};
el('setup').onsubmit = event => {
  event.preventDefault();
  const channels = [...new Set(el('channels').value.split(',').map(value => value.trim()))];
  const host = el('host').value.trim();
  const user = el('user').value.trim();
  const parts = host.split('.');
  if (parts.length !== 4 || parts.some(n => !/^(0|[1-9]\d{0,2})$/.test(n) || Number(n) > 255) ||
      !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) {
    el('warning').textContent = 'Enter a private IPv4 address without a port or URL.';
    el('host').focus();
    return;
  }
  if (!el('password').value && (!saved || saved.host !== host || saved.user !== user)) {
    el('warning').textContent = 'Enter the password for this DVR and username.';
    el('password').focus();
    return;
  }
  if (!user || !channels.every(number => /^[1-9]\d?$/.test(number))) {
    el('warning').textContent = 'Enter a username and camera numbers such as 1, 2, 3, 4.';
    return;
  }
  const names = defaults.map(channel => el('name' + channel).value.trim());
  const original = el('fit').getAttribute('aria-pressed') === 'true';
  const quality = el('quality').getAttribute('aria-pressed') === 'true' ? 'HD' : 'SD';
  login = {host, user, quality, password:el('password').value || saved.password, channels, names, original, version:2};
  el('password').value = '';
  selected = 0;
  grid();
};
function connect(method, params, success, failure) {
  const id = generation;
  request = webOS.service.request(service, {
    method, subscribe:true,
    parameters:{subscribe:true, host:login.host, user:login.user, password:login.password, ...params},
    onSuccess(result) {
      if (generation === id && result.url) success(result.url, id);
    },
    onFailure(error) {
      if (generation !== id) return;
      if (failure) return failure();
      if (mode === 'archive') {
        playbackError();
      } else if (mode === 'grid') {
        el('hint').textContent = 'Previews unavailable. Select a camera for live video.';
      } else {
        el('status').textContent = (error.errorText || 'Camera unavailable') + ' · OK for all cameras';
      }
    }
  });
}
async function refresh(tile, url, id, period, failures = 0) {
  if (id !== generation) return;
  const started = performance.now();
  const image = tile.querySelector('img');
  const note = tile.querySelector('span');
  let delay;
  try {
    const response = await fetch(url, {cache:'no-store'});
    if (id !== generation) return;
    if (response.status === 401) {
      settings('The DVR rejected the login. Check your username and password.');
      return;
    }
    if (!response.ok) throw Error();
    const blob = await response.blob();
    if (id !== generation) return;
    const source = URL.createObjectURL(blob);
    try {
      // Decode off screen before swapping the visible frame.
      const next = new Image();
      await new Promise((resolve,reject) => {
        next.onload = resolve;
        next.onerror = reject;
        next.src = source;
      });
      if (id !== generation) return;
      image.replaceWith(next);
      next.alt = '';
      remember();
    } finally {
      URL.revokeObjectURL(source);
    }
    failures = 0;
    // Include fetch and decode in the interval. Never queue overdue frames.
    delay = Math.max(16, period - (performance.now() - started));
  } catch (error) {
    failures++;
    if (image.hidden || failures >= 3) {
      image.hidden = true;
      note.textContent = 'Preview unavailable · OK for live video';
    }
    delay = Math.min(5000, period * Math.pow(2, Math.min(5, failures - 1)));
  }
  if (id === generation) setTimeout(() => refresh(tile, url, id, period, failures), delay);
}
function grid() {
  if (mode === 'archive') clearEvents();
  show('grid');
  selected = Math.min(selected, login.channels.length - 1);
  const start = selected - selected % 4;
  const channels = login.channels.slice(start, start + 4);
  el('hint').textContent = '';
  el('tiles').classList.toggle('original', Boolean(login.original));
  el('pages').textContent = login.channels.length > 4 ?
    '◀ Page ' + (start / 4 + 1) + ' of ' + Math.ceil(login.channels.length / 4) + ' ▶' : '';
  const tiles = channels.map((channel, index) => {
    const tile = document.createElement('button');
    tile.className = 'tile';
    tile.innerHTML = '<span>Connecting…</span><img hidden alt=""><strong></strong>';
    const number = document.createElement('b');
    number.textContent = channel;
    tile.querySelector('strong').append(number, cameraName(channel));
    tile.setAttribute('aria-label', 'Camera ' + channel + ', ' + cameraName(channel));
    tile.onfocus = () => { selected = start + index; };
    tile.onclick = () => live(start + index);
    el('tiles').appendChild(tile);
    return tile;
  });
  tiles[selected % 4].focus();
  function startJpegGrid() {
    el('grid').classList.remove('composite', 'original');
    el('single').hidden = true;
    el('status').textContent = '';
    connect('grid', {channels,quality:login.quality || 'SD'}, (url, id) => {
      const period = login.quality === 'HD' ? 750 : 250;
      tiles.forEach((tile, i) => setTimeout(() => refresh(tile, url + channels[i], id, period),
        i * period / tiles.length));
    });
  }
  if (channels.join(',') === '1,2,3,4') {
    const session = gridSession;
    el('grid').classList.add('composite');
    el('grid').classList.toggle('original', Boolean(login.original));
    el('single').hidden = false;
    el('status').textContent = 'Connecting to cameras…';
    startMosaic(() => {
      if (mode !== 'grid' || document.hidden || gridSession !== session) return;
      stop();
      startJpegGrid();
    });
  } else {
    startJpegGrid();
  }
}
function reveal() {
  el('bar').hidden = false;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => { el('bar').hidden = true; }, 4500);
}
function live(index) {
  show('single');
  selected = (index + login.channels.length) % login.channels.length;
  const channel = login.channels[selected];
  el('title').textContent = channel + ' · ' + cameraName(channel);
  el('status').textContent = 'Connecting to ' + cameraName(channel) + '…';
  const dots = el('dots');
  dots.textContent = '';
  if (login.channels.length > 8) dots.textContent = (selected + 1) + ' / ' + login.channels.length;
  else login.channels.forEach((_, i) => {
    const dot = document.createElement('i');
    if (i === selected) dot.className = 'current';
    dots.appendChild(dot);
  });
  reveal();
  startVideo({channel});
}
video.onplaying = () => { el('status').textContent = ''; };
video.onerror = () => {
  if (mode === 'single') el('status').textContent = 'Camera unavailable · OK for all cameras';
};
video.onclick = () => {
  if (mode === 'archive') el('pause').click();
  else if (mode === 'single') reveal();
};
el('return').onclick = grid;
document.addEventListener('keydown', event => {
  const key = event.keyCode;
  if (mode === 'archive') return archiveKey(event);
  if (key === 461 || key === 27) {
    event.preventDefault();
    if (mode === 'single') grid();
    else if (mode === 'setup' && saved && saved.host) el('cancel').click();
    else webOS.platformBack();
    return;
  }
  if (mode === 'single') {
    if (![13,37,38,39,40].includes(key)) return;
    event.preventDefault();
    if (event.repeat) return;
    if (key === 13) grid();
    else if (key === 37 || key === 39) live(selected + (key === 37 ? -1 : 1));
    else reveal();
    return;
  }
  if (![37,38,39,40].includes(key)) return;
  if (mode === 'setup') {
    if (event.target.tagName === 'INPUT' && [37,39].includes(key)) return;
    event.preventDefault();
    const fields = [...document.querySelectorAll('input, form button:not([hidden])')];
    const pos = fields.indexOf(document.activeElement);
    const index = pos + (key <= 38 ? -1 : 1);
    fields[Math.max(0, Math.min(fields.length - 1, index))].focus();
    return;
  }
  event.preventDefault();
  const tiles = el('tiles').children;
  const pos = selected % 4;
  if ([el('recordings'),el('settings')].includes(document.activeElement)) {
    if (key === 40) tiles[pos].focus();
    else if (key === 37) el('recordings').focus();
    else if (key === 39) el('settings').focus();
    return;
  }
  if (key === 38 && pos < 2) return el('recordings').focus();
  if (key === 40 && pos + 2 >= tiles.length) return;
  const next = selected + ({37:-1,38:-2,39:1,40:2})[key];
  if (next < 0 || next >= login.channels.length) return;
  if (Math.floor(next / 4) !== Math.floor(selected / 4)) {
    selected = next;
    grid();
  } else tiles[next % 4].focus();
});
document.addEventListener('visibilitychange', () => {
  if (mode === 'setup') return;
  if (document.hidden) {
    if (mode === 'archive') savePosition();
    stop();
  } else if (mode === 'archive') openArchive(false);
  else if (mode === 'single') live(selected);
  else grid();
});
try { saved = JSON.parse(localStorage.getItem('cameraLogin')); } catch (error) { saved = null; }
login = saved;
if (login && login.host && login.password && login.channels.length) {
  if (!login.version) {
    login = {...saved, channels:[...new Set([...saved.channels, ...defaults])], version:2};
    selected = Math.max(0, login.channels.indexOf(saved.last));
  }
  grid();
} else settings();
