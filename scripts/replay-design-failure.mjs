// Free diagnostic client: only the existing local Hub, never a model or queue.
import{readFileSync,lstatSync,openSync,writeFileSync,closeSync,constants}from'node:fs';import{dirname,resolve}from'node:path';
const fixedRecord=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
const pathValid=v=>typeof v==='string'&&/^(?:root|summary|options\.[0-4](?:\.(?:fit|bias|controls|limits|methodIds))?|examples\.[0-9]{1,3}|missing\.[0-7])$/.test(v);
const reasonValid=v=>['json','schema','field','format','quantity','assertion','method','source'].includes(v);
function reportValid(v,includeField,purge){
 if(purge)return fixedRecord(v,['removed','id'])&&v.removed===true&&/^[a-f0-9-]{36}$/.test(v.id??'');
 if(!fixedRecord(v.original,['reason','path'])||!reasonValid(v.original.reason)||!pathValid(v.original.path)||!fixedRecord(v.replay,['accepted','reason','path'])||typeof v.replay.accepted!=='boolean')return false;
 if(v.replay.accepted?(Object.keys(v.replay).length!==1):(!reasonValid(v.replay.reason)||!pathValid(v.replay.path)))return false;
 if(!/^[a-f0-9]{64}$/.test(v.outputHash??'')||v.fieldHash!==null&&!/^[a-f0-9]{64}$/.test(v.fieldHash??'')||!Number.isSafeInteger(v.fieldBytes)||v.fieldBytes<0||v.fieldBytes>256*1024||typeof v.expiresAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v.expiresAt)||!Number.isFinite(Date.parse(v.expiresAt)))return false;
 if(Object.hasOwn(v,'unvalidatedRejectedField')&&(!includeField||typeof v.unvalidatedRejectedField!=='string'||Buffer.byteLength(v.unvalidatedRejectedField)!==v.fieldBytes))return false;
 return true;
}
export async function replayDiagnostic({sessionId,jobId,studyGroupId,researchProjectId,cookie,request=fetch,includeField=false,purgeExpired=false}){
 if(![sessionId,jobId,studyGroupId,researchProjectId].every(x=>/^[\w-]{1,160}$/.test(x))||typeof cookie!=='string'||/[\r\n]/.test(cookie)||!cookie.includes('='))throw Error('DIAGNOSTIC_INPUT_INVALID');
 const base='http://127.0.0.1:19501',r=await request(base+'/api/sessions/'+sessionId+'/research-design-diagnostics/'+jobId,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-Study-Group-Id':studyGroupId,'X-Research-Project-Id':researchProjectId,Cookie:cookie,Origin:base,Referer:base+'/pages/ai01/'},body:JSON.stringify({includeField,purgeExpired})});
 if(!r.ok)throw Error('DIAGNOSTIC_REQUEST_REJECTED_'+r.status);const v=await r.json();if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!(purgeExpired?['removed','id']:['schema','original','replay','outputHash','fieldHash','fieldBytes','unvalidatedRejectedField','modelCalls','enqueuedTasks','taskStateChanged','expiresAt']).includes(k))||!includeField&&Object.hasOwn(v,'unvalidatedRejectedField'))throw Error('DIAGNOSTIC_RESPONSE_INVALID');if(!purgeExpired&&(v.schema!=='hub-design-replay.v1'||v.modelCalls!==0||v.enqueuedTasks!==0||v.taskStateChanged!==false))throw Error('DIAGNOSTIC_RESPONSE_INVALID');if(!reportValid(v,includeField,purgeExpired))throw Error('DIAGNOSTIC_RESPONSE_INVALID');return v;
}
if(process.argv[1]&&import.meta.url==='file://'+resolve(process.argv[1])){
 try{const args=process.argv.slice(2),map={};for(let i=0;i<args.length;i+=2){if(!['--session','--job','--cookie-file','--study-group','--project','--export-field','--purge-expired'].includes(args[i])||!args[i+1]||map[args[i]])throw Error('DIAGNOSTIC_INPUT_INVALID');map[args[i]]=args[i+1];}
  const cookiePath=map['--cookie-file'],st=lstatSync(cookiePath);if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077))throw Error('DIAGNOSTIC_COOKIE_FILE_UNSAFE');const result=await replayDiagnostic({sessionId:map['--session'],jobId:map['--job'],studyGroupId:map['--study-group'],researchProjectId:map['--project'],cookie:readFileSync(cookiePath,'utf8').trim(),includeField:Boolean(map['--export-field']),purgeExpired:map['--purge-expired']==='yes'});
  if(map['--export-field']){const path=resolve(map['--export-field']);if(!path.endsWith('.json'))throw Error('DIAGNOSTIC_EXPORT_FILE_UNSAFE');const parent=lstatSync(dirname(path));if(!parent.isDirectory()||parent.isSymbolicLink()||(parent.mode&0o077))throw Error('DIAGNOSTIC_EXPORT_DIRECTORY_UNSAFE');const fd=openSync(path,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);try{writeFileSync(fd,JSON.stringify({warning:'未经验证的被拒字段，仅用于诊断，不是科研结论。',...result},null,2)+'\n');}finally{closeSync(fd);}}
  const {unvalidatedRejectedField,...safe}=result;console.log(JSON.stringify(safe));
 }catch(e){console.error(/^DIAGNOSTIC_[A-Z_0-9]+$/.test(e.message)?e.message:'DIAGNOSTIC_FAILED');process.exitCode=1;}
}
