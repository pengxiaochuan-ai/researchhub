import test from 'node:test';
import assert from 'node:assert/strict';
import {attachTaskLinks,taskTitle} from './formal-task-links.mjs';

const scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'};
const native={id:'a',taskType:'data_capture',kind:null,subjectId:'participant',enrollmentId:'enrollment',subjectVisitId:'visit'};
const visit={
 subjectId:native.subjectId,subjectCode:'SYN001',visitName:'基线',visitStatus:'planned',canCapture:true,
 context:{kind:'formal_visit',sourceId:native.subjectVisitId,rootId:native.subjectId,parentId:native.enrollmentId},
 navigation:{href:'/pages/s09/?formalCapture=1&studyId=study&visitId=visit'}
};
const arrange=(rows,resolve)=>attachTaskLinks({$queryRaw:async()=>rows},scope,rows.map(({id,taskType})=>({id,taskType})),resolve);

test('same-visit tasks reuse verification but never inherit another task’s subject or enrollment',async()=>{
 let calls=0;
 const items=await arrange([native,{...native,id:'b',subjectId:'wrong'},{...native,id:'c',enrollmentId:'wrong'},
  {...native,id:'d',enrollmentId:null},{...native,id:'e',subjectVisitId:null}],async()=>{calls++;return visit;});
 assert.equal(calls,1);
 assert.equal(items[0].context.subjectCode,'SYN001');
 for(const item of items.slice(1,4))assert.deepEqual(item.context,{kind:'formal_visit',status:'restricted'});
 assert.equal(items[4].context,undefined);
 const [different]=await arrange([native],async()=>({...visit,context:{...visit.context,sourceId:'different'}}));
 assert.deepEqual(different.context,{kind:'formal_visit',status:'restricted'});
});

test('explicit removal or a rejected fixed source never invokes the native association',async()=>{
 const ids=[];
 const items=await arrange([{...native,kind:'none'},{...native,id:'b',kind:'formal_visit',source_id:'fixed'}],
  async ref=>{ids.push(ref.sourceId);throw {getStatus:()=>403};});
 assert.deepEqual(ids,['fixed']);
 assert.equal(items[0].context,undefined);
 assert.deepEqual(items[1].context,{kind:'formal_visit',status:'restricted'});
 await assert.rejects(arrange([native],async()=>{throw new Error('source unavailable');}),/source unavailable/);
});

test('user task titles win over translated system types',()=>{
 assert.equal(taskTitle({name:'复核采集',taskType:'data_capture'}),'复核采集');
 assert.equal(taskTitle({name:'data_capture',taskType:'data_capture'}),'访视数据采集');
 assert.equal(taskTitle({taskType:'enrollment_check'}),'入组核对');
 assert.equal(taskTitle({taskType:'复核'}),'复核');
 assert.equal(taskTitle({taskType:'unrecognized'}),'研究任务');
});
