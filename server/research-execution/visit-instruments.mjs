import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {getSourceFormProfile} from '../research-capture/source-profiles.mjs';
import {ratingSheets} from '../research-capture/visit-rating-sheets.mjs';
import {visitGad7} from '../research-capture/visit-gad7.mjs';
import {visitCrfs} from '../research-capture/visit-crfs.mjs';
import {visitResults} from '../research-capture/visit-results.mjs';
import {requestHash,researchError} from '../research-studies/contract.mjs';

const instrumentIndex=JSON.parse(readFileSync(new URL('../research-capture/instrument-index.json',import.meta.url),'utf8'));
const profiles=[
 {...getSourceFormProfile('phq9-zh-CN-v1'),category:'电子量表',indexId:'T002',keywords:'抑郁 患者健康问卷 自评'},
 visitGad7,
 {...getSourceFormProfile('fang-2023-table5-v1'),category:'电子量表',keywords:'肝郁气滞 方格 中医辨证 舌脉 他评'},
 ...ratingSheets,...visitResults,...visitCrfs
].map(p=>{
 const {key,category,source,keywords,indexId=null,name,scoring,allowedCaptureModes}=p;
 const visitInstrument={key,category,source,keywords,indexId,staffOnly:!allowedCaptureModes.includes('patient_h5')};
 const schema={...p.schema,visitInstrument};
 const digest=requestHash({name,schema,scoring});
 return {name,schema,scoring,allowedCaptureModes,digest};
});

// The original PHQ and table 5 profiles predate catalogue metadata. Match the
// exact schema and scoring rule; never infer an identity from the name alone.
const legacyProfiles=new Map(profiles.filter(p=>['phq9-zh-CN-v1','fang-2023-table5-v1'].includes(p.schema.visitInstrument.key)).map(p=>{
 const {visitInstrument,...schema}=p.schema;
 return [requestHash([schema,p.scoring]),visitInstrument];
}));
export function instrumentOf(f){
 return f.schema?.visitInstrument??legacyProfiles.get(requestHash([f.schema,f.scoring]));
}
export function sameFixedInstrument(source,target){
 if(!instrumentOf(source)||source.template.name!==target.template.name||source.versionNumber!==target.versionNumber||
  target.template.status!=='active'||!['published','locked'].includes(target.status)||!target.lockedAt)return false;
 const strip=({visitInstrument,...rest})=>rest;
 const a=source.schema,b=target.schema;
 return b&&instrumentOf(source).key===instrumentOf(target)?.key&&
  requestHash([a.visitInstrument&&b.visitInstrument?a:strip(a),source.scoring??null])===
  requestHash([a.visitInstrument&&b.visitInstrument?b:strip(b),target.scoring??null]);
}

const scope=ctx=>({tenantId:ctx.tenantId,studyGroupId:ctx.studyGroupId,researchProjectId:ctx.executionProjectId});
const stale=()=>{throw researchError(409,'VISIT_INSTRUMENT_CHANGED','量表版本或使用范围已变化，请重新核对访视安排。');};
const isBuiltin=id=>typeof id==='string'&&id.startsWith('rhvi_');

// Read-only selectors, tied to one research project AND an immutable definition.
// There is no write or simulated publication when browsing the catalogue.
function selectors(ctx){
 return profiles.map(({digest,...profile})=>{
  const suffix=requestHash({...scope(ctx),digest}).slice(0,40);
  return {...profile,id:'rhvi_'+suffix,templateId:'rhvit_'+suffix,templateKey:'vi_'+digest.slice(0,32),
   versionNumber:1,status:'candidate',simulationOnly:false};
 });
}
function matches(row,item){
 return row.name===item.name&&row.versionNumber===1&&requestHash([row.schema,row.scoring??null])===requestHash([item.schema,item.scoring]);
}

// Read projection only. A scoped, fixed catalogue binding proves identity;
// matching a name, a scoring algorithm or copied metadata alone does not.
export function fixedVisitScaleIds(project,forms){
 const ids=new Set();
 const direct=forms.filter(f=>isBuiltin(f.id));
 if(!direct.length)return ids;
 const ctx={tenantId:project.tenantId,studyGroupId:project.studyGroupId,executionProjectId:project.researchProjectId};
 const catalogue=new Map(selectors(ctx).map(f=>[f.id,f]));
 for(const f of direct){
  const item=catalogue.get(f.id);
  if(!item||f.status!=='locked'||!f.lockedAt||f.templateId!==item.templateId||f.template.key!==item.templateKey||
   !matches({...f,name:f.template.name},item))return null;
  const category=item.schema.visitInstrument.category;
  if(item.scoring&&(category==='电子量表'||category==='原表逐项录入'))ids.add(f.id);
 }
 return ids;
}

export function withVisitInstruments(candidates,ctx){
 if(!ctx.capabilities?.canConfigure)return candidates;
 const forms=candidates.forms.map(f=>{
  const meta=instrumentOf(f);
  return meta&&!f.schema.visitInstrument?{...f,visitInstrument:meta}:f;
 });
 for(const item of selectors(ctx)){
  if(forms.some(f=>f.schema?.visitInstrument?.key===item.schema.visitInstrument.key||f.id===item.id||f.templateKey===item.templateKey||f.visitInstrument?.key===item.schema.visitInstrument.key||matches(f,item)))continue;
  forms.push(item);
 }
 return {...candidates,forms,instrumentIndex};
}

export function checkVisitForms(requirements,forms){
 const seen=new Set();
 for(const q of requirements){
  if(q.kind!=='form_response')continue;
  const form=forms.get(q.config.formVersionId);
  if(!form)continue;
  const meta=instrumentOf(form);
  const key=meta?.indexId??meta?.key??form.id;
  if(seen.has(key))throw researchError(400,'DUPLICATE_VISIT_FORM','同一次访视请只安排一次相同表单。');
  seen.add(key);
  if(form.schema?.visitInstrument&&q.name!==form.name)
   throw researchError(400,'VISIT_FORM_NAME_MISMATCH','请使用所选量表的原名称。');
 }
}

// Caller holds the authorized project's row lock. The version, audit, protocol
// and operation receipt share a transaction; never accept caller-supplied fields.
export async function fixVisitInstruments(tx,user,ctx,ids,requestKey){
 const selection=[...new Set(ids.filter(isBuiltin))];
 if(!selection.length)return;
 if(!ctx.capabilities?.canConfigure||!user.accountId||!ctx.tenantId||ctx.tenantId!==user.tenantId||!ctx.studyGroupId||!ctx.executionProjectId)
  throw researchError(403,'RESEARCH_FORBIDDEN','当前账号无权配置研究。');
 const allowed=new Map(selectors(ctx).map(f=>[f.id,f]));
 const selected=selection.map(id=>allowed.get(id)??stale());
 const where=scope(ctx);
 const existing=await tx.formTemplate.findMany({where:{...where,key:{in:selected.map(f=>f.templateKey)}},include:{versions:true}});
 const createdBy=user.accountId;
 for(const f of selected){
  const old=existing.find(t=>t.key===f.templateKey);
  if(old){
   const version=old.versions.find(v=>v.id===f.id);
   if(old.id!==f.templateId||old.status!=='active'||!version||version.status!=='locked'||!version.lockedAt||
    Object.entries(where).some(([k,v])=>version[k]!==v)||!matches({...version,name:old.name},f))stale();
   continue;
  }
  await tx.formTemplate.create({data:{...where,id:f.templateId,key:f.templateKey,name:f.name,
   description:f.schema.visitInstrument.source.title,status:'active',createdBy}});
  await tx.formVersion.create({data:{...where,id:f.id,templateId:f.templateId,versionNumber:f.versionNumber,
   schema:f.schema,...(f.scoring?{scoring:f.scoring}:{}),lockedAt:new Date(),status:'locked',createdBy}});
  await tx.auditLog.createMany({data:{...where,id:'rh-audit-'+randomUUID(),accountId:createdBy,
   action:'researchhub.protocol.form.fix',target:f.id,meta:{requestKey,instrument:f.schema.visitInstrument.key,version:f.versionNumber,sourceSha256:f.schema.visitInstrument.source.sha256}}});
 }
}
