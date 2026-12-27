import {assetDigest} from '../../scripts/research-assets-registration-contract.mjs';
import {effectiveAssetRelease} from '../../scripts/research-assets-catalog-contract.mjs';
import {loadCatalogRecords,visibleCatalogAsset} from '../../scripts/local-research-assets-catalog-read.mjs';
import {authorizeBusinessAssetStudy} from './business-access.mjs';
import {fragmentReport} from './report-ai-search.mjs';
import {assertCurrentReportAsset} from './report-source-service.mjs';

const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x);
const positive=x=>Number.isSafeInteger(x)&&x>0;
const only=(a,id)=>Array.isArray(a)&&a.length===1&&a[0]===id;
const exact=(x,keys)=>!!x&&Object.keys(x).sort().join(',')===keys;
const denied=()=>{throw Object.assign(Error('PRIVATE_CITATION_UNAVAILABLE'),{status:409});};

// A working copy, self-review, broader sharing or an expired release cannot
// authorize bringing a quotation into a different private draft.
export function privateReportPolicy(record,p,version,now){
 const r=record?.registry;
 if(!r||r.kind!=='publication'||r.ownerAccountId!==p.accountId||r.workingState!=='approved'||r.approvedVersionNo!==version||r.workingVersionNo!==version)return null;
 const fixed=visibleCatalogAsset(record,p,now,version);
 if(!fixed?.view.bodyAllowed||!fixed.view.citeAllowed)return null;
 const {policy}=fixed,source=policy.sourceBindings?.[0];
 if(policy.sourceValid!==true||policy.sourceKind!=='artifact'||policy.sourceBindings.length!==1||source?.kind!=='artifact'||!source.id?.startsWith('rh-formal-report-')||source.version!==1||source.contentHash!==policy.contentHash||!only(policy.discoveryRecipientCeiling,p.accountId))return null;
 const events=record.events.filter(e=>e.version===version);
 const reviewed=events.findLast(e=>e.type==='reviewed'),publication=events.findLast(e=>e.type==='released');
 const active=effectiveAssetRelease(events,version,now);
 if(!active.active||!only(active.recipients,p.accountId)||!id(reviewed?.actorAccountId)||reviewed.actorAccountId===p.accountId||
   !positive(reviewed.revision)||!positive(publication?.revision)||publication.revision<=reviewed.revision||!only(publication.discoveryRecipients,p.accountId))return null;
 return {policy,source,expiresAt:active.expiresAt,reviewRevision:reviewed.revision,releaseRevision:publication.revision};
}

const setScope=(tx,s)=>tx.$executeRawUnsafe("SELECT set_config('app.study_group_id',$1,true),set_config('app.research_project_id',$2,true),set_config('app.account_id',$3,true),set_config('app.auth_version',$4,true)",s.studyGroupId,s.researchProjectId,s.accountId,s.authVersion);
export function createPrivatePlanReader({assertSources,readSource,authorize=authorizeBusinessAssetStudy,records=loadCatalogRecords,now=Date.now}){
 return async function read(tx,user,targetId,input){
  const {studyGroupId,researchProjectId,assetId,version,fragmentId}=input??{};
  if(!id(targetId)||!id(studyGroupId)||!id(researchProjectId)||researchProjectId===user.researchProjectId||!id(user.accountId)||!id(user.tenantId))denied();
  const scope={tenantId:user.tenantId,studyGroupId,researchProjectId};
  const [prior]=await tx.$queryRawUnsafe(`SELECT coalesce(current_setting('app.study_group_id',true),'') AS "studyGroupId",coalesce(current_setting('app.research_project_id',true),'') AS "researchProjectId",coalesce(current_setting('app.account_id',true),'') AS "accountId",coalesce(current_setting('app.auth_version',true),'') AS "authVersion"`);
  try{
   await setScope(tx,{...scope,accountId:user.accountId,authVersion:String(user.authVersion)});
   const p=await authorize({tx,user,scope,permission:'artifact.read'});
   const summary=exact(input,'researchProjectId,studyGroupId');
   if(!summary&&(!id(assetId)||!assetId.startsWith('rhab-')||!positive(version)))denied();
   const rows=await records(tx,p,assertSources,{family:'business',...(!summary?{assetId}:{})});
   if(summary){
    const options=rows.flatMap(r=>{
     const v=r.registry.workingVersionNo,current=privateReportPolicy(r,p,v,now());
     return current?[{assetId:r.registry.assetId,version:v,title:current.policy.metadata.title,expiresAt:current.expiresAt}]:[];
    });
    return {options};
   }
   const record=rows.find(r=>r.registry.assetId===assetId);
   const policyInfo=privateReportPolicy(record,p,version,now());
   if(!policyInfo)denied();
   const {policy,source,expiresAt,reviewRevision,releaseRevision}=policyInfo;
   const bindings=await tx.$queryRawUnsafe('SELECT id FROM rh_research.study_binding WHERE tenant_id=$1 AND study_group_id=$2 AND execution_project_id=$3',p.tenantId,studyGroupId,researchProjectId);
   if(bindings.length!==1||!id(bindings[0].id))denied();
   const studyId=bindings[0].id,reportId=source.id;
   const native=await readSource(tx,p,{studyId,reportId});
   await assertCurrentReportAsset(tx,p,assetId,record.registry,policy,native.target);
   const parts=fragmentReport(native.value.version.contentMd,policy.contentHash);
   if(!privateReportPolicy(record,p,version,now()))denied();
   const meta={studyGroupId,researchProjectId,assetId,version,studyId,reportId,reportVersion:source.version,expiresAt};
   const header={...meta,title:policy.metadata.title,projectName:p.projectName,purpose:policy.metadata.purpose,limitations:policy.metadata.limitations};
   if(exact(input,'assetId,researchProjectId,studyGroupId,version'))return {...header,parts:parts.map(({id,headingPath,startLine,endLine})=>({id,headingPath,startLine,endLine}))};
   if(!id(fragmentId)||!exact(input,'assetId,fragmentId,researchProjectId,studyGroupId,version'))denied();
   const part=parts.find(x=>x.id===fragmentId);
   if(!part)denied();
   const {quoteHash,startLine,endLine}=part;
   const reference={...meta,reviewRevision,releaseRevision,contentHash:policy.contentHash,policyHash:policy.policyHash,fragmentId,quoteHash,startLine,endLine};
   const proof=assetDigest({targetId,tenantId:user.tenantId,targetProjectId:user.researchProjectId,actor:user.accountId,reference});
   return {reference,preview:{...header,proof,startLine,endLine,headingPath:part.headingPath,quote:part.text}};
  }finally{await setScope(tx,prior);}
 };
}
