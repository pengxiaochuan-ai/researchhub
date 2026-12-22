import test from 'node:test';
import assert from 'node:assert/strict';
import {createResearchPlans} from '../../scripts/research-plan-service.mjs';
import {hashText} from '../../scripts/knowledge-ai-contract.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {excerptOf} from './plan-literature.mjs';

const deps=runtimeDependencies();
const scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'};
const headers={'x-study-group-id':scope.studyGroupId,'x-research-project-id':scope.researchProjectId};
const owner={tenantId:scope.tenantId,accountId:'owner',role:'researcher',isTenantAdmin:false,authVersion:1};
const admin={...owner,accountId:'admin',role:'tenant_admin',isTenantAdmin:true};
const colleague={...owner,accountId:'other'};
const topics=['randomization','deviations','missing','measurement','reporting'];
const filled=topics.map((domain,i)=>({domain,risk:'unknown',reason:['未说明序列产生步骤','未列示偏离原干预的情况',
 '未报告失访情况','无法从本段确定评估方法','未见可对照的预注册方案'][i],quote:''}));
const paper={title:'Synthetic trial',pmid:'12345678',doi:'10.1111/test',url:'https://pubmed.ncbi.nlm.nih.gov/12345678/',
 quote:'Participants were allocated using envelopes. The report compared two methods.'};
const outcomeLabel='随访时的观察结果';
const note='核过摘录，缺失项没有可用依据。';
async function fixture(){
 const kb={...scope,id:'kb',visibility:'tenant',ownerAccountId:null};
 const excerpt=excerptOf(kb.id,paper);
 const doc={...scope,kbId:kb.id,id:excerpt.id,status:'published',reviewed:true,safetyLevel:'allow',safetyCodes:[],version:1,
  metadataSource:'rh-plan-excerpt-v1',title:paper.title,literatureTitle:paper.title,literatureDoi:paper.doi,contentMd:excerpt.contentMd,
  createdBy:owner.accountId,updatedAt:new Date('2026-12-22T10:00:00Z'),trashedAt:null};
 const chunk={...scope,kbId:kb.id,id:'chunk',docId:doc.id,text:excerpt.quote,ord:0,reviewed:true};
 const target=JSON.stringify({docId:doc.id,kbId:kb.id,version:doc.version,hash:hashText(doc.contentMd)});
 const original={...scope,target,id:'submitted',accountId:owner.accountId,action:'submit_plan_excerpt'};
 const approval={...original,id:'approved',accountId:admin.accountId,action:'approve_plan_excerpt'};
 const logs=[];
 const control={active:true,canEdit:true,authorized:true};
 const match=(item,where)=>Object.entries(where).every(([k,v])=>k==='kb'?match(kb,v):item[k]===v);
 const account=({where})=>{
  const u=[owner,admin,colleague].find(u=>u.accountId===where.id);
  return control.active&&u?{...u,id:where.id,tenant:{status:'active'},status:'active'}:null;
 };
 const tx={
  $executeRaw:async()=>1,
  account:{findFirst:account,findUnique:account},
  studyGroup:{findFirst:()=>({id:scope.studyGroupId})},
  studyGroupMembership:{findFirst:()=>({id:'membership',role:{menuPermissions:['knowledge'],buttonPermissions:control.canEdit?['knowledge.edit']:[]}})},
  researchProject:{findFirst:()=>({id:scope.researchProjectId})},researchProjectMembership:{findFirst:()=>({id:'projectmember'})},
  knowledgeDoc:{findFirst:({where})=>match(doc,where)?doc:null},
  knowledgeChunk:{findFirst:({where})=>match(chunk,where)?chunk:null},
  auditLog:{
   findFirst:({where})=>where.target!==target?null:where.action==='submit_plan_excerpt'?original:approval,
   findMany:({where})=>logs.filter(row=>match(row,where)),
   createMany:({data})=>{logs.push(structuredClone(data));return {count:1};},
  },
 };
 const prisma={withTenantTransaction:(_t,_g,_p,fn)=>fn(tx)};
 const literature={authorize:async(u,id,db)=>{assert.equal(db,tx);assert.equal(id,kb.id);if(!control.authorized)throw Error('denied');return kb;},
  assess:deps.load('knowledge/knowledge-content-boundary','assessKnowledgeContent')};
 const plan=await createResearchPlans({...deps,ids:{tenant:scope.tenantId},prisma,literature});
 const app=new plan.AppraisalController();
 const read=(user=owner,scopeHeaders=headers)=>app.read({user,headers:scopeHeaders},doc.id);
 const post=(user,body)=>app.decide({user,headers},doc.id,body);
 const {source:{stamp}}=await read();
 const command={stamp,revision:0,action:'submit',outcomeLabel,items:filled};
 const submit=(changes={},user=owner)=>post(user,{...command,...changes});
 const review=(action,revision,user=admin,changes={})=>post(user,{stamp,action,revision,outcomeLabel,reviewNote:note,...changes});
 return {read,post,submit,review,doc,kb,chunk,logs,control,stamp,approval,original};
}

test('A10 outcome-specific evidence and the independent review attach to one current K01 quotation',async()=>{
 const f=await fixture();
 const initially=await f.read();
 assert.equal(initially.source.quote,paper.quote);
 assert.equal(initially.source.label,'DOI: '+paper.doi);
 const items=structuredClone(filled);
 items[0]={...items[0],risk:'concerns',reason:'提到信封，但未报告如何做到分配隐藏。',quote:'using envelopes'};
 const pending=await f.submit({items});
 assert.deepEqual(await f.submit({items}),pending);
 const first=pending.entries[0];
 assert.equal(first.state,'pending');assert.equal(first.mine,true);assert.equal(first.canReview,false);
 assert.equal(first.located,1);
 assert.deepEqual(first.items.map(row=>paper.quote.slice(row.start,row.end)),['using envelopes',...Array(4).fill(paper.quote)]);
 assert.equal((await f.read(admin)).entries[0].canReview,true);
 assert.equal((await f.read(colleague)).entries.length,0);
 await assert.rejects(f.review('approve',1,owner),e=>e.status===403);
 await assert.rejects(f.review('approve',1,colleague),e=>e.status===403);
 const verified=await f.review('approve',1);
 assert.deepEqual(await f.review('approve',1),verified);
 assert.equal((await f.read(colleague)).entries[0].state,'approved');
 assert.equal(verified.entries[0].canWithdraw,true);
 const next=await f.submit({outcomeLabel:'基线时的观察结果'});
 assert.equal(next.entries.length,2);assert.equal(next.entries[1].located,0);
 const result=await f.review('withdraw',2);
 assert.deepEqual(await f.review('withdraw',2),result);
 assert.equal(result.entries[0].state,'withdrawn');assert.equal(result.entries[1].state,'pending');
 assert.deepEqual((await f.read(colleague)).entries,[]);
 assert.deepEqual(f.logs.map(r=>r.action),['appraisal_submit','appraisal_approve','appraisal_submit','appraisal_withdraw']);
 assert.ok(!JSON.stringify(result).includes('accountId'));
 assert.ok(!JSON.stringify(f.logs).includes(paper.quote));
});

test('A10 rejects stale decisions, self-review by an administrator, conflicting edits and altered audit history',async()=>{
 const f=await fixture();
 await f.submit({},admin);
 await assert.rejects(f.review('approve',1),e=>e.status===403);
 const g=await fixture();
 await g.submit();
 const returned=await g.review('return',1);
 assert.deepEqual(await g.review('return',1),returned);
 assert.equal(returned.entries[0].reviewNote,note);
 await assert.rejects(g.submit({revision:2},colleague),e=>e.status===403);
 const revised=await g.submit({revision:2});
 assert.equal(revised.entries[0].revision,3);
 await assert.rejects(g.review('approve',1),e=>e.status===409);
 await g.review('approve',3);
 g.logs[0].meta.decision.items[0].risk='low';
 await assert.rejects(g.read(),e=>e.status===409);
});

test('A10 rejects missing reasons or domains, unlocated judgments, private input and unrecognized fields',async()=>{
 const f=await fixture();
 for(const bad of [{reason:''},{reason:'受试者编号 112233445566'},{domain:'missing'},{risk:'low'},{risk:'high',quote:'not present'},
  {quote:'stated but unknown'},{risk:'low',quote:paper.quote,metadata:'extra'}]){
  await assert.rejects(f.submit({items:[{...filled[0],...bad},...filled.slice(1)]}),e=>e.status===400);
 }
 for(const bad of [{items:filled.slice(1)},{outcomeLabel:' '},{accountId:'spoof'},{action:'assign'}])
  await assert.rejects(f.submit(bad),e=>e.status===400);
 assert.equal(f.logs.length,0);
});

test('A10 authorization and source approval are rechecked on every read, replay and write',async()=>{
 const f=await fixture();
 await f.submit();
 for(const [target,key,value]of [[f.control,'active',false],[f.control,'canEdit',false],[f.control,'authorized',false],[f.kb,'visibility','private'],
  [f.kb,'ownerAccountId','other'],[f.doc,'reviewed',false],[f.doc,'metadataSource','manual'],[f.doc,'title','Renamed'],[f.doc,'version',2],
  [f.doc,'trashedAt',new Date()],[f.doc,'contentMd',f.doc.contentMd+'!'],[f.doc,'safetyLevel','warning'],[f.chunk,'reviewed',false],
  [f.chunk,'text','changed'],[f.approval,'accountId',owner.accountId],[f.approval,'action','withdraw_plan_excerpt']]){
  const old=target[key];target[key]=value;
  await assert.rejects(f.read());await assert.rejects(f.submit());
  target[key]=old;
 }
 for(const key of Object.keys(headers))await assert.rejects(f.read(owner,{...headers,[key]:'other'}));
 await assert.rejects(f.read({...owner,tenantId:'other'}));
 f.approval.id='reapproved';
 const current=await f.read();
 assert.notEqual(current.source.stamp,f.stamp);
 assert.deepEqual(current.entries,[]);
 await assert.rejects(f.review('approve',1),e=>e.status===409);
 assert.equal(f.logs.length,1);
});
