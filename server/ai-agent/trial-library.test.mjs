import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrialLibrary} from './trial-library.mjs';
import {createTrialAppraisal} from './trial-fulltext.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {disabledEmbeddings} from '../research-runtime/worker-lifecycle.mjs';

const user={tenantId:'t',accountId:'a',studyGroupId:'g',researchProjectId:'p'};
const ref={sessionId:'s',messageId:'m',version:'b'.repeat(64)};
const paper={id:'W1',pmid:'12345',title:'Intervention trial',url:'https://pubmed.ncbi.nlm.nih.gov/12345/'};
const read={library:'read'};
const original={pmid:paper.pmid,hash:'a'.repeat(64),target:{design:'个体随机平行组',effect:'按随机分配',comparison:'A 与 B',time:'末次',outcome:'指标',result:'表 3'},
 fields:['population','intervention','comparator','outcomes','limitations'].map(key=>({key,location:'PDF 第 3 页',note:'个人摘记'})),
 domains:['randomization','deviations','missing','measurement','reporting'].map(key=>({key,location:'',review:{grade:'低风险',reason:'私人核对依据',basis:'表 1'}})),combined:''};
const save={library:'save',record:original};
function setup(){
 const docs=[],audit=[],source=[],tasks=[],versions=[];
 const base={id:'kb',tenantId:'t',ownerAccountId:'a',studyGroupId:'g',researchProjectId:'p',visibility:'private',name:'个人'};
 const state={allowed:true,frozen:false,paper};
 const tx={
  knowledgeBase:{findMany:({where})=>Object.entries(where).every(([k,v])=>base[k]===v)?[base]:[]},
  knowledgeDoc:{
   create:({data})=>docs.push(data),updateMany:({where,data})=>{Object.assign(docs.find(d=>d.id===where.id),data);return {count:1};},
   findMany:({where})=>docs.filter(d=>!d.trashedAt&&d.createdBy===where.createdBy&&where.kbId.in.includes(d.kbId)&&where.OR.some(w=>d.metadataSource.startsWith(w.metadataSource.startsWith)))},
  knowledgeDocVersion:{create:({data})=>versions.push(data)},
  knowledgeSourceFile:{findMany:()=>source},knowledgeImportTask:{findMany:({where})=>tasks.filter(t=>t.safetyLevel===where.safetyLevel)},
  auditLog:{createMany:({data})=>audit.push(data)}
 };
 const library=createTrialLibrary({authorize:(_,actor)=>{if(!state.allowed)throw Error('forbidden');return actor;},
  assess:v=>({level:v.includes('blocked')?'blocked':'allow',codes:[]}),
  ingestion:{prepareDraftIndex:d=>d,publishDocIndex:(_,d)=>assert(!d.reviewed&&d.status==='draft')}});
 const run=createTrialAppraisal({library,transaction:(u,fn)=>fn(tx),snapshot:()=>({
  version:ref.version,sources:[state.paper],review:{trialEvidence:!state.frozen,frozen:state.frozen,rows:[{id:'W1',profile:!state.frozen}]}})});
 return {run:(input,actor=user)=>run(actor,ref,input),base,docs,state,audit,source,tasks,versions};
}
test('save/reopen/replay/compare and frozen review never change prior messages',async()=>{
 const {run,state,docs,audit}=setup();
 const a=await run(save);assert.equal(a.records[0].overall,'低风险');
 assert.deepEqual(await run(save),a);assert.equal(docs.length,1);
 assert.equal(audit[1].meta.action,'replay');assert(!JSON.stringify(audit).includes('私人核对依据'));
 state.frozen=true;assert.deepEqual(await run(read),a);await assert.rejects(run(save));
});
test('reject forged properties, wrong article, raw payload, unsafe and incomplete ratings',async()=>{
 const {run,docs}=setup();
 for(const patch of [{overall:'低风险'},{pmid:'4321'},{domains:[]},{raw:'PDF'},{combined:'blocked'}])
  await assert.rejects(run({...save,record:{...original,...patch}}));
 assert.equal(docs.length,0);
 const copy=structuredClone(save);copy.record.domains[0].review.reason='';
 assert.equal((await run(copy)).records[0].overall,'待核实');
});
test('scope, revocation, title, document revisions and trash fail closed',async()=>{
 const {run,base,state,docs}=setup();await run(save);
 for(const k of Object.keys(user))assert.equal((await run(read,{...user,[k]:'other'})).records.length,0);
 base.visibility='tenant';assert.equal((await run(read)).records.length,0);base.visibility='private';
 state.allowed=false;await assert.rejects(run(read));state.allowed=true;
 state.paper={...paper,title:'Something else'};assert.deepEqual((await run(read)).invalid,['12345']);state.paper=paper;
 docs[0].version++;assert.equal((await run(read)).records.length,0);
 docs[0].trashedAt=new Date();assert.deepEqual((await run(read)).invalid,[]);
});
test('distinct outcomes coexist, stale update or replacing the PDF cannot overwrite',async()=>{
 const {run,docs,versions}=setup();const [{revision}]=(await run(save)).records;
 const other=structuredClone(save);other.record.target.time='基线';await run(other);
 await assert.rejects(run({...save,record:{...original,hash:'f'.repeat(64)}}));
 const edit=structuredClone(save);edit.record.target.result='表 4';await assert.rejects(run(edit));
 await run({...edit,revision});assert.equal(docs.length,2);assert.equal(versions.length,1);
 await assert.rejects(run({...save,revision}));assert.equal((await run(read)).records[0].target.result,'表 4');
});
test('same private original must remain imported, safe, current and visible',async()=>{
 const {run,source,tasks}=setup();
 const doc={tenantId:'t',studyGroupId:'g',id:'doc',kbId:'kb',version:1,contentMd:'sample',safetyLevel:'allow',status:'draft'};
 source.push({id:'file',kbId:'kb',sha256:original.hash,doc});
 tasks.push({sourceFileId:'file',docId:'doc',kbId:'kb',safetyLevel:'allow'});
 assert.equal((await run(save)).records[0].linked,true);
 doc.contentMd='altered';assert.equal((await run(read)).records.length,0);doc.contentMd='sample';
 tasks[0].safetyLevel='blocked';assert.equal((await run(read)).records.length,0);source.pop();
 assert.equal((await run(read)).records.length,0);
});
test('pinned knowledge service accepts draft with no remote embedding',async()=>{
 const {load}=runtimeDependencies();
 const ingestion=new (load('knowledge/ingestion.service','IngestionService'))({},disabledEmbeddings());
 const {run,docs}=setup();await run(save);
 assert.equal(load('knowledge/knowledge-content-boundary','assessKnowledgeContent')(docs[0].contentMd).level,'allow');
 const prepared=await ingestion.prepareDraftIndex(docs[0]);assert.equal(prepared.vectors,null);assert(prepared.chunks.length);
});
