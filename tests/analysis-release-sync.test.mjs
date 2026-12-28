import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {matchingRelease,watchReleaseNavigation} from '../pages/shared/useReleaseGuard.js';

// Reuse the same canonical data as the start-job acceptance tests.
const file=new URL('./analysis-start-session.test.mjs',import.meta.url);
const original=await readFile(file,'utf8');
const prefix=original.slice(0,original.indexOf("test('one ordinary confirmation"))
 .replaceAll("'../src/","'"+new URL('../src/',file).href);
const {fixture}=await import('data:text/javascript;base64,'+Buffer.from(prefix+'\nexport {fixture};').toString('base64'));

for(const branch of ['ordinary','full']){
 async function setup(mode){
  const {plan,preview,snapshot}=await fixture(branch);
  const accesses=[];
  async function request(path,options){
   assert.equal(options,undefined);
   accesses.push(path);
   if(path==='/auth/me')return{accountId:'actor',authVersion:mode==='changed'?1:0};
   if(path.endsWith('/snapshots/snap')){
    const result=structuredClone(snapshot);
    if(mode==='hash')result.manifest.extra=1;
    if(mode==='gate')result.qualityGate.status='blocked';
    if(mode==='review')result.basis.planReviewId='other';
    return result;
   }
   assert(path.includes('/analysis/plans/plan?'));
   const records=[{snapshotId:'snap',manifestHash:snapshot.basis.manifestHash,qualityGateId:'gate',createdAt:'2026-12-25T00:00:00Z'}];
   if(mode==='empty')return plan;
   if(mode==='loop'||(mode==='pagination'&&!path.includes('cursor=next')))return{...plan,nextSnapshotsCursor:'next'};
   return {...plan,snapshots:records};
  }
  return {accesses,run:()=>matchingRelease({branch,actor:'actor',authVersion:0,plan,preview,request})};
 }
 test(branch+' reads a matching released snapshot beyond the first page, never posts',async()=>{
  const t=await setup('pagination');
  assert.equal((await t.run()).snapshot.basis.snapshotId,'snap');
  assert.equal(t.accesses.length,4);
 });
 test(branch+' no matching snapshot makes no claim of success',async()=>{
  assert.equal(await (await setup('empty')).run(),null);
 });
 for(const mode of ['changed','loop','hash','gate','review'])test(branch+' rejects '+mode+' during peer release recovery',async()=>{
  await assert.rejects((await setup(mode)).run());
 });
}

test('slow reload reserves recovery for the next page, a cancelled navigation permits continued work',()=>{
 const target=new EventTarget(),leaving={current:false};
 const stop=watchReleaseNavigation(target,leaving);
 for(const resume of ['pageshow','pointerdown','keydown','click']){
  target.dispatchEvent(new Event('beforeunload'));
  target.dispatchEvent(new Event('online'));
  target.dispatchEvent(new Event('focus'));
  assert.equal(leaving.current,true);
  target.dispatchEvent(new Event(resume));
  assert.equal(leaving.current,false);
 }
 stop();
 target.dispatchEvent(new Event('beforeunload'));
 assert.equal(leaving.current,false);
});

test('a candidate only overlaps reads, never replaces current approval, gate or snapshot validation',async()=>{
 for(const mode of ['ok','changed','removed','replaced','denied','gate','review','revoked','stale','forbidden']){
  const {plan,preview,snapshot}=await fixture('ordinary');
  const entry={snapshotId:'snap',manifestHash:snapshot.basis.manifestHash,qualityGateId:'gate',createdAt:'2026-12-25T00:00:00Z'};
  plan.snapshots=[entry];
  const fresh=structuredClone(plan),calls=[];
  let reading=false;
  if(mode==='removed')fresh.snapshots=[];
  if(mode==='replaced')fresh.snapshots[0].snapshotId='another';
  if(mode==='gate')fresh.snapshots[0].qualityGateId='another';
  if(mode==='review')fresh.review.sequence++;
  if(mode==='revoked')fresh.review.decision='revoked';
  if(mode==='denied')fresh.capabilities.canReleaseSnapshot=false;
  if(mode==='stale')snapshot.manifest.extra=true;
  async function request(path){
   calls.push(path);
   if(path==='/auth/me')return{accountId:mode==='changed'?'other':'actor',authVersion:0,tenantId:'tenant'};
   if(path.endsWith('/plans/plan?limit=20')){
    reading=true;await Promise.resolve();reading=false;return fresh;
   }
   assert.equal(path,'/research-studies/study/analysis/snapshots/snap');
   assert.ok(reading);
   if(mode==='forbidden')throw Object.assign(Error('lost permission'),{status:403});
   return snapshot;
  }
  const run=()=>matchingRelease({branch:'ordinary',actor:'actor',authVersion:0,plan,preview,request},{starting:true});
  if(mode==='ok')assert.equal((await run()).snapshot.basis.snapshotId,'snap');
  else await assert.rejects(run(),undefined,mode);
  assert.equal(calls.length,mode==='changed'?1:3);
 }
});
test('full study root snapshot lists omit gate IDs, still verify the released gate',async()=>{
 const {plan,preview,snapshot}=await fixture('full');
 plan.snapshots=[{snapshotId:'snap',manifestHash:snapshot.basis.manifestHash}];
 const request=async path=>path==='/auth/me'?{accountId:'actor',authVersion:0,tenantId:'tenant'}:path.includes('/plans/')?plan:snapshot;
 const start=()=>matchingRelease({branch:'full',actor:'actor',authVersion:0,plan,preview,request},{starting:true});
 assert.equal((await start()).snapshot.basis.snapshotId,'snap');
 snapshot.qualityGate.status='blocked';
 await assert.rejects(start());
});
