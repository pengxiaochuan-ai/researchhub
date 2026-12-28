import {assertMediaObject} from '../ai-agent/session-media.mjs';
import {qualityValues,qualityVersion} from '../ai-agent/session-raw-quality.mjs';
import {researchError} from '../research-studies/contract.mjs';
import {declaresOriginal,validOriginal,rawSources} from './required-originals.mjs';

const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x);
const required=visit=>visit.visitPlan?.requirements?.filter(declaresOriginal)??[];
const changed=()=>{throw researchError(409,'VISIT_ORIGINAL_CHANGED','原件或必采要求已变化，请刷新访视后核对。');};

function matchesArchive(f,s,visit){
 const m=f.meta;
 return f.tenantId===s.tenantId&&f.subjectVisitId===visit.id&&f.subjectId===visit.subject.id&&
  f.kind==='raw'&&f.deletedAt===null&&f.status==='needs_review'&&f.storageKey?.trim()&&
  id(f.createdBy)&&id(f.id)&&id(m?.hubMediaIngest?.id)&&id(m.hubMediaIngest.mediaId)&&
  m.source===rawSources[f.modality]&&m.hubMediaIngest.inspection?.classification==='valid'&&
  Number.isSafeInteger(m.size)&&m.size>0&&typeof m.sha256==='string'&&/^[a-f0-9]{64}$/.test(m.sha256)&&
  m.storageVerifiedSha256===m.sha256;
}

function measured(f,committed,events){
 const {hubTechnicalQuality:q,hubMediaIngest:ingest,sha256}=f.meta;
 return q?.state==='measured'&&q.registration===ingest.id&&q.sourceSha256===sha256&&q.version===qualityVersion&&
  Number.isFinite(Date.parse(q.at))&&qualityValues(f.modality,q.values,ingest.inspection)&&
  events.some(e=>e.action==='hub_media_ingest_quality_recorded'&&e.id===q.auditId&&
   e.accountId===f.createdBy&&e.target===ingest.id&&e.meta.sessionId===committed.meta.sessionId);
}

// Project audit entries are accessible to the reviewer. Private AI sessions
// and their per-account ingest table must never be impersonated to read a file.
async function candidates(tx,s,studyId,visit,requirements,lock){
 const modalities=requirements.map(q=>q.config.modality);
 if(lock)await tx.$queryRaw`SELECT id FROM public.modality_file WHERE "tenantId"=${s.tenantId}
   AND "subjectVisitId"=${visit.id} AND "subjectId"=${visit.subject.id} AND kind='raw'
   AND modality=ANY(${modalities}::text[]) AND "deletedAt" IS NULL ORDER BY id LIMIT 501 FOR SHARE`;
 const files=await tx.modalityFile.findMany({where:{
  tenantId:s.tenantId,subjectId:visit.subject.id,subjectVisitId:visit.id,kind:'raw',deletedAt:null,
  modality:{in:modalities},subjectVisit:{...s,acceptanceFixture:false,protocolVersionId:visit.protocolVersionId,
   enrollmentId:visit.enrollmentId,visitPlanId:visit.visitPlan.id}
 },select:{tenantId:true,subjectId:true,subjectVisitId:true,id:true,kind:true,modality:true,status:true,
  storageKey:true,createdBy:true,deletedAt:true,meta:true},orderBy:{id:'asc'},take:501});
 if(files.length>500)throw researchError(409,'VISIT_FILE_SOURCE_LIMIT','访视文件过多，请先整理后重试。');
 // The feature reader resolves both visits in the collector's own account.
 // Compare only identity, never disclose another collector or private session.
 const paired=requirements.filter(q=>q.config.pairRole);
 const owners=new Set();
 if(paired.length){
  const others=await tx.modalityFile.findMany({where:{
   tenantId:s.tenantId,subjectId:visit.subject.id,subjectVisitId:{not:visit.id},kind:'raw',deletedAt:null,
   modality:{in:paired.map(q=>q.config.modality)},meta:{path:['source'],string_starts_with:'hub-session-'},
   subjectVisit:{...s,acceptanceFixture:false,protocolVersionId:visit.protocolVersionId,enrollmentId:visit.enrollmentId,
    visitPlan:{requirements:{some:{kind:'modality_file',required:true,OR:['baseline','followup'].map(role=>({config:{path:['pairRole'],equals:role}}))}}}}
  },select:{createdBy:true},distinct:['createdBy'],take:2});
  for(const row of others)owners.add(row.createdBy);
  for(const f of files)if(f.meta?.source===rawSources[f.modality]&&paired.some(q=>q.config.modality===f.modality))owners.add(f.createdBy);
 }
 const valid=files.filter(f=>matchesArchive(f,s,visit));
 const audit=valid.length?await tx.auditLog.findMany({where:{...s,target:{in:valid.map(f=>f.meta.hubMediaIngest.id)},
  action:{in:['hub_media_ingest_committed','hub_media_ingest_quality_recorded']}},
  select:{id:true,action:true,target:true,accountId:true,meta:true}}):[];
 const events=audit.filter(e=>e.meta?.studyId===studyId&&id(e.meta.sessionId));
 return requirements.map(q=>{
  const rows=files.filter(f=>f.modality===q.config.modality);
  if(!rows.length)return {q,state:'missing'};
  if(q.config.pairRole&&owners.size>1)return {q,state:'collector'};
  if(rows.length>1&&q.config.pairRole)return {q,state:'multiple'};
  for(const f of rows){
   if(!valid.includes(f))continue;
   const entry=events.find(e=>e.action==='hub_media_ingest_committed'&&e.accountId===f.createdBy&&e.target===f.meta.hubMediaIngest.id);
   if(!entry)continue;
   if(q.config.pairRole&&!measured(f,entry,events))return {q,state:'quality'};
   return {q,state:'registered',file:f,sessionId:entry.meta.sessionId};
  }
  return {q,state:'unverified'};
 });
}

async function verifyStorage(check,storage){
 if(!check.file)return check;
 const {file:f,sessionId}=check;
 try{
  assertMediaObject({byte_size:f.meta.size,source_sha256:f.meta.sha256,id:f.meta.hubMediaIngest.mediaId,
   account_id:f.createdBy,session_id:sessionId},await storage.statObject(f.storageKey));
  return {...check,state:'verified'};
 }catch{return {q:check.q,state:'storage'};}
}

function readDelegate(delegate,methods){
 return new Proxy(delegate,{get(target,k){
  if(Object.hasOwn(methods,k))return methods[k];
  const value=Reflect.get(target,k,target);return typeof value==='function'?value.bind(target):value;
 }});
}

// Core resolves files by modality alone. Restrict its existing candidate and
// integrity queries to this visit's verified source, including on re-verification.
// On GET only, let the native reader evaluate its normal permission, consent and
// review gates against the prospective file evidence. GET never writes fulfillment.
function restricted(tx,visit,checks,preview){
 const restrict=method=>args=>{
  const w=args.where,check=checks.find(c=>c.q.config.modality===w?.modality);
  if(!check||w.subjectVisitId!==visit.id)return tx.modalityFile[method](args);
  return tx.modalityFile[method]({...args,where:{AND:[w,{kind:'raw',id:{in:check.file?[check.file.id]:[]}}]}});
 };
 const models={modalityFile:readDelegate(tx.modalityFile,{findFirst:restrict('findFirst'),findMany:restrict('findMany')})};
 if(preview)models.subjectVisit=readDelegate(tx.subjectVisit,{findFirst:async args=>{
  const row=await tx.subjectVisit.findFirst(args);
  if(row?.id!==visit.id||row.status==='completed'||!Array.isArray(row.requirementFulfillments))return row;
  if(row.subjectId!==visit.subject.id||row.protocolVersionId!==visit.protocolVersionId||
     row.enrollmentId!==visit.enrollmentId||row.visitPlanId!==visit.visitPlan.id)changed();
  const other=row.requirementFulfillments.filter(f=>!checks.some(c=>c.q.id===f.visitRequirementId));
  const projected=checks.map(({q,file})=>({visitRequirementId:q.id,status:file?'satisfied':'missing',source:'system',
   evidenceRefs:file?[{type:'modality_file',id:file.id,sha256:file.meta.sha256,modality:file.modality,status:file.status}]:[]}));
  return {...row,requirementFulfillments:[...other,...projected]};
 }});
 return readDelegate(tx,models);
}

export async function visitOriginals(tx,s,studyId,visit,{read,storage,write=false,detail=true}){
 const requirements=required(visit);
 if(!requirements.length)return {tx,visit};
 if(!requirements.every(validOriginal)||new Set(requirements.map(q=>q.config.modality)).size!==requirements.length)changed();
 let checks=await candidates(tx,s,studyId,visit,requirements,write);
 if(detail||write)checks=await Promise.all(checks.map(c=>verifyStorage(c,storage)));
 const ready=checks.every(c=>c.file);
 if(write&&!ready)throw researchError(409,'VISIT_ORIGINAL_REQUIRED','请核对本次访视的必采原件、归档与采集质量后重试。');
 const db=restricted(tx,visit,checks,!write);
 if(write)return {tx:db,visit};
 const value=await read(db);
 if(value.id!==visit.id||value.version!==visit.version||value.visitPlan.id!==visit.visitPlan.id)changed();
 const originals=Object.fromEntries(checks.map(c=>[c.q.id,c.state]));
 return {tx,visit:{...value,originals,capabilities:{...value.capabilities,
  canComplete:ready&&value.capabilities.canComplete,canReverify:ready&&value.capabilities.canReverify}}};
}

export function checkCompletedOriginals(visit){
 if(required(visit).length&&(visit.status!=='completed'||visit.completionIntegrity!=='current'||
  !required(visit).every(q=>visit.originals?.[q.id]==='verified')))changed();
}
