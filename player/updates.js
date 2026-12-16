'use strict';

// Keep release metadata separate from DVR requests and saved credentials.
const releasesUrl = 'https://api.github.com/repos/Suresh-inbit/HikPlayer/releases/latest';
function releaseVersion(release, appId) {
  const match = /^v(\d{1,6}\.\d{1,6}\.\d{1,6})$/.exec(release.tag_name);
  if (!match || release.draft || release.prerelease) return null;
  const name = appId + '_' + match[1] + '_all.ipk';
  return Array.isArray(release.assets) && release.assets.some(asset =>
    asset.name === name && asset.state === 'uploaded' && asset.size > 0) ? match[1] : null;
}
function newerVersion(latest, installed) {
  const current = installed.split('.').map(Number);
  const available = latest.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (available[i] !== current[i]) return available[i] > current[i];
  }
  return false;
}
function setupUpdates(info) {
  const check = el('checkUpdates');
  const toggle = el('autoUpdates');
  const result = el('updateResult');
  const badge = el('updateBadge');
  if (!info || !info.version) {
    result.textContent = 'Could not read installed version';
    return;
  }
  el('installed').textContent = 'v' + info.version;
  let auto = true, last = 0, busy = false;
  function display(version) {
    const newer = version && newerVersion(version,info.version);
    badge.hidden = !newer;
    badge.textContent = newer ? 'Update available' : '';
    result.textContent = newer ? 'v' + version + ' available · Install from a paired PC'
      : version ? 'Up to date' : '';
  }
  try {
    auto = localStorage.getItem('autoUpdates') !== 'off';
    const cache = JSON.parse(localStorage.getItem('releaseCheck'));
    if (cache && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(cache.version)) {
      last = Number(cache.time) || 0;
      display(cache.version);
    }
  } catch (error) { /* Checks still work if storage is unavailable. */ }
  async function refresh(manual) {
    const age = Date.now() - last;
    if (busy || (!manual && (!auto || document.hidden || (age >= 0 && age < 86400000)))) return;
    busy = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),8000);
    if (manual) result.textContent = 'Checking GitHub…';
    try {
      const response = await fetch(releasesUrl,{signal:controller.signal,credentials:'omit',
        cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'});
      if (!response.ok) throw Error();
      const version = releaseVersion(await response.json(),info.id);
      if (!version) throw Error();
      display(version);
      last = Date.now();
      try { localStorage.setItem('releaseCheck',JSON.stringify({time:last,version})); } catch (error) {}
    } catch (error) {
      if (manual || !result.textContent) result.textContent = 'Could not check GitHub · Try again later';
    } finally {
      busy = false;
      clearTimeout(timer);
    }
  }
  function showToggle() {
    toggle.textContent = auto ? 'Auto check · On' : 'Auto check · Off';
    toggle.setAttribute('aria-pressed',String(auto));
  }
  toggle.onclick = () => {
    auto = !auto;
    showToggle();
    try { localStorage.setItem('autoUpdates',auto ? 'on' : 'off'); }
    catch (error) { result.textContent = 'Could not save update preference'; }
    if (auto) refresh(false);
  };
  check.onclick = () => refresh(true);
  showToggle();
  const scheduled = () => refresh(false);
  setTimeout(scheduled,5000);
  setInterval(scheduled,86400000);
  document.addEventListener('visibilitychange',scheduled);
}
webOS.fetchAppInfo(setupUpdates);
