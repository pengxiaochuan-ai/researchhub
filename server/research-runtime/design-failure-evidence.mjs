import {createCipheriv,createDecipheriv,createHash,randomUUID,randomBytes} from 'node:crypto';
import {readFileSync,openSync,fstatSync,closeSync,constants} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
const action='hub.research-design.rejected-output',MAX=256*1024,TTL=24*3600000;
const hash=b=>createHash('sha256').update(b).digest('hex');
const fail=code=>{throw Object.assign(Error(code),{code,status:409});};
function key(path){const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{const s=fstatSync(fd);if(!s.isFile()||(s.mode&0o077)||s.size!==32)fail('HUB_DIAGNOSTIC_KEY_UNAVAILABLE');return readFileSync(fd);}finally{closeSync(fd);}}
function scope(u,sid,jid){if(![u?.tenantId,u?.accountId,u?.studyGroupId,u?.researchProjectId,sid,jid].every(s=>typeof s==='string'&&/^[\w-]{1,160}$/.test(s)))fail('HUB_DIAGNOSTIC_SCOPE_INVALID');return{tenantId:u.tenantId,accountId:u.accountId,studyGroupId:u.studyGroupId,researchProjectId:u.researchProjectId,sessionId:sid,jobId:jid};}
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const aad=m=>Buffer.from(JSON.stringify(canonical(m)));
function objectBinding(m,u){if(!/^[a-f0-9-]{36}$/.test(m.id??'')||m.objectKey!==u.tenantId+'/diagnostics/research-design/'+m.id+'.bin')fail('HUB_DIAGNOSTIC_SCOPE_INVALID');}
function decode(m,bytes,keyPath){
 if(!Buffer.isBuffer(bytes)||bytes.length<28||hash(bytes)!==m.cipherHash)fail('HUB_DIAGNOSTIC_TAMPERED');const {cipherHash,...associated}=m;
 try{const dec=createDecipheriv('aes-256-gcm',key(keyPath),bytes.subarray(0,12));dec.setAAD(aad(associated));dec.setAuthTag(bytes.subarray(-16));return JSON.parse(Buffer.concat([dec.update(bytes.subarray(12,-16)),dec.final()]).toString('utf8'));}catch{fail('HUB_DIAGNOSTIC_TAMPERED');}
}
export function createDesignFailureEvidence({storage,transaction,keyPath,now=()=>new Date(),timeoutMs=3000}){
 async function bounded(promise){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(Error('HUB_DIAGNOSTIC_STORAGE_TIMEOUT'),{code:'HUB_DIAGNOSTIC_STORAGE_TIMEOUT',status:503})),timeoutMs);})]);}finally{clearTimeout(timer);}}
 async function index(tx,u,sid,jid){return tx.auditLog.findFirst({where:{tenantId:u.tenantId,accountId:u.accountId,action,meta:{path:['binding','jobId'],equals:jid}},orderBy:{createdAt:'desc'}});}
 return{
  async capture({user,sessionId,jobId,attemptId,data,check}){
   const plain=Buffer.from(JSON.stringify(data));if(plain.length>MAX)fail('HUB_DIAGNOSTIC_TOO_LARGE');
   const rejection=/^HUB_DESIGN_OUTPUT_INVALID:(json|schema|field|format|quantity|assertion|method|source):([A-Za-z0-9.]+):([a-f0-9]{64})$/.exec(data.error??'');if(!rejection||!/^(?:root|summary|options\.[0-4](?:\.(?:fit|bias|controls|limits|methodIds))?|examples\.[0-9]{1,3}|missing\.[0-7])$/.test(rejection[2])||typeof data.raw!=='string'||hash(Buffer.from(data.raw))!==rejection[3])fail('HUB_DIAGNOSTIC_INPUT_INVALID');
   const binding=scope(user,sessionId,jobId);
   const id=randomUUID(),objectKey=binding.tenantId+'/diagnostics/research-design/'+id+'.bin',createdAt=now().toISOString(),expiresAt=new Date(Date.parse(createdAt)+TTL).toISOString();
   const meta={schema:'hub-design-failure.v1',rejection:{reason:rejection[1],path:rejection[2]},id,objectKey,binding,attemptId,createdAt,expiresAt,outputHash:hash(Buffer.from(data.raw)),markerHash:hash(aad(data.marker)),sourceHash:hash(aad(data.sources))};
   const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(keyPath),iv);cipher.setAAD(aad(meta));const encrypted=Buffer.concat([iv,cipher.update(plain),cipher.final(),cipher.getAuthTag()]);meta.cipherHash=hash(encrypted);
   const upload=Promise.resolve().then(()=>storage.put(objectKey,encrypted,'application/octet-stream'));
   try{await bounded(upload);}catch(e){void upload.then(()=>storage.remove(objectKey)).catch(()=>{});throw e;}
   try{return await transaction(async tx=>{await check(tx);await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtextextended($1,0))','hub-design-failure:'+jobId);if(await index(tx,user,sessionId,jobId))fail('HUB_DIAGNOSTIC_ALREADY_CAPTURED');await tx.auditLog.create({data:{tenantId:user.tenantId,accountId:user.accountId,action,studyGroupId:user.studyGroupId,researchProjectId:user.researchProjectId,target:jobId,meta}});return{id,outputHash:meta.outputHash,expiresAt};});}
   catch(e){await bounded(storage.remove(objectKey)).catch(()=>{});throw e;}
  },
  async read({user,sessionId,jobId,check}){
   const expected=scope(user,sessionId,jobId);
   return transaction(async tx=>{const row=await index(tx,user,sessionId,jobId),m=row?.meta;if(!m||m.schema!=='hub-design-failure.v1')fail('HUB_DIAGNOSTIC_NOT_CAPTURED');if(!isDeepStrictEqual(m.binding,expected))fail('HUB_DIAGNOSTIC_SCOPE_INVALID');
    objectBinding(m,user);await check(tx,m,null);if(!Number.isFinite(Date.parse(m.expiresAt))||Date.parse(m.expiresAt)-Date.parse(m.createdAt)!==TTL||now().getTime()>=Date.parse(m.expiresAt))fail('HUB_DIAGNOSTIC_EXPIRED');
    const data=decode(m,await bounded(storage.getBuffer(m.objectKey,MAX+28)),keyPath);
    if(hash(Buffer.from(data.raw))!==m.outputHash||hash(aad(data.marker))!==m.markerHash||hash(aad(data.sources))!==m.sourceHash)fail('HUB_DIAGNOSTIC_TAMPERED');const question=await check(tx,m,data);return{meta:m,data,question};
   });
  },
  async purge({user,sessionId,jobId,check}){scope(user,sessionId,jobId);return transaction(async tx=>{const row=await index(tx,user,sessionId,jobId),m=row?.meta;if(!m)fail('HUB_DIAGNOSTIC_NOT_CAPTURED');objectBinding(m,user);if(!isDeepStrictEqual(m.binding,scope(user,sessionId,jobId)))fail('HUB_DIAGNOSTIC_SCOPE_INVALID');await check(tx,m,null);if(!Number.isFinite(Date.parse(m.expiresAt))||Date.parse(m.expiresAt)-Date.parse(m.createdAt)!==TTL)fail('HUB_DIAGNOSTIC_TAMPERED');if(now().getTime()<Date.parse(m.expiresAt))fail('HUB_DIAGNOSTIC_NOT_EXPIRED');decode(m,await bounded(storage.getBuffer(m.objectKey,MAX+28)),keyPath);await bounded(storage.remove(m.objectKey));await tx.auditLog.create({data:{tenantId:user.tenantId,accountId:user.accountId,action:'hub.research-design.evidence-purged',studyGroupId:user.studyGroupId,researchProjectId:user.researchProjectId,target:jobId,meta:{id:m.id,objectKey:m.objectKey,cipherHash:m.cipherHash}}});return{removed:true,id:m.id};});}
 };
}
export function replayDesignFailure(data,accept,{includeField=false,question}={}){
 const original=/^HUB_DESIGN_OUTPUT_INVALID:([a-z]+):([\w.]+):([a-f0-9]{64})$/.exec(data.error);if(!original||hash(Buffer.from(data.raw))!==original[3])fail('HUB_DIAGNOSTIC_TAMPERED');let result;try{accept(data.raw,data.examples,question);result={accepted:true};}catch(e){const m=/^HUB_DESIGN_OUTPUT_INVALID:([a-z]+):([\w.]+):([a-f0-9]{64})$/.exec(e.message);if(!m)throw e;result={accepted:false,reason:m[1],path:m[2]};}
 let value;try{value=original[2].split('.').reduce((v,k)=>v?.[k],JSON.parse(data.raw));}catch{}const text=original[2]==='root'?data.raw:typeof value==='string'?value:value===undefined?undefined:JSON.stringify(value);
 return{schema:'hub-design-replay.v1',original:{reason:original[1],path:original[2]},replay:result,outputHash:original[3],fieldHash:text?hash(Buffer.from(text)):null,fieldBytes:text?Buffer.byteLength(text):0,...includeField&&text?{unvalidatedRejectedField:text}: {},modelCalls:0,enqueuedTasks:0,taskStateChanged:false};
}
