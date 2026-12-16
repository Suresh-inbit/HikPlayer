'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const info = require('../player/appinfo.json');
function release(version) {
  return {tag_name:'v'+version,assets:[{name:info.id+'_'+version+'_all.ipk',state:'uploaded',size:42000}]};
}
function setup(fetch,initial={}) {
  const elements = {}, storage = new Map(Object.entries(initial));
  const ctx = {
    fetch, AbortController, document:{hidden:false,addEventListener(){}},
    webOS:{fetchAppInfo:fn=>fn({...info,version:'2.6.1'})},
    el:id=>elements[id] ||= {setAttribute(){},textContent:''},
    localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},
    setTimeout(){},clearTimeout(){},setInterval:fn=>{ctx.scheduled=fn;}
  };
  vm.runInNewContext(readFileSync(require.resolve('../player/updates'),'utf8'),ctx);
  return {ctx,elements,storage};
}
test('compare full version numbers and reject incomplete or prerelease packages',()=>{
  const {ctx}=setup();
  assert.equal(ctx.newerVersion('2.10.0','2.9.9'),true);
  assert.equal(ctx.newerVersion('2.6.1','2.6.1'),false);
  assert.equal(ctx.newerVersion('2.5.9','2.6.1'),false);
  for (const invalid of [{prerelease:true},{draft:true},{assets:[]},{tag_name:'v2.6.2-rc1'}]) {
    assert.equal(ctx.releaseVersion({...release('2.6.2'),...invalid},info.id),null);
  }
});
test('automatic checks respect preferences and cache, manual checks bypass both',async()=>{
  let calls=0;
  const {ctx,elements}=setup(async(url,options)=>{
    assert.equal(url,'https://api.github.com/repos/Suresh-inbit/HikPlayer/releases/latest');
    assert.equal(options.credentials,'omit');
    assert.equal(options.body,undefined);
    calls++;
    return {ok:true,json:async()=>release('2.6.2')};
  });
  await ctx.scheduled();
  await ctx.scheduled();
  assert.equal(calls,1);
  assert.equal(elements.updateBadge.hidden,false);
  elements.autoUpdates.onclick();
  await elements.checkUpdates.onclick();
  assert.equal(calls,2);
  const disabled=setup(()=>{calls++;},{autoUpdates:'off'});
  await disabled.ctx.scheduled();
  assert.equal(calls,2);
});
test('manual check recovers after a network failure',async()=>{
  let offline=true;
  const {elements}=setup(async()=>{
    if(offline) throw Error('offline');
    return {ok:true,json:async()=>release('2.6.1')};
  });
  await elements.checkUpdates.onclick();
  assert.match(elements.updateResult.textContent,/Try again/);
  offline=false;
  await elements.checkUpdates.onclick();
  assert.equal(elements.updateResult.textContent,'Up to date');
  assert.equal(elements.updateBadge.hidden,true);
});
