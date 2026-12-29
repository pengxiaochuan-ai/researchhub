import test from 'node:test';
import assert from 'node:assert/strict';
import {createSafetyService,validateSafety} from './subject-safety.mjs';

const user={tenantId:'t',accountId:'u',authVersion:1};
const event={subjectId:'subject',requestKey:'sample-123',happened:'2021-01-03',severity:'mild',serious:false,eventName:'合成事件',measures:'记录观察',outcome:'tracking'};
const follow={subjectId:'subject',requestKey:'sample-456',parentId:'original',outcome:'recovered',measures:'已恢复'};
function harness({menus=['subjects','data','workbench'],buttons=['study.execute'],roleTenant='t'}={}){
 const model=value=>({findFirst:async()=>value});
 const logs=[],sql=[],enrollment={id:'enrollment',status:'in_progress',enrolledAt:new Date('2021-01-01')};
 const tx={
  tenantFeatureEntitlement:model({enabled:true}),account:model({role:'researcher',isTenantAdmin:false,tenant:{status:'active'},authVersion:1,status:'active'}),
  researchProjectMembership:model({id:'membership'}),studyGroupMembership:model({role:{status:'active',tenantId:roleTenant,menuPermissions:menus,buttonPermissions:buttons}}),
  studyGroup:model({id:'g'}),researchProject:model({id:'p'}),studyEnrollment:model(enrollment),subject:model({id:event.subjectId}),
  auditLog:{createMany:async({data})=>logs.push(data)},
  $queryRaw:async(parts,...args)=>{
   const q=parts.join('?');sql.push([q,args]);
   if(q.includes('SELECT * FROM rh_research.operation'))return tx.receipt?[tx.receipt]:[];
   if(q.includes('SELECT event_name'))return tx.parent?[tx.parent]:[];
   if(q.includes('SELECT e.id'))return Array.from({length:21},(_,i)=>({id:String(i)}));
   return [];
  },
  $executeRaw:async(parts,...args)=>{
   const q=parts.join('?');sql.push([q,args]);
   if(q.includes('subject_safety'))return tx.duplicate?0:1;
   return 1;
  }
 };
 const service=createSafetyService({withResearchStudyTransaction:async(u,id,mode,f)=>{
  assert.equal(mode,'read');assert.equal(id,'study');assert.equal(u,user);
  return f(tx,{tenantId:'t',studyGroupId:'g',executionProjectId:'p'});
 }});
 return {service,tx,logs,sql,enrollment};
}
test('explicit event assessments, date and disposition are mandatory, no additional personal fields',()=>{
 validateSafety(event);validateSafety(follow);
 for(const patch of [{serious:undefined},{serious:'false'},{severity:'other'},{happened:'2021-02-29'},{happened:'9999-10-10'},{measures:' '},{name:'person'},{outcome:'recovered'}])
  assert.throws(()=>validateSafety({...event,...patch}));
 assert.throws(()=>validateSafety({...follow,happened:event.happened}));
});
test('reading needs both menus and active same tenant membership, writing and receipts need execution',async()=>{
 for(const params of [{menus:['data']},{menus:['subjects']},{roleTenant:'other'}]){
  const {service,sql}=harness(params);
  await assert.rejects(service.list(user,'study',{}),e=>e.status===403);
  assert.equal(sql.length,0);
 }
 const {service,sql}=harness({buttons:[]});
 const page=await service.list(user,'study',{subjectId:'s'});
 assert.equal(page.next,'19');assert.equal(page.items.length,20);assert.equal(page.canRecord,false);
 assert.deepEqual(sql[0][1],['study']);assert(sql[1][1].includes('s'));
 await assert.rejects(service.record(user,'study',event),e=>e.status===403);
 await assert.rejects(service.receipt(user,'study',event.requestKey),e=>e.status===403);
});
test('refuse outside enrollment, duplicate or unrelated outcomes, no overwrite',async()=>{
 const {service,tx,enrollment}=harness();
 await assert.rejects(service.record(user,'study',{...event,happened:'2020-12-31'}),e=>e.status===409);
 enrollment.status='withdrawn';
 await assert.rejects(service.record(user,'study',event),e=>e.status===409);
 await assert.rejects(service.record(user,'study',follow),e=>e.status===409);
 tx.parent=event;tx.duplicate=true;
 await assert.rejects(service.record(user,'study',follow),e=>e.status===409);
 tx.duplicate=false;
 assert((await service.record(user,'study',follow)).eventId);
});
test('audit contains no clinical text, receipt binds study, subject, body and operation',async()=>{
 const {service,tx,logs,sql}=harness();
 const result=await service.record(user,'study',event);
 assert.equal(logs.length,1);
 assert(!JSON.stringify(logs).includes(event.eventName));
 const hash=sql.at(-1)[1].find(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x));assert(hash);
 tx.receipt={action:'subject.safety.record',target_id:event.subjectId,request_hash:hash,result};
 assert.deepEqual(await service.receipt(user,'study',event.requestKey),result);
 assert.deepEqual(await service.record(user,'study',event),result);
 assert.equal(logs.length,1);
 await assert.rejects(service.record(user,'study',{...event,serious:true}),e=>e.status===409);
 tx.receipt.result={...result,studyId:'other'};
 await assert.rejects(service.receipt(user,'study',event.requestKey),e=>e.status===404);
});
