import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {EventEmitter} from 'node:events';
import {createResearchStudiesController} from './controller.mjs';
import {createT16Runs} from '../research-analysis/t16-runs.mjs';
import {createT17Reports} from '../research-analysis/t17-reports.mjs';
import {routeRegisteredAnalysis} from '../research-runtime/registered-analysis.mjs';
import {presentOverviewResults} from './overview-results.mjs';

const require=createRequire(new URL('../../../app/server/package.json',import.meta.url));
require('reflect-metadata');
const user={tenantId:'tenant',accountId:'actor',authVersion:1};
const scope={tenantId:'tenant',studyGroupId:'group',executionProjectId:'project',workflowCapabilities:{canReadAnalysis:true,canReadReports:true}};
const studyId='study',query={view:'overview'};
class UnusedCore{executeHubTaskCommandInTransaction(){}enrollInTransaction(){}fixedReferenceStatusInTransaction(){}createProtocolVersionInTransaction(){}}
function controller(services){
 const headers={},res=Object.assign(new EventEmitter(),{setHeader:(k,v)=>headers[k]=v});
 const Controller=createResearchStudiesController({require,load:()=>UnusedCore,formAdapter:{load:()=>UnusedCore,policy:{}},prisma:{withTenantTransaction(){throw Error('Unexpected transaction');}},scope:{product:'researchhub',allowedTenantIds:['tenant']},origin:'https://offline.example',createAnalysisServices:()=>({analysis:{},...services})});
 return {res,headers,read:(name,q=query)=>new Controller()[name]({user},res,undefined,{id:studyId},q)};
}
const report={artifactId:'rh-formal-report-one',versionNo:1,status:'released',analysisState:'current'};
const run={id:'one',status:'completed',reviewStatus:'confirmed'};
const privateFields={title:'private',numericEvidence:[1],inputSummary:{studyId},outputs:{},contentMd:'secret'};
const status=n=>e=>e.getStatus()===n;

test('overview strips private evidence and titles, prevents arbitrary limits, and returns native lists unchanged by default',async()=>{
 for(const [service,name,row,expected] of [['runs','analysisRuns',run,{...run,analysisState:'current'}],['reports','formalReports',report,report]]){
  const calls=[],value={studyId,studyTitle:'secret',capabilities:{},items:[{...row,...privateFields}],limit:50};
  const f=controller({[service]:{list:async(...args)=>{calls.push(args);return value;}}});
  assert.deepEqual(await f.read(name),{studyId,limit:5,items:[expected]});
  assert.equal(f.headers['Cache-Control'],'no-store');
  assert.deepEqual(calls[0].slice(0,2),[user,studyId]);assert.equal(calls[0][2].overview,true);
  assert(calls[0][2].signal instanceof AbortSignal);assert.equal(f.res.listenerCount('close'),0);
  assert.equal(await f.read(name,{}),value);assert.equal(calls[1][2]?.overview,undefined);
  for(const q of [{view:['overview','overview']},{view:'other'},{view:'overview',limit:'100'},{view:'overview',studyId:'other'}])await assert.rejects(f.read(name,q),status(400));
  assert.equal(calls.length,2);
 }
});

test('projection fails closed on invalid or ambiguous evidence and preserves blocked state',()=>{
 for(const [kind,row] of [['runs',run],['reports',report]]){
  const blocked={...row,analysisState:'blocked'};
  assert.deepEqual(presentOverviewResults({studyId,items:[{...blocked,...privateFields}]},studyId,kind).items,[blocked]);
  for(const v of [{studyId:'other',items:[row]},{studyId,items:[row,row]},{studyId,items:[{...row,status:'unsupported'}]},{studyId,items:[{...row,analysisState:'unknown'}]}])assert.throws(()=>presentOverviewResults(v,studyId,kind),{status:409});
 }
 assert.throws(()=>presentOverviewResults({studyId,items:[{...report,analysisState:undefined}]},studyId,'reports'),{status:409});
});

function studies(tx,ctx=scope){
 return {withResearchStudyTransaction:async(actor,id,op,read)=>{
  assert.equal(actor,user);assert.equal(id,studyId);assert.equal(op,'read');
  return read(tx,ctx);
 }};
}
test('T16 limits before per-run source verification, scopes by study and project, and stops at disconnection',async()=>{
 let callCount=0,stop=false;
 const db={researchMethodRun:{findMany:async({take,where,orderBy})=>{
  assert.equal(take,5);assert.equal(where.researchProjectId,'project');assert.equal(where.inputSummary.equals,studyId);
  assert.deepEqual(orderBy,[{createdAt:'desc'},{id:'desc'}]);
  return Array.from({length:take},(_,i)=>({id:'run-'+i}));
 }}};
 const methods={getDescriptiveListItem:async(actor,id)=>{
  assert.equal(actor.accountId,user.accountId);assert.equal(actor.researchProjectId,'project');
  callCount++;if(stop)f.res.emit('close');
  return {...run,id,...privateFields,...(id==='run-2'?{analysisState:'blocked'}:{})};
 }};
 const f=controller({runs:createT16Runs({studies:studies(db),methods})});
 const v=await f.read('analysisRuns');
 assert.equal(v.items.length,5);assert.equal(callCount,5);assert.equal(v.items[2].analysisState,'blocked');
 assert(!JSON.stringify(v).includes('private'));
 stop=true;await assert.rejects(f.read('analysisRuns'),status(499));assert.equal(callCount,6);assert.equal(f.res.listenerCount('close'),0);
 const denied=controller({runs:createT16Runs({studies:studies(db,{...scope,workflowCapabilities:{canReadAnalysis:false}}),methods})});
 await assert.rejects(denied.read('analysisRuns'),status(403));assert.equal(callCount,6);
});

test('T17 checks permissions and report source on the five most recent records and never advertises missing evidence as current',async()=>{
 let enabled=true,reads=0,stop=false;
 const db={$executeRaw:async()=>1,account:{findFirst:async()=>enabled?{id:user.accountId,tenantId:user.tenantId,status:'active',tenant:{status:'active'},role:'tenant_admin',isTenantAdmin:true,authVersion:1}:null},
  researchArtifact:{findMany:async({where,take,orderBy})=>{
   assert.equal(take,5);assert.equal(where.deletedAt,null);assert.equal(where.researchProjectId,'project');
   assert.deepEqual(orderBy,[{createdAt:'desc'},{id:'desc'}]);
   return Array.from({length:take},(_,i)=>({id:'rh-formal-report-'+i,status:'released',title:'secret',currentVersionNo:1}));
  },findFirst:async()=>{reads++;if(stop)f.res.emit('close');return null;}}
 };
 const reports=createT17Reports({studies:studies(db),analysis:{assertCurrent:async()=>{}},storage:{available:false},load:()=>()=>{},deploymentScope:{}});
 const f=controller({reports}),v=await f.read('formalReports');
 assert.equal(reads,5);assert.equal(v.items.length,5);assert(v.items.every(x=>x.analysisState==='blocked'));assert(!JSON.stringify(v).includes('secret'));
 stop=true;await assert.rejects(f.read('formalReports'),status(499));assert.equal(reads,6);assert.equal(f.res.listenerCount('close'),0);
 enabled=false;await assert.rejects(f.read('formalReports'),status(403));assert.equal(reads,6);
});

test('registered studies authorize before reading group IDs, omit deliveries only for overview, and never infer outcomes',async()=>{
 const trace=[];
 const archive={analysis:{configuration:async()=>{trace.push('authorization');}},runs:{list:async()=>{trace.push('groups');return {studyId,limit:50,items:Array.from({length:8},(_,i)=>({id:'g'+i,runGroupId:'g'+i,planId:'p',snapshotId:'s'}))};}},reports:{list:async()=>{trace.push('reports');return {deliveries:[report]};}}};
 const service=routeRegisteredAnalysis({admission:{matches:()=>true},ordinary:{analysis:{},reports:{},runs:{},jobs:{}},archive});
 const f=controller(service);
 assert.deepEqual(await f.read('analysisRuns'),{studyId,limit:5,items:Array.from({length:5},(_,i)=>({runGroupId:'g'+i}))});
 assert.deepEqual(trace,['authorization','groups']);
 const full=await f.read('analysisRuns',{});assert.equal(full.archiveOnly,true);assert.deepEqual(full.deliveries,[report]);
 assert.deepEqual(trace,['authorization','groups','authorization','groups','reports']);
});

test('T17 overview rechecks the verified release version and current approval before permitting report links',async()=>{
 const artifact={id:report.artifactId,title:'private',status:'released',currentVersionNo:1,approvedVersionNo:1,releasedVersionNo:1};
 const version={versionNo:1,contentMd:'private',contentHash:'a'.repeat(64),sourceSnapshotHash:'b'.repeat(64),
  contentBlocks:[{schemaVersion:'fixture',analysisBasis:{studyId},runId:'run'}],sources:[]};
 const db={$executeRaw:async()=>1,$queryRaw:async()=>[],account:{findFirst:async()=>({...user,id:user.accountId,tenant:{status:'active'},role:'tenant_admin',isTenantAdmin:true})},
  researchArtifact:{findMany:async()=>[artifact],findFirst:async()=>artifact},
  researchArtifactVersion:{findFirst:async()=>version},
  researchArtifactReview:{findFirst:async()=>({conclusion:'approved',comment:'checked'})}};
 const reportAdapter={sourceField:'runId',schemaVersion:'fixture',readSource:async()=>({source:{id:'run'},basis:{}}),
  buildContent:()=>version,blockSourceId:b=>b.runId,presentSource:()=>({runId:'run'})};
 const reports=createT17Reports({studies:studies(db),analysis:{assertCurrent:async()=>{}},storage:{available:false},load:()=>()=>{},deploymentScope:{},reportAdapter});
 const f=controller({reports});
 assert.deepEqual((await f.read('formalReports')).items,[report]);
 artifact.releasedVersionNo=null;
 assert.equal((await f.read('formalReports')).items[0].analysisState,'blocked');
 artifact.releasedVersionNo=1;artifact.approvedVersionNo=null;
 assert.equal((await f.read('formalReports')).items[0].analysisState,'blocked');
});
