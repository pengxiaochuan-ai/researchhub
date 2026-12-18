import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';

const entry=fileURLToPath(new URL('../../services/research-methods/loopback.py',import.meta.url));

// The method client never receives a public address. The process gets no
// tenant, database, object storage or model credentials.
export async function startMethodProcess(python){
 const token=randomBytes(32).toString('hex');
 const child=spawn(python,['-I','-B',entry],{
  stdio:['ignore','pipe','ignore'],env:{LANG:'C.UTF-8',RESEARCH_METHODS_WORKER_TOKEN:token}
 });
 let stopping=false;
 const stopped=new Promise(resolve=>child.once('close',resolve));
 const close=async()=>{stopping=true;child.kill();await stopped;};
 const timer=setTimeout(()=>child.kill('SIGKILL'),10000);
 try{
  const [line]=await Promise.race([once(child.stdout,'data'),once(child,'error'),stopped.then(()=>[])]);
  if(!/^\d{1,5}\n$/.test(String(line)))throw Error();
  const url='http://127.0.0.1:'+Number(line);
  const reply=await fetch(url+'/ready',{signal:AbortSignal.timeout(3000),redirect:'error'});
  const info=await reply.json();
  if(!reply.ok||info.status!=='ready'||info.workerVersion!=='t19-1'||info.schemaVersion!=='research-methods-worker.v1')throw Error();
  return {settings:{RESEARCH_METHODS_WORKER_URL:url,RESEARCH_METHODS_WORKER_TOKEN:token},close,
   onFailure(fn){stopped.then(()=>{if(!stopping)fn();});}};
 }catch{await close();throw Error('RESEARCH_METHOD_WORKER_NOT_READY');}
 finally{clearTimeout(timer);}
}
