import test from 'node:test';
import assert from 'node:assert/strict';
import {projectActiveProgress} from './agent-progress.mjs';

const user={tenantId:'t',accountId:'a',studyGroupId:'g',researchProjectId:'p'};
const job={id:'j',status:'processing',userMessageId:'m'};
const stage={schema:'hub-review-stage.v1',records:5,abstracts:4,status:'complete',contextHash:'h'};
async function project(data){
 const chat={read:(u,fn)=>{
  assert.equal(u,user);
  return fn({$queryRaw:(sql,...args)=>{
   assert.deepEqual(args,['t','a','g','p','s',['j']]);
   assert.match(sql.join(''),/status='processing'/);
   return [{id:'j',userMessageId:'m',hash:'h',stage,...data}];
  }});
 }};
 return (await projectActiveProgress(chat,user,'s',[job]))[0].progress;
}
test('project only the current public review counts, never raw context or source identifiers',async()=>{
 assert.deepEqual(await project({stage:null}),{stage:'searching'});
 assert.deepEqual(await project({}),{stage:'reviewing',records:5,abstracts:4});
 for(const change of [{contextHash:'x'},{status:'failed'},{status:'snapshot'},{records:0},{abstracts:6},{records:1.2},{schema:'old'}]){
  assert.equal(await project({stage:{...stage,...change}}),undefined);
 }
 assert.equal(await project({userMessageId:'other'}),undefined);
 const jobs=[{...job,status:'completed'},{...job,status:'queued'}];
 assert.equal(await projectActiveProgress({},user,'s',jobs),jobs);
});
