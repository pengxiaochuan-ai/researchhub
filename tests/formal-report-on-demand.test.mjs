import test from 'node:test';
import assert from 'node:assert/strict';
import {mountWord,artifactId} from './fixtures/formal-word-hook.mjs';

const lists=h=>h.requests.filter(r=>r.path.endsWith('/reports'));
for(const fullStudy of [false,true])test('S10 verifies selected body without a recent-list prerequisite and defers offscreen refresh',async()=>{
 const h=await mountWord({fullStudy});
 assert.equal(h.session.view.report.artifactId,artifactId);
 assert.equal(lists(h).length,0);
 await h.session.load({quiet:true});h.render();
 assert.equal(lists(h).length,0);
 await h.session.showRecent(true);h.render();
 assert.equal(lists(h).length,1);
 assert.equal(h.session.recent.list.items[0].artifactId,artifactId);
 await h.session.showRecent(false);
 await h.session.load({quiet:true});h.render();
 assert.equal(lists(h).length,1);
 assert.equal(h.session.recent,null);
 assert.equal(h.session.view.report.artifactId,artifactId);
 h.cleanup();
});

test('S10 list entry still reads the list immediately and does not need any detail request',async()=>{
 const h=await mountWord({listOnly:true});
 assert.equal(h.session.view.list.items[0].artifactId,artifactId);
 assert.equal(lists(h).length,1);
 assert.equal(h.requests.some(r=>r.path.endsWith('/'+artifactId)),false);
 h.cleanup();
});

test('S10 supplementary recent list handles a transient error and retries without rereading the body',async()=>{
 let fail=true;
 const h=await mountWord({onList:list=>{if(fail)throw Object.assign(Error('暂不可用'),{status:503});return list;}});
 await h.session.showRecent(true);h.render();
 assert.match(h.session.recent.error,/暂不可用/);
 assert.equal(h.session.verified,true);assert.equal(h.session.view.report.artifactId,artifactId);
 fail=false;
 await h.session.showRecent(true);h.render();
 assert.equal(h.session.recent.list.items.length,1);
 assert.equal(h.requests.filter(r=>r.path.endsWith('/'+artifactId)).length,1);
 h.cleanup();
});

for(const status of [403,'blocked'])test('S10 authority loss or changed source clears the visible selected body '+status,async()=>{
 const h=await mountWord({onList:list=>{
  if(status===403)throw Object.assign(Error('不可访问'),{status});
  list.items[0].analysisState=status;return list;
 }});
 await h.session.showRecent(true);h.render();
 assert.equal(h.session.verified,false);
 assert.equal(h.session.view,null);
 assert.equal(h.session.recent,null);
 h.cleanup();
});

test('S10 coalesces overlapping recent reads and never displays one after a logout',async()=>{
 const held=Promise.withResolvers();
 const h=await mountWord({onList:async list=>{await held.promise;return list;}});
 const fetching=h.session.showRecent(true);
 await h.session.showRecent(true);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(lists(h).length,1);
 h.window.dispatchEvent(new CustomEvent('qiyan:user-change',{detail:{authenticated:false}}));
 held.resolve();await fetching;h.render();
 assert.equal(h.session.view,null);assert.equal(h.session.recent,null);
 h.cleanup();
});
