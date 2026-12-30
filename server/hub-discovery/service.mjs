import {fail,kindOf,validId,queryInput,payloadInput,authorizationInput,draftAuthorization,sourcesValid,publicItem,adminItem} from './contract.mjs';
import * as repository from './repository.mjs';
export function createDiscoveryService({tenantId,transact,repo=repository,now=()=>new Date()}){
 const notFound=()=>fail(404,'DISCOVERY_NOT_FOUND','该内容不存在或当前不可查看。');
 const run=(hubKey,user,options,operation)=>{if(!/^[a-z0-9-]{1,64}$/.test(hubKey??''))notFound();const s={tenantId,hubKey};return transact(async tx=>{await repo.scope(tx,{...s,user,...options});await repo.installed(tx);return operation(tx,s);});};
 const visible=async(tx,s,row,date)=>{if(!row||row.publication_status!=='published'||row.authorization_ref?.confirmed!==true||!sourcesValid(row.payload,date))return false;if(row.kind==='related-studies'){try{await repo.assertStudy(tx,s,row.study_id);}catch(e){if(e.code==='DISCOVERY_STUDY_NOT_AUTHORIZED')return false;throw e;}}return true;};
 return Object.freeze({
  studyOptions(hubKey,query={},user){
   if(Object.keys(query).some(k=>k!=='q'))fail(400,'DISCOVERY_QUERY_INVALID','请核对研究检索条件。');
   const {q}=queryInput(query,'related-studies');
   return run(hubKey,user,{admin:true},(tx,s)=>repo.studyOptions(tx,s,user,q));
  },
  list(hubKey,kind,query,user=null,{admin=false}={}){kindOf(kind);const q=queryInput(query,kind);if(q.followed&&!user)fail(401,'DISCOVERY_LOGIN_REQUIRED','查看关注内容请先登录。');return run(hubKey,user,{admin},async(tx,s)=>{const date=now(),followed=await repo.follows(tx,s,user),all=await repo.rows(tx,s,kind,{admin}),items=[];for(const row of all){if(!admin&&!await visible(tx,s,row,date))continue;if(q.q&&!JSON.stringify(row.payload).toLocaleLowerCase().includes(q.q.toLocaleLowerCase()))continue;if(q.followed&&!followed.has(row.id))continue;items.push(admin?adminItem(row):publicItem(row,user?followed.has(row.id):null));}return{items:items.slice((q.page-1)*q.pageSize,q.page*q.pageSize),total:items.length,page:q.page,pageSize:q.pageSize,calculatedAt:date.toISOString(),capabilities:{manage:user?await repo.canManage(tx,s,user):false}};});},
  detail(hubKey,kind,id,user=null,{admin=false}={}){kindOf(kind);if(!validId(id))notFound();return run(hubKey,user,{admin},async(tx,s)=>{const row=await repo.one(tx,s,kind,id);if(!row||!admin&&!await visible(tx,s,row,now()))notFound();const f=admin?null:await repo.follows(tx,s,user);return{item:admin?adminItem(row):publicItem(row,user?f.has(id):null)};});},
  follow(hubKey,id,user,body){if(!validId(id)||!body||Object.keys(body).join(',')!=='followed'||typeof body.followed!=='boolean')fail(400,'DISCOVERY_FOLLOW_INVALID','关注状态无效。');return run(hubKey,user,{write:true},async(tx,s)=>{await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${s.tenantId+':'+s.hubKey+':opportunities:'+id},0))`;const row=await repo.one(tx,s,'opportunities',id);if(!await visible(tx,s,row,now()))notFound();await repo.setFollow(tx,s,user,id,body.followed);await repo.audit(tx,s,user,'opportunities',id,'follow',String(body.followed),row);return{followed:body.followed};});},
  mutate(hubKey,kind,id,user,body){kindOf(kind);if(!validId(id)||!body||Object.keys(body).some(k=>!['expectedVersion','action','payload','reason','studyId','authorizationRef'].includes(k))||!Number.isSafeInteger(body.expectedVersion)||body.expectedVersion<0||!['save','publish','withdraw'].includes(body.action)||typeof (body.reason??'')!=='string'||(body.reason??'').length>2000)fail(400,'DISCOVERY_MUTATION_INVALID','保存参数无效，请重新核对。');return run(hubKey,user,{admin:true,write:true},async(tx,s)=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${s.tenantId+':'+s.hubKey+':'+kind+':'+id},0))`;
   const old=await repo.one(tx,s,kind,id,{lock:true});if((old?.version??0)!==body.expectedVersion)fail(409,'DISCOVERY_VERSION_CONFLICT','内容已变化，请重新读取后核对。');if(!old&&body.action==='withdraw')notFound();
   const payload=body.action==='withdraw'?old.payload:payloadInput(kind,body.payload);const date=now(),auth=body.action==='publish'?authorizationInput(body.authorizationRef):body.action==='save'?draftAuthorization(body.authorizationRef??old?.authorization_ref):old?.authorization_ref??null;const studyId=kind==='related-studies'?(body.studyId??old?.study_id??null):null;
   if(body.action==='publish'){if(!sourcesValid(payload,date))fail(400,'DISCOVERY_EVIDENCE_REQUIRED','请补齐当前有效、已核对的来源。');if(kind==='related-studies'){if(!validId(studyId))fail(400,'DISCOVERY_STUDY_REQUIRED','请选择可核对的当前领域研究。');await repo.assertStudy(tx,s,studyId);}}
   if(body.action==='withdraw'&&!(body.reason??'').trim())fail(400,'DISCOVERY_WITHDRAW_REASON_REQUIRED','撤回时请填写原因。');
   const row={id,kind,version:(old?.version??0)+1,publication_status:body.action==='publish'?'published':body.action==='withdraw'?'withdrawn':'draft',payload,study_id:studyId,authorization_ref:auth,updated_at:date};await repo.save(tx,s,kind,id,row);await repo.audit(tx,s,user,kind,id,body.action,body.reason??'',row);return{item:adminItem(row)};
  });},
 });
}
