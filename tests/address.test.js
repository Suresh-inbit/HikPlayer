'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const valid = require('../tvservice/address');

test('DVR endpoints accept private IPv4 literals only', () => {
  for (const host of ['10.0.0.8','172.16.0.1','172.31.255.2','192.168.20.9']) {
    assert.equal(valid(host),true,host);
  }
  for (const host of [undefined, null, 123, '127.0.0.1', '172.15.1.2', '172.32.1.2',
    '192.0.2.10', '10.0.0.256', '10.00.0.1', '10.0.0.1:80', 'http://10.0.0.1', 'dvr.local']) {
    assert.equal(valid(host),false,String(host));
  }
});

test('webOS app and service versions and identifiers match', () => {
  const app = require('../player/appinfo.json');
  const service = require('../tvservice/package.json');
  assert.equal(service.version,app.version);
  assert.equal(service.name,app.id + '.service');
  assert.equal(require('../tvservice/services.json').id,service.name);
});

test('settings never reuse the saved password for a different recorder or user', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const fields = {};
  function field(id) {
    if (!fields[id]) fields[id] = {
      classList:{remove(){}},focus(){},load(){},removeAttribute(){},
      getAttribute(key){return this[key];},
      setAttribute(key,value){this[key]=value;}
    };
    return fields[id];
  }
  const ui = {
    document:{getElementById:field,querySelector:field,addEventListener(){}},
    localStorage:{getItem:()=>null},releaseMedia(){},setInterval(){},clearTimeout(){}
  };
  vm.createContext(ui);
  vm.runInContext(fs.readFileSync(require.resolve('../player/player.js'),'utf8'),ui);
  assert.equal(field('host').value,'');
  const requests = [];
  ui.grid = () => requests.push(vm.runInContext('login',ui));
  const submit = () => field('setup').onsubmit({preventDefault(){}});
  field('host').value = '10.0.0.8';
  field('user').value = 'viewer';
  field('password').value = 'example';
  submit();
  assert.equal(requests.length,1);
  assert.equal(requests[0].host,'10.0.0.8');
  vm.runInContext('saved=login; settings()',ui);
  field('host').value = '10.0.0.9';
  submit();
  field('host').value = '10.0.0.8';
  field('user').value = 'other';
  submit();
  assert.equal(requests.length,1);
  field('user').value = 'viewer';
  submit();
  assert.equal(requests.length,2);
  assert.equal(requests[1].password,'example');
});
