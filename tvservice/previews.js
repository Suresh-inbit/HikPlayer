'use strict';
const http = require('http');
const crypto = require('crypto');
const md5 = value => crypto.createHash('md5').update(value).digest('hex');

function send(host, path, body, authorization, agent) {
  return new Promise((resolve, reject) => {
    const headers = authorization ? {Authorization: authorization} : {};
    const method = body ? 'POST' : 'GET';
    if (body) {
      headers['Content-Type'] = 'application/xml';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const req = http.request({host, path, method, headers, agent}, res => {
      const chunks = [];
      let length = 0;
      res.on('data', chunk => {
        length += chunk.length;
        if (length > 4000000) res.destroy(new Error('Preview too large'));
        else chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => resolve({
        status: res.statusCode, challenge: res.headers['www-authenticate'], data: Buffer.concat(chunks)
      }));
    });
    req.setTimeout(4500, () => req.destroy(new Error('DVR timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

function client(host, user, password, agent) {
  let denied = false;
  let cached;
  function signed(path, body, challenge) {
    const {realm,nonce,opaque,cnonce,a1} = challenge;
    const nc = ('00000000' + (++challenge.count).toString(16)).slice(-8);
    const a2 = md5((body ? 'POST:' : 'GET:') + path);
    const digest = md5([a1, nonce, nc, cnonce, 'auth', a2].join(':'));
    const parts = {username:user, realm, nonce, uri:path, response:digest, cnonce};
    if (opaque) parts.opaque = opaque;
    const auth = Object.keys(parts).map(key => key + '=' + JSON.stringify(parts[key]));
    return send(host, path, body, 'Digest ' + auth.join(', ') + ', algorithm=MD5, qop=auth, nc=' + nc, agent);
  }
  return async function query(path, body) {
    if (denied) return {status:401};
    const first = cached ? await signed(path, body, cached) : await send(host, path, body, undefined, agent);
    if (first.status !== 401) return first;
    const fields = {};
    (first.challenge || '').replace(/(\w+)="([^"]*)"/g, (_, name, value) => {
      fields[name] = value;
    });
    const {realm, nonce, opaque} = fields;
    if (!nonce || !realm || !fields.qop || !fields.qop.includes('auth')) return first;
    const cnonce = crypto.randomBytes(12).toString('hex');
    const a1 = md5(user + ':' + realm + ':' + password);
    const challenge = {realm, nonce, opaque, cnonce, a1, count:0};
    const result = await signed(path, body, challenge);
    if (result.status === 401) denied = true;
    // A grid channel has one request in flight, so nonce counts stay ordered.
    if (agent && result.status === 200) cached = challenge;
    return result;
  };
}

module.exports = function previews(host, user, password, hd = false) {
  const agent = new http.Agent({keepAlive:true, maxSockets:4});
  const clients = new Map();
  const suffix = hd ? '01/picture?videoResolutionWidth=1920&videoResolutionHeight=1080'
    : '02/picture?videoResolutionWidth=704&videoResolutionHeight=480';
  function picture(channel) {
    if (!clients.has(channel)) clients.set(channel, client(host, user,password,agent));
    return clients.get(channel)('/ISAPI/Streaming/channels/' + channel + suffix);
  }
  picture.close = () => agent.destroy();
  return picture;
};

module.exports.search = async function search(host, user, password, channel, day) {
  if (!/^[1-9]\d?$/.test(channel) || !/^\d{4}-\d\d-\d\d$/.test(day)) throw Error('Invalid search');
  const query = client(host, user, password);
  const id = crypto.randomBytes(16).toString('hex').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
  const ranges = [];
  // This DVR labels its local wall clock with Z in both search and RTSP playback.
  const midnight = Date.parse(day + 'T00:00:00Z');
  let position = 0;
  for (;;) {
    const body = '<CMSearchDescription><searchID>' + id + '</searchID><trackList><trackID>' +
      channel + '01</trackID></trackList><timeSpanList><timeSpan><startTime>' +
      day + 'T00:00:00Z</startTime><endTime>' + day + 'T23:59:59Z</endTime></timeSpan></timeSpanList>' +
      '<maxResults>100</maxResults><searchResultPostion>' + position + '</searchResultPostion></CMSearchDescription>';
    const result = await query('/ISAPI/ContentMgmt/search', body);
    if (result.status !== 200) throw Error('Recording search unavailable');
    const xml = result.data.toString();
    const items = xml.match(/<searchMatchItem>[\s\S]*?<\/searchMatchItem>/g) || [];
    for (const item of items) {
      const start = Date.parse(/<startTime>(.*?)<\/startTime>/.exec(item)[1]);
      const end = Date.parse(/<endTime>(.*?)<\/endTime>/.exec(item)[1]);
      const from = Math.max(0, (start - midnight) / 1000);
      const to = Math.min(86400, (end - midnight) / 1000);
      if (to > from) ranges.push([from, to]);
    }
    if (!/<responseStatusStrg>MORE</i.test(xml)) break;
    position += items.length;
    if (!items.length || position > 10000) throw Error('Incomplete recording index');
  }
  const merged = [];
  for (const range of ranges.sort((a,b) => a[0] - b[0])) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1] + 1) last[1] = Math.max(last[1],range[1]);
    else merged.push(range);
  }
  return merged;
};

// The DVR returns alarms from all channels, even for a channel-specific filter.
async function alarmWindow(host, user, password, day, cancelled, start, end) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw Error('Invalid day');
  const query = client(host, user, password);
  const id = crypto.randomBytes(16).toString('hex').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
  const midnight = Date.parse(day + 'T00:00:00Z');
  const events = [];
  let position = 0;
  let previousPage;
  const clock = second => new Date(midnight + second * 1000).toISOString().replace('.000Z','Z');
  while (!cancelled()) {
    const body = '<CMSearchDescription><searchID>' + id + '</searchID><timeSpanList><timeSpan>' +
      '<startTime>' + clock(start) + '</startTime><endTime>' + clock(end) + '</endTime>' +
      '</timeSpan></timeSpanList><metaId>log.hikvision.com/Alarm</metaId><maxResults>64</maxResults>' +
      '<searchResultPostion>' + position + '</searchResultPostion></CMSearchDescription>';
    const response = await query('/ISAPI/ContentMgmt/logSearch',body);
    if (response.status !== 200) throw Error('Alarm history unavailable');
    const xml = response.data.toString();
    const items = xml.match(/<searchMatchItem>[\s\S]*?<\/searchMatchItem>/g) || [];
    if (!/<CMSearchResult\b/.test(xml) || (items.length && items[0] === previousPage)) {
      throw Error('Invalid alarm history page');
    }
    previousPage = items[0];
    for (const item of items) {
      const match = /<metaId>log\.hikvision\.com\/Alarm\/([a-zA-Z]+)\/(\d+)<\/metaId>/i.exec(item);
      const stamp = /<StartDateTime>([^<]+)</i.exec(item);
      if (!match || !stamp || /Stop$|End$|Resume$|Restore$/i.test(match[1])) continue;
      const second = (Date.parse(stamp[1]) - midnight) / 1000;
      if (!(second >= 0 && second < 86400)) continue;
      const detail = /<additionInformation>(Human|Vehicle)</i.exec(item);
      const type = detail ? detail[1] : /motion/i.test(match[1]) ? 'Motion' : 'Alarm';
      events.push({channel:match[2],second,type});
    }
    if (!/<responseStatusStrg>MORE</i.test(xml)) {
      // This recorder silently caps a search at 2,000 log rows.
      if (position + items.length >= 2000 && end > start) {
        const middle = Math.floor((start + end) / 2);
        const left = await alarmWindow(host, user,password,day,cancelled,start,middle);
        const right = await alarmWindow(host, user,password,day,cancelled,middle+1,end);
        return left.concat(right);
      }
      return events;
    }
    position += items.length;
    if (!items.length || position > 20000) throw Error('Incomplete alarm history');
  }
  return [];
};

module.exports.events = async function events(host, user,password,day,cancelled) {
  const entries = [];
  for (let start = 0; start < 86400 && !cancelled(); start += 21600) {
    entries.push(...await alarmWindow(host, user,password,day,cancelled,start,start+21599));
  }
  return entries.sort((a,b) => a.second - b.second);
};
