import test from 'node:test';
import assert from 'node:assert/strict';
import {createReportReads} from '../src/report-asset-reads.js';
const base='/research-assets/';
test('one panel read per report, across renders, without delaying a write or another report',async()=>{
 const first=Promise.withResolvers(),events=[];
 const client={get:path=>{events.push(path);return path===base+'first'?first.promise:path;},post:()=>42};
 const wrap=createReportReads(),r1=wrap(client),r2=wrap(client);
 const a=r1.get(base+'first'),b=r2.get(base+'second');
 assert.equal(r2.post(),42);
 assert.equal(await createReportReads()(client).get(base+'other'),base+'other');
 assert.deepEqual(events,[base+'first',base+'other']);
 first.resolve(1);assert.equal(await a,1);assert.equal(await b,base+'second');
});
test('a failed panel does not retry or prevent later reads, a stale queued request never starts',async()=>{
 let calls=0,allowed=true;
 const {get}=createReportReads()({get:async()=>{if(++calls===1)throw Error('unavailable');return calls;}},()=>allowed);
 const first=get(base+'qa'),next=get(base+'files');
 await assert.rejects(first,/unavailable/);assert.equal(await next,2);
 const stale=get(base+'reuse-options');allowed=false;
 await assert.rejects(stale,/权限/);assert.equal(calls,2);
});

test('fixed report recheck overtakes queued secondary panels but never overlaps an active read',async()=>{
 const active=Promise.withResolvers(),events=[];
 const status=base+'rhab-report/versions/1/report-qa';
 const api=createReportReads()({get:path=>{events.push(path);return path===base+'active'?active.promise:path;}});
 const first=api.get(base+'active');
 await new Promise(resolve=>setImmediate(resolve));
 const files=api.get(base+'files'),reuse=api.get(base+'reuse-options'),permission=api.get(status);
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(events,[base+'active']);
 active.resolve('done');
 await Promise.all([first,files,reuse,permission]);
 assert.deepEqual(events,[base+'active',status,base+'files',base+'reuse-options']);
});
