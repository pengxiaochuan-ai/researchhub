// Test-only, excluded from the backend package. No inherited DATABASE_URL.
// Always re-check the known local synthetic baseline inside the transaction.
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {resolve} from 'node:path';
import {runtimeDependencies} from '../../research-runtime/dependencies.mjs';
import {createTokenFixture} from '../../../scripts/hub-token-fixtures.mjs';

const databaseName='wp01_test_full_baseline';
const guarded=new WeakSet();
function ensure(ok){if(!ok)throw Error('PLATFORM_SYNTHETIC_DATABASE_REQUIRED');}

export async function withPlatformFixture(run){
 const root=process.env.HUB_FIXTURE_WORKSPACE;
 ensure(root&&process.env.NODE_ENV!=='production');
 const config=JSON.parse(readFileSync(resolve(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'),'utf8'));
 ensure(config.databaseName===databaseName&&config.sourceEnv==='app/server/.env'&&typeof config.runId==='string'&&config.runId.length>0);
 const local=parseEnv(readFileSync(resolve(root,config.sourceEnv),'utf8'));
 const url=new URL(local.DIRECT_URL);
 ensure(['postgres:','postgresql:'].includes(url.protocol)&&['localhost','127.0.0.1','[::1]'].includes(url.hostname));
 ensure([...url.searchParams.keys()].every(key=>key==='schema')&&(!url.search||url.searchParams.get('schema')==='public'));
 url.pathname='/'+databaseName;
 const {require,load}=runtimeDependencies();
 const {PrismaClient}=require('@prisma/client');
 const client=new PrismaClient({datasources:{db:{url:url.href}}});
 const transaction=(operation,{readOnly=false}={})=>client.$transaction(async tx=>{
  if(readOnly)await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
  const [db]=await tx.$queryRaw`SELECT datname,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()`;
  const marker=JSON.parse(db.marker);
  ensure(db.datname===databaseName&&marker?.purpose==='wp01-shared-boundary'&&marker.syntheticOnly===true&&
    marker.runId===config.runId&&marker.schemaInitialized===true&&marker.fullNativeBaselineVerified===true);
  guarded.add(tx);
  try{return await operation(tx);}finally{guarded.delete(tx);}
 },{maxWait:8000,timeout:20000});
 try{return await run({transaction,load});}
 finally{await client.$disconnect();}
}

export async function seedResolutionTenant(tx,{name,extraTokens=20000n}={}){
 ensure(guarded.has(tx)&&typeof extraTokens==='bigint'&&extraTokens>=0n);
 const fixture=await createTokenFixture(cb=>cb(tx));
 const {tenantId,user}=fixture;
 if(name)await tx.tenant.update({where:{id:tenantId},data:{name:'[合成验收] '+name}});
 if(extraTokens>0n)await tx.tokenQuotaGrant.create({data:{
  tenantId,accountId:null,scopeKey:'*',deltaTokens:extraTokens,reason:'平台合成验收，未分配额度'
 }});
 const operator=await tx.account.create({data:{
  tenantId,username:'platform@synthetic.invalid',displayName:'synthetic',passwordHash:'disabled',role:'platform_admin'
 }});
 const row={tenantId,accountId:user.accountId,reservedTokens:8480n,status:'reconciliation_required',expiresAt:new Date(Date.now()+99999)};
 const untouched=await tx.tokenQuotaReservation.create({data:{...row,requestKey:'report-qa:'+'1'.repeat(64)}});
 const held=await tx.tokenQuotaReservation.create({data:{...row,requestKey:'report-qa:'+'2'.repeat(64)}});
 const event={tenantId,accountId:user.accountId,target:'a',studyGroupId:user.studyGroupId,researchProjectId:user.researchProjectId};
 const common={model:'deepseek-v4-pro',reservationId:held.id};
 await tx.auditLog.create({data:{...event,action:'hub.report.interpretation.started',meta:{...common,version:1,requestProof:'1'.repeat(64),bindingHash:'2'.repeat(64),inputHash:'3'.repeat(64)}}});
 await tx.auditLog.create({data:{...event,action:'token_quota_reconciliation_required',meta:{...common,requestKey:held.requestKey,reservedAmountRetained:true,partialUsage:[],source:'report-qa',reason:'报告解读用量待核对 '+JSON.stringify({stage:'headers',httpStatus:402,firstResponseMs:50,preflightMs:50,providerMs:200})}}});

 return {...fixture,operatorId:operator.id,held,untouched};
}
