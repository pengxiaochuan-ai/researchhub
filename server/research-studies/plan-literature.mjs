import {hashText} from '../../scripts/knowledge-ai-contract.mjs';
import {planIdentifier} from './plan-origin.mjs';

const marker='rh-plan-excerpt-v1';
const prefix='rh-excerpt-';
const shared=(kb,user)=>kb?.tenantId===user.tenantId&&kb.studyGroupId===user.studyGroupId&&kb.researchProjectId===user.researchProjectId&&kb.visibility==='tenant'&&kb.ownerAccountId===null;

// Only the verified comparison row supplies the excerpt. Never ingest the generated summary,
// the question, any local attachments, or a title/body/URL supplied by the browser.
export function excerptOf(kbId,paper){
 const identifier=planIdentifier(paper),quote=paper?.quote?.trim(),title=paper?.title?.trim();
 if(!identifier||!title||!quote||quote.length>500||/[\r\n]/.test(quote+title))return null;
 let url;try{url=new URL(paper.url);}catch{return null;}
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.port)return null;
 const record=url.hostname==='pubmed.ncbi.nlm.nih.gov'?url.pathname.match(/^\/([1-9]\d{4,9})\/$/):
  url.hostname==='europepmc.org'?url.pathname.match(/^\/article\/([A-Z]{2,6})\/([-a-zA-Z0-9_]{1,90})$/):null;
 if(!record||((record.length===2||record[1]==='MED')&&record.at(-1)!==String(paper.pmid)))return null;
 const label=(identifier.startsWith('10.')?'DOI: ':'PMID: ')+identifier;
 const contentMd=[quote,label,url.href,'公开文献原文摘录，非全文。核对题名、标识与摘录后再审核。'].join('\n\n');
 return {id:prefix+hashText(JSON.stringify([kbId,identifier])),title,quote,identifier,url:url.href,contentMd};
}
const audit=(tx,u,action,doc)=>tx.auditLog.createMany({data:{
 tenantId:u.tenantId,studyGroupId:u.studyGroupId,accountId:u.accountId,action,
 target:JSON.stringify({docId:doc.id,kbId:doc.kbId,version:doc.version,hash:hashText(doc.contentMd)}),
}});

// Keep the native review transition, scope checks, index update and audit transaction.
// The creator must never approve their own submission, even after changing roles.
export function protectExcerptReview(service,ForbiddenException){
 const review=service.reviewDoc;
 service.reviewDoc=function(user,id,reviewed){
  if(typeof id!=='string'||!id.startsWith(prefix))return review.call(this,user,id,reviewed);
  const scoped=Object.create(this);
  scoped.withMutation=(actor,fn)=>this.withMutation(actor,async tx=>{
   const doc=await tx.knowledgeDoc.findUnique({where:{id}});
   if(!doc||doc.tenantId!==actor.tenantId||doc.studyGroupId!==actor.studyGroupId||doc.metadataSource!==marker||
      reviewed&&(!doc.createdBy||doc.createdBy===actor.accountId))throw new ForbiddenException('请由另一位有权管理员核对并审核收录文献。');
   const result=await fn(tx);
   await audit(tx,actor,reviewed?'approve_plan_excerpt':'withdraw_plan_excerpt',doc);
   return result;
  });
  return review.call(scoped,user,id,reviewed);
 };
}

// Call under the native authorization lock, with current KB access checked in this transaction.
export async function inspectExcerpt(tx,user,kb,excerpt,error){
 if(!excerpt||!shared(kb,user))return null;
 const doc=await tx.knowledgeDoc.findUnique({where:{id:excerpt.id}});
 if(!doc)return null;
 const changed=()=>{throw error('PLAN_EXCERPT_CHANGED','同一标识的文献已变化或移入回收站，请联系管理员核对原记录。');};
 if(doc.trashedAt||doc.metadataSource!==marker||doc.kbId!==kb.id||doc.tenantId!==kb.tenantId||doc.studyGroupId!==kb.studyGroupId||
    doc.title!==excerpt.title||doc.contentMd!==excerpt.contentMd||doc.safetyLevel!=='allow')changed();
 if(!doc.reviewed||doc.status!=='published')return {state:'pending'};
 const chunk=await tx.knowledgeChunk.findFirst({where:{docId:doc.id,kbId:kb.id,ord:0,reviewed:true}});
 if(!chunk||chunk.text!==excerpt.quote)changed();
 return {hits:[{via:'keyword',docId:doc.id,docTitle:doc.title,kbId:kb.id,kbName:kb.name,chunkId:chunk.id,snippet:chunk.text,page:chunk.page,section:chunk.section}]};
}

export function excerptPreview(kb,user,excerpt,state){
 return {intake:{state:state??(shared(kb,user)?'available':'choose_shared'),title:excerpt.title,
  identifier:excerpt.identifier,url:excerpt.url,quote:excerpt.quote,kbName:kb.name}};
}

export async function prepareExcerpt(user,kb,excerpt,services,error){
 if(!shared(kb,user))throw error('PLAN_SHARED_REQUIRED','请先选择本研究的共享知识库。',403);
 const safety=services.assess(excerpt.title+'\n\n'+excerpt.contentMd);
 if(safety.level!=='allow')throw error('PLAN_EXCERPT_UNSAFE','摘录需进一步安全核对，请联系管理员。',422);
 const snapshot={id:excerpt.id,tenantId:kb.tenantId,studyGroupId:kb.studyGroupId,kbId:kb.id,contentMd:excerpt.contentMd,
  version:1,updatedAt:new Date(),reviewed:false,status:'draft',safetyLevel:safety.level,safetyCodes:safety.codes,trashedAt:null};
 return services.ingestion.prepareDraftIndex(snapshot);
}

export async function submitExcerpt(tx,user,kb,excerpt,prepared,services,error){
 if(!shared(kb,user))throw error('PLAN_SHARED_REQUIRED','请先选择本研究的共享知识库。',403);
 const existing=await inspectExcerpt(tx,user,kb,excerpt,error);
 if(existing)return {state:existing.hits?'approved':'pending'};
 const snapshot=prepared.doc;
 if(snapshot.id!==excerpt.id||snapshot.kbId!==kb.id||snapshot.contentMd!==excerpt.contentMd||snapshot.reviewed!==false||snapshot.status!=='draft')throw error('PLAN_AGENT_CHANGED','来源已变化，请重新核对。');
 const order=await tx.knowledgeDoc.aggregate({where:{kbId:kb.id,parentId:null,trashedAt:null},_max:{order:true}});
 const doc=await tx.knowledgeDoc.create({data:{...snapshot,title:excerpt.title,literatureTitle:excerpt.title,
  literatureDoi:excerpt.identifier.startsWith('10.')?excerpt.identifier:null,metadataSource:marker,
  order:(order._max.order??-1)+1,createdBy:user.accountId,updatedBy:user.accountId}});
 await services.ingestion.publishDocIndex(tx,prepared);
 await audit(tx,user,'submit_plan_excerpt',doc);
 return {state:'pending'};
}
