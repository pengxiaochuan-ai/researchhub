import test from 'node:test';
import assert from 'node:assert/strict';
import {draftTransaction,prepareDraftEvidence} from './plan-drafts.mjs';
const source={kbId:'kb',chunkId:'first',docId:'document',version:1,contentHash:'a',chunkHash:'b',quote:'合成资料'};
test('draft enqueue and version share a transaction and cannot fall through on denial',async()=>{
 const tx={other:{},knowledgeChatJob:{async create(input){return input.data;}}};
 const events=[];
 const wrap=kind=>({async onJobCreate(db,args,next){assert.equal(db,tx);events.push(kind);return next(args);}});
 const proxied=draftTransaction(tx,wrap('plan'),wrap('design'));
 assert.equal(proxied.other,tx.other);
 assert.deepEqual(await proxied.knowledgeChatJob.create({data:{id:'job'}}),{id:'job'});
 assert.deepEqual(events,['plan','design']);
 const no=draftTransaction(tx,{onJobCreate(){throw Error('DENIED');}},wrap('unreachable'));
 assert.throws(()=>no.knowledgeChatJob.create({}),/DENIED/);
 assert.equal(events.length,2);
});
test('research suggestions use only fixed sources in original order and reviewed decisions',async()=>{
 const turn={kbId:'kb',user:{},jobId:'job'};
 const design={prepare:async()=>({sources:[source]}),toolEvidence:()=> '纳入依据'};
 const plans={prepare:async()=>null};
 const evidence={prepare:async()=>({sources:[{...source,chunkId:'extra'},source],tool:{result:'unrelated'}})};
 const result=await prepareDraftEvidence({turn,plans,design,evidence});
 assert.deepEqual(result.sources,[source]);assert.equal(result.tool.result,'纳入依据');
 for(const changed of [{kbId:'other'},{chunkId:'other'},{version:2},{quote:'changed'}]){
  await assert.rejects(prepareDraftEvidence({turn,plans,design,evidence:{prepare:async()=>({sources:[{...source,...changed}]})}}),/SOURCE_SET_CHANGED/);
 }
 await assert.rejects(prepareDraftEvidence({turn,plans:design,design,evidence}),/SOURCE_SET_CHANGED/);
 assert.equal(await prepareDraftEvidence({turn,plans,design:plans,evidence}),null);
});
