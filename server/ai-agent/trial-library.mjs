import {randomUUID} from 'node:crypto';
import {digest} from './research-index-http.mjs';
import {riskLabels,summarizeRisk} from './trial-risk.mjs';

const prefix='trial-note-v1:';
const hash=value=>digest(JSON.stringify(value));
function requireThat(ok,status=400){
 if(!ok)throw Object.assign(Error('TRIAL_LIBRARY_CHECK'),{status,code:'TRIAL_LIBRARY_CHECK'});
}
function exact(obj,keys){
 requireThat(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k)));
}
const fields={population:'研究人群',intervention:'干预',comparator:'对照',outcomes:'结局指标',limitations:'局限'};
const domains={randomization:'随机过程',deviations:'偏离预定干预',missing:'缺失结局',measurement:'结局测量',reporting:'选择性报告'};
const target={design:'试验设计',effect:'效应目标',comparison:'比较组',outcome:'结局或量表',time:'评价时点',result:'结果出处或摘记'};
function clean(value,max=180){
 requireThat(typeof value==='string'&&value.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value));
 const v=value.replace(/\s+/g,' ').trim();
 requireThat(v!=='—');return v;
}
function normalize(record){
 exact(record,['pmid','hash','target','fields','domains','combined']);
 requireThat(typeof record.pmid==='string'&&/^[1-9]\d{0,8}$/.test(record.pmid)&&typeof record.hash==='string'&&/^[a-f0-9]{64}$/.test(record.hash));
 exact(record.target,Object.keys(target));
 const t=Object.fromEntries(Object.keys(target).map(k=>[k,clean(record.target[k],k==='result'?800:180)]));
 requireThat(Object.values(t).every(Boolean)&&['个体随机平行组','交叉试验','整群随机'].includes(t.design)&&['按随机分配','按实际依从'].includes(t.effect));
 function rows(items,labels,review){
  requireThat(Array.isArray(items)&&items.length===5);
  return Object.entries(labels).map(([key,label])=>{
   const item=items.find(x=>x?.key===key);
   exact(item,['key','location',review?'review':'note']);
   const location=clean(item.location,36);
   requireThat(!location||/^PDF 第 \d{1,3}(?:–\d{1,3})? 页$/.test(location));
   const base={key,label,location};
   if(!review)return {...base,note:clean(item.note,650)};
   exact(item.review,['grade','basis','reason']);
   const {grade,basis,reason}=item.review;
   requireThat(riskLabels.includes(grade));
   return {...base,review:{grade,basis:clean(basis,250),reason:clean(reason,1000)}};
  });
 }
 const ds=rows(record.domains,domains,true),combined=clean(record.combined,600);
 const overall=t.design==='个体随机平行组'?summarizeRisk(ds,Object.fromEntries(ds.map(d=>[d.key,d.review])),combined):riskLabels[0];
 return {pmid:record.pmid,hash:record.hash,target:t,fields:rows(record.fields,fields,false),domains:ds,combined,overall};
}

// A single readable Markdown document is canonical. Only an unchanged native
// version with the original binding can be projected back into a conversation.
function markdown(paper,r){
 const entries=[['文献',clean(paper.title,2000)],['PMID',r.pmid],['DOI',paper.doi||''],
  ...Object.entries(target).map(([key,label])=>[label,r.target[key]]),
  ...r.fields.flatMap(f=>[[f.label+'出处',f.location],[f.label+'摘记',f.note]]),
  ...r.domains.flatMap(d=>[[d.label,d.review.grade],['定位',d.location],['依据出处',d.review.basis],['理由',d.review.reason]]),
  ['合并判断理由',r.combined],['辅助初评',r.overall],['原件指纹',r.hash]];
 return ['个人全文核对记录 · 待独立复核','',...entries.map(([k,v])=>'- '+k+'：'+(v||'—'))].join('\n');
}
function parse(contentMd){
 const lines=contentMd.split('\n').slice(2);
 const next=()=>{const line=lines.shift(),v=line.slice(line.indexOf('：')+1);return v==='—'?'':v;};
 next();const pmid=next();next();
 const t=Object.fromEntries(Object.keys(target).map(k=>[k,next()]));
 const fs=Object.keys(fields).map(key=>({key,location:next(),note:next()}));
 const ds=Object.keys(domains).map(key=>{const grade=next();return {key,location:next(),review:{grade,basis:next(),reason:next()}};});
 const combined=next();next();
 return normalize({pmid,hash:next(),target:t,fields:fs,domains:ds,combined});
}

const paperKey=(paper)=>prefix+paper.pmid+':';
const seal=(doc,paper,source)=>paperKey(paper)+source+':'+hash([doc.id,doc.kbId,doc.version,doc.title,doc.contentMd,paper.title,paper.doi||'']);
const resultKey=r=>hash([r.pmid,r.target.design,r.target.effect,r.target.comparison,r.target.outcome,r.target.time]);

async function linkedOriginals(tx,scope,ids,hashes){
 const links=new Map();
 if(!ids.length||!hashes.length)return links;
 const sources=await tx.knowledgeSourceFile.findMany({where:{...scope,kbId:{in:ids},sha256:{in:hashes}},include:{doc:true}});
 if(!sources.length)return links;
 const tasks=await tx.knowledgeImportTask.findMany({where:{...scope,kbId:{in:ids},sourceFileId:{in:sources.map(s=>s.id)},status:'complete',safetyLevel:'allow'}});
 for(const s of sources){
  const d=s.doc;
  if(!links.has(s.sha256))links.set(s.sha256,[]);
  if(!d||d.trashedAt||d.tenantId!==scope.tenantId||d.studyGroupId!==scope.studyGroupId||d.kbId!==s.kbId||
     !['draft','published'].includes(d.status)||d.safetyLevel!=='allow'||!tasks.some(t=>t.sourceFileId===s.id&&t.kbId===s.kbId&&t.docId===d.id))continue;
  links.get(s.sha256).push({kbId:s.kbId,proof:hash([s.id,s.sha256,d.id,d.version,d.contentMd])});
 }
 return links;
}

export function createTrialLibrary({authorize,privateBase,assess,ingestion}){
 return async(tx,user,ref,input,papers)=>{
  const saving=input.library==='save';
  requireThat(saving||input.library==='read');
  exact(input,saving?['library','record',...('revision' in input?['revision']:[])]:['library']);
  const entry=saving?normalize(input.record):null;
  if(saving)requireThat(papers.some(p=>p.pmid===entry.pmid),409);
  const actor=await authorize(tx,user,ref.sessionId);
  const {tenantId,studyGroupId,researchProjectId,accountId}=actor;
  const scope={tenantId,studyGroupId,createdBy:accountId};
  const where={tenantId,studyGroupId,researchProjectId,ownerAccountId:accountId,visibility:'private'};
  const bases=await tx.knowledgeBase.findMany({where,orderBy:[{createdAt:'asc'},{id:'asc'}]});
  const ids=bases.map(b=>b.id);
  const docs=ids.length?await tx.knowledgeDoc.findMany({where:{...scope,kbId:{in:ids},trashedAt:null,
    OR:papers.map(p=>({metadataSource:{startsWith:paperKey(p)}}))},orderBy:{id:'asc'},take:101}):[];
  requireThat(docs.length<=100,409);
  const records=[],invalid=new Set(),parsed=[];
  for(const doc of docs){
   const paper=papers.find(p=>doc.metadataSource.startsWith(paperKey(p)));
   const proof=doc.metadataSource.split(':')[2];
   if(doc.safetyLevel!=='allow'||!['draft','published'].includes(doc.status)||doc.metadataSource!==seal(doc,paper,proof)){
    invalid.add(paper.pmid);continue;
   }
   const r=parse(doc.contentMd);
   requireThat(markdown(paper,r)===doc.contentMd&&r.pmid===paper.pmid,409);
   parsed.push({r,doc,paper,proof});
  }
  const links=await linkedOriginals(tx,scope,ids,[...new Set([...parsed.map(p=>p.r.hash),entry?.hash].filter(Boolean))]);
  function project(r,paper,doc,proof){
   return {...r,title:paper.title,doi:paper.doi||'',kbName:bases.find(b=>b.id===doc.kbId)?.name,linked:proof!=='local',revision:hash(doc.metadataSource)};
  }
  for(const {r,doc,paper,proof} of parsed){
   if(proof!=='local'&&!links.get(r.hash)?.some(l=>l.proof===proof)){invalid.add(paper.pmid);continue;}
   records.push(project(r,paper,doc,proof));
  }
  let action='read';
  if(entry){
   const paper=papers.find(p=>p.pmid===entry.pmid);
   const same=records.find(r=>resultKey(r)===resultKey(entry));
   const source=links.get(entry.hash);
   requireThat(!invalid.has(entry.pmid)&&(!source||source.length>0)&&!records.some(r=>r.pmid===entry.pmid&&r.hash!==entry.hash),409);
   const contentMd=markdown(paper,entry);
   requireThat(markdown(paper,parse(contentMd))===contentMd);
   if(same&&markdown(paper,same)===contentMd)action='replay';
   else{
    requireThat(same?input.revision===same.revision:input.revision===undefined&&docs.length<100,409);
    const prior=same&&parsed.find(p=>hash(p.doc.metadataSource)===same.revision);
    if(prior)requireThat(prior.doc.status==='draft'&&!prior.doc.reviewed,409);
    const base=prior?bases.find(b=>b.id===prior.doc.kbId):source?bases.find(b=>b.id===source[0].kbId):bases[0]??await privateBase(tx,actor);
    if(!bases.includes(base))bases.push(base);
    requireThat(Object.entries(where).every(([k,v])=>v===base[k]),403);
    const proof=prior?.proof??source?.[0]?.proof??'local';
    const title='全文初评 · '+entry.pmid+' · '+entry.target.outcome.slice(0,36)+' · '+entry.target.time.slice(0,24);
    const safety=assess(title+'\n'+contentMd);
    requireThat(safety.level==='allow',422);
    const doc={...scope,kbId:base.id,id:prior?.doc.id??'rh-trial-'+randomUUID(),version:(prior?.doc.version??0)+1,
      contentMd,title,updatedAt:new Date(),updatedBy:accountId,trashedAt:null,reviewed:false,status:'draft',safetyLevel:'allow',safetyCodes:safety.codes};
    doc.metadataSource=seal(doc,paper,proof);
    const prepared=await ingestion.prepareDraftIndex(doc);
    if(prior){
     const old=prior.doc;
     await tx.knowledgeDocVersion.create({data:{tenantId,studyGroupId,docId:old.id,version:old.version,contentMd:old.contentMd,title:old.title,editedBy:accountId}});
     const {count}=await tx.knowledgeDoc.updateMany({where:{id:old.id,version:old.version,trashedAt:null,reviewed:false,status:'draft',metadataSource:old.metadataSource},
       data:{contentMd,version:doc.version,updatedAt:doc.updatedAt,updatedBy:accountId,metadataSource:doc.metadataSource}});
     requireThat(count===1,409);
     records.splice(records.indexOf(same),1);action='update';
    }else{
     await tx.knowledgeDoc.create({data:doc});action='create';
    }
    await ingestion.publishDocIndex(tx,prepared);
    records.push(project(entry,paper,doc,proof));
   }
  }
  await tx.auditLog.createMany({data:{tenantId,studyGroupId,researchProjectId,accountId,action:'hub.review.personal',target:hash(ref),
   meta:{action,versions:records.map(r=>r.revision),invalid:invalid.size}}});
  return {records,invalid:[...invalid],version:ref.version};
 };
}
