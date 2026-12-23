// Run in the current Hub runtime. Credentials only arrive via a protected pipe.
import {nativeCommand} from './report-reconcile.mjs';
import {readResearchRuntimeConfig} from '../server/research-runtime/config.mjs';
import {runtimeDependencies} from '../server/research-runtime/dependencies.mjs';
import {bindRuntimeTransactions,withDeploymentTransaction} from '../server/database/transactions.mjs';
import {createHubSession} from '../server/auth/session.mjs';

async function run(){
 if(process.argv.length!==2||process.stdin.isTTY)throw Error();
 let payload='';
 for await(const part of process.stdin){
  payload+=part;
  if(Buffer.byteLength(payload)>8192)throw Error();
 }
 const request=JSON.parse(payload);
 if(typeof request?.session!=='string'||!request.session||Object.keys(request).some(k=>
  !['mode','reservationId','session','confirm','fingerprint','evidence'].includes(k)))throw Error();
 const config=readResearchRuntimeConfig(process.env);
 const {require,load}=runtimeDependencies(config.core);
 const prisma=new (load('prisma/prisma.service','PrismaService'))();
 try{
  const db=bindRuntimeTransactions({prisma,expected:config.identity});
  const result=await nativeCommand({db,config,load,require,withDeploymentTransaction,createHubSession},request);
  console.log(JSON.stringify(result));
 }finally{
  await Promise.all([prisma.app.$disconnect(),prisma.elevated.$disconnect()]);
 }
}
run().catch(error=>{
 console.error(JSON.stringify({code:error?.operationCode||'RECHECK_SESSION_OR_STATUS'}));
 process.exitCode=1;
});
