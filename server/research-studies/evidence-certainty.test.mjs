import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createAppraisalController} from './evidence-appraisal.mjs';
import {excerptOf} from './plan-literature.mjs';
import {hashText} from '../../scripts/knowledge-ai-contract.mjs';

const {load,require:core}=runtimeDependencies();
const {HttpException}=core('@nestjs/common');
const scope={tenantId:'tenant',studyGroupId:'study-group',researchProjectId:'project'};
const owner={tenantId:scope.tenantId,accountId:'owner',authVersion:1,role:'researcher',isTenantAdmin:false};
const admin={...owner,accountId:'admin',role:'tenant_admin',isTenantAdmin:true};
const peer={...owner,accountId:'peer'};
const headers={'x-study-group-id':scope.studyGroupId,'x-research-project-id':scope.researchProjectId};
const request=user=>({user,headers});
const outcomeLabel='复查观察结果',reviewNote='已核对研究范围和判断理由';
const categories=['bias','inconsistency','indirectness','imprecision','publication'];
const domains=categories.map(domain=>({domain,judgement:'none',reason:'合成样例中的逐项判断依据'}));
const single=['randomization','deviations','missing','measurement','reporting'];
const match=(item,where)=>Object.entries(where).every(([k,v])=>v&&typeof v==='object'?
 (v.in?v.in.includes(item[k]):v.not?item[k]!==v.not:match(item[k],v)):item[k]===v);
const reject=(promise,status,code)=>assert.rejects(promise,e=>e.status===status&&(!code||e.getResponse()?.code===code));

function fixture(){
 const controls={active:true,group:true,project:true,edit:true,allowed:true,locks:0,reads:0};
 const logs=[],docs=[];
 function add(index,kbId='shared',duplicate=false){
  const pmid=String(10000000+(duplicate?1:index)),doi='10.2026/test'+index;
  const paper={title:'Synthetic paper '+index,quote:'Synthetic citation '+index+' contains a study method and observations.',pmid,doi,
   url:duplicate?'https://europepmc.org/article/MED/'+pmid:'https://pubmed.ncbi.nlm.nih.gov/'+pmid+'/'};
  const {id,contentMd,quote}=excerptOf(kbId,paper);
  const doc={...scope,id,kbId,kb:{...scope,id:kbId,visibility:'tenant',ownerAccountId:null},status:'published',reviewed:true,safetyLevel:'allow',
   safetyCodes:[],metadataSource:'rh-plan-excerpt-v1',trashedAt:null,version:1,title:paper.title,literatureTitle:paper.title,literatureDoi:doi,
   contentMd,createdBy:owner.accountId,updatedAt:new Date(),chunks:[{...scope,id:'chunk'+index,docId:id,kbId,ord:0,reviewed:true,text:quote}]};
  const target=JSON.stringify({docId:id,kbId,version:1,hash:hashText(contentMd)});
  logs.push({...scope,id:'submission'+index,target,accountId:owner.accountId,action:'submit_plan_excerpt'},
   {...scope,id:'approval'+index,target,accountId:admin.accountId,action:'approve_plan_excerpt'});
  docs.push(doc);return doc;
 }
 const anchor=add(1),other=add(2);
 const account=({where})=>{
  const u=[owner,admin,peer].find(x=>x.accountId===where.id);
  return u&&controls.active?{...u,id:u.accountId,status:'active',tenant:{status:'active'}}:null;
 };
 const tx={
  $executeRaw:async()=>++controls.locks,
  account:{findUnique:account,findFirst:account},
  studyGroup:{findFirst:()=>({id:scope.studyGroupId})},
  studyGroupMembership:{findFirst:()=>controls.group?{id:'g',role:{menuPermissions:['knowledge'],buttonPermissions:controls.edit?['knowledge.edit']:[]}}:null},
  researchProject:{findFirst:()=>({id:scope.researchProjectId})},
  researchProjectMembership:{findFirst:()=>controls.project?{id:'m'}:null},
  knowledgeDoc:{
   findFirst:({where})=>docs.find(d=>match(d,where)),
   findMany:({where,select})=>docs.filter(d=>match(d,where)).map(d=>({...d,chunks:d.chunks.filter(c=>match(c,select.chunks.where))})),
  },
  knowledgeChunk:{findFirst:({where})=>docs.flatMap(d=>d.chunks).find(c=>match(c,where))},
  auditLog:{
   findFirst:({where})=>logs.findLast(e=>match(e,where)),
   findMany:({where})=>{controls.reads++;return logs.filter(e=>match(e,where)).reverse();},
   createMany:({data})=>{logs.push(structuredClone(data));return {count:1};},
  },
 };
 const Controller=createAppraisalController({ids:{tenant:scope.tenantId},prisma:{withTenantTransaction:(_t,_g,_p,fn)=>fn(tx)},
  load,require:core,scopeAllowed:()=>true,withCurrentKnowledgeRead:load('knowledge/retrieval.service','withCurrentKnowledgeRead'),
  canonicalArtifactJson:load('research-artifacts/research-artifact-integrity','canonicalArtifactJson'),
  error:(code,message,status=409)=>new HttpException({code,message},status),
  literature:{assess:load('knowledge/knowledge-content-boundary','assessKnowledgeContent'),authorize:async(_user,kb,db)=>{
   assert.equal(db,tx);assert.ok(controls.locks);if(!controls.allowed)throw new HttpException('denied',403);
  }}});
 const app=new Controller();
 const read=(user=owner,doc=anchor)=>app.readCertainty(request(user),doc.id);
 const post=(body,user=owner)=>app.decideCertainty(request(user),anchor.id,body);
 async function approvePaper(doc,{missing=false,label=outcomeLabel,revision=0}={}){
  const {source:{stamp}}=await app.read(request(owner),doc.id);
  const items=single.map((domain,i)=>({domain,risk:i===0&&missing?'unknown':'low',reason:'核过合成文献方法',quote:i===0&&missing?'':'a study method'}));
  await app.decide(request(owner),doc.id,{stamp,action:'submit',revision,outcomeLabel:label,items});
  await app.decide(request(admin),doc.id,{stamp,action:'approve',revision:revision+1,outcomeLabel:label,reviewNote});
 }
 const body=candidates=>({action:'submit',revision:0,population:'合成人群',intervention:'模拟干预',comparator:'模拟对照',
  outcome:'观察结果',timepoint:'复查时点',confirmed:true,domains:structuredClone(domains),
  studies:candidates.map(({docId,stamp,revision,outcomeLabel},i)=>({docId,stamp,revision,outcomeLabel,trialId:'Trial-'+i,basis:'对应研究的合成纳入依据'}))});
 const prepare=async()=>{
  await approvePaper(anchor);await approvePaper(other);
  return body((await read()).candidates);
 };
 return {app,read,post,prepare,body,approvePaper,anchor,other,controls,add,logs};
}

test('multi-study candidates are verified in one library, anchored to approved single outcomes, and retain exact locations',async()=>{
 const f=fixture();
 assert.equal(Reflect.getMetadata('path',f.app.readCertainty),':id/certainty');
 assert.equal(Reflect.getMetadata('path',f.app.decideCertainty),':id/certainty');
 assert.deepEqual(await f.read(),{candidates:[],entries:[]});
 await f.approvePaper(f.other);
 await f.approvePaper(f.add(3,'foreign'));
 const first=await f.read();assert.equal(first.candidates.length,1);
 assert.equal(first.candidates[0].docId,f.other.id);
 await f.approvePaper(f.anchor);await f.approvePaper(f.other,{label:'其他结局'});
 f.controls.reads=0;
 const view=await f.read();
 assert.equal(view.candidates.length,3);assert.equal(f.controls.reads,3);
 const c=view.candidates[0];
 assert.equal(c.docId,f.anchor.id);assert.equal(c.located,5);assert.equal(c.revision,2);assert.equal(c.reviewNote,reviewNote);
 assert.equal(c.quote.slice(c.items[0].start,c.items[0].end),'a study method');
 assert.ok(!/accountId|createdBy|digest/.test(JSON.stringify(view)));
 await reject(f.post(f.body([c])),400);
 await reject(f.post(f.body(view.candidates)),400);
 const foreign=(await f.read(owner,f.add(4,'foreign'))).candidates[0];
 await reject(f.post(f.body([c,foreign])),409);
});

test('deterministic downgrade thresholds, unknown decisions, incomplete appraisal and missing confirmation',async()=>{
 const f=fixture(),base=await f.prepare();
 for(const [judgments,expected] of [[[],'high'],[['serious'],'moderate'],[['very_serious'],'low'],
  [['serious','serious'],'low'],[['very_serious','serious'],'very_low'],[Array(5).fill('very_serious'),'very_low']]){
  const body=structuredClone(base);judgments.forEach((v,i)=>body.domains[i].judgement=v);
  const {entries:[entry]}=await f.post(body);
  assert.equal(entry.grade,expected);assert.deepEqual(entry.ungradedReasons,[]);
 }
 const incomplete=f.add(3);await f.approvePaper(incomplete,{missing:true});
 const body=f.body((await f.read()).candidates);
 const {entries:[entry]}=await f.post(body);
 assert.equal(entry.grade,'ungraded');assert.match(entry.ungradedReasons[0],/单篇/);
 body.confirmed=false;body.domains[4].judgement='unknown';
 const {entries:[all]}=await f.post(body);
 assert.equal(all.ungradedReasons.length,3);assert.match(all.ungradedReasons.join(''),/发表偏倚/);
 for(const cause of ['confirmation','domain']){
  const input=structuredClone(base);
  if(cause==='confirmation')input.confirmed=false;else input.domains[1].judgement='unknown';
  const {entries:[item]}=await f.post(input);
  assert.equal(item.grade,'ungraded');assert.equal(item.ungradedReasons.length,1);
 }
});

test('approval is independent, author-only revisions follow return or withdrawal, retries append once',async()=>{
 const f=fixture(),body=await f.prepare();
 const first=await f.post(body),{id}=first.entries[0];
 assert.deepEqual(await f.post(body),first);
 const decide=(action,revision,user=admin)=>f.post({id,action,revision,reviewNote},user);
 assert.equal((await f.read(peer)).entries.length,0);
 assert.equal((await f.read(admin)).entries[0].canReview,true);
 await reject(decide('approve',1,owner),403);
 await reject(decide('approve',1,peer),403);
 const returned=await decide('return',1);
 assert.deepEqual(await decide('return',1),returned);
 const revised={...body,id,revision:2,intervention:'改过的模拟干预'};
 await reject(f.post(revised,peer),403);
 const {entries:[r]}=await f.post(revised);
 assert.equal(r.revision,3);assert.equal(r.state,'pending');assert.equal(r.reviewNote,undefined);
 await reject(decide('approve',1),409);
 const approved=await decide('approve',3);
 assert.equal(approved.entries[0].canWithdraw,true);
 assert.equal((await f.read(peer)).entries[0].state,'approved');
 await decide('withdraw',4);assert.deepEqual((await f.read(peer)).entries,[]);
 assert.equal((await f.post({...revised,revision:5})).entries[0].revision,6);
 const decisions=f.logs.filter(l=>l.action.startsWith('certainty_'));
 assert.deepEqual(decisions.map(l=>l.action),['certainty_submit','certainty_return','certainty_submit','certainty_approve','certainty_withdraw','certainty_submit']);
 assert.ok(!JSON.stringify(decisions).includes('Synthetic citation'));
 const self=(await f.post(body,admin)).entries[0];
 assert.equal(self.canReview,false);
 await reject(f.post({id:self.id,revision:1,action:'approve',reviewNote},admin),403);
 decisions[0].meta.decision.studies[0].basis='tampered';
 await reject(f.read(),409);
});

test('stale approvals and withdrawn permissions suppress the entire prior grade, including replays',async()=>{
 const f=fixture(),body=await f.prepare(),{entries:[{id}]}=await f.post(body);
 await f.post({action:'approve',revision:1,id,reviewNote},admin);
 const withdraw=()=>f.post({action:'withdraw',revision:2,id,reviewNote},admin);
 for(const key of ['active','group','project','edit','allowed']){
  f.controls[key]=false;await reject(f.read(),403);await reject(f.post(body),403);f.controls[key]=true;
 }
 await reject(f.read({...owner,authVersion:2}),403);
 await reject(f.read({...owner,tenantId:'elsewhere'}),403);
 for(const [item,key,value] of [[f.other,'reviewed',false],[f.other,'version',2],[f.other,'updatedAt',new Date(0)],
  [f.other,'trashedAt',new Date()],[f.other,'safetyCodes',['blocked']],[f.other,'kbId','other'],
  [f.other.chunks[0],'reviewed',false],[f.other.chunks[0],'text','changed'],[f.other.kb,'researchProjectId','other'],
  [f.logs.find(e=>e.id==='approval2'),'id','reapproved']]){
  const before=item[key];item[key]=value;
  assert.deepEqual((await f.read()).entries,[]);await reject(withdraw(),409);await reject(f.post(body),409);
  item[key]=before;
 }
 await f.app.decide(request(admin),f.other.id,{action:'withdraw',revision:2,stamp:body.studies[1].stamp,outcomeLabel,reviewNote});
 assert.deepEqual((await f.read()).entries,[]);
 await f.approvePaper(f.other,{revision:3});
 const next=await f.read();assert.deepEqual(next.entries,[]);assert.equal(next.candidates[1].revision,5);
 await reject(withdraw(),409);await reject(f.post(body),409);
});

test('duplicate reports, trial aliases, missing anchors and malformed or identifying inputs cannot enter the ledger',async()=>{
 const f=fixture(),body=await f.prepare();
 const duplicate=f.add(3,'shared',true);await f.approvePaper(duplicate);
 const {candidates}=await f.read();
 await reject(f.post(f.body([candidates[0],candidates[2]])),400,'CERTAINTY_INVALID');
 await reject(f.post(f.body(candidates.slice(1))),400);
 for(const change of [
  input=>input.studies[1].trialId='Ｔｒｉａｌ ０',input=>input.studies[1].basis='短',input=>input.studies[0].trialId='',
  input=>input.population='x',input=>input.outcome='A'.repeat(101),input=>input.comparator='病历号 7777',
  input=>input.studies[1].basis='患者姓名某某',input=>input.studies[1].extra=true,input=>input.domains[0].reason='A'.repeat(401),
  input=>input.domains.reverse(),input=>input.domains[0].judgement='low',input=>input.grade='high',input=>input.confirmed='true',
  input=>input.studies=Array(11).fill(input.studies[0]),input=>input.domains.pop(),input=>input.revision=1,
 ]){
  const input=structuredClone(body);change(input);
  await reject(f.post(input),400,'CERTAINTY_INVALID');
 }
 const stale=structuredClone(body);stale.studies[1].revision=3;
 await reject(f.post(stale),409,'CERTAINTY_CHANGED');
 assert.equal(f.logs.filter(l=>l.action.startsWith('certainty_')).length,0);
});
