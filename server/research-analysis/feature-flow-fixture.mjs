import {modalities,rawRequirement} from '../../src/analysis-readiness.js';
// Test support only. The database guard, forced rollback and independent
// post-check are owned by withFeatureFlowFixture. No real user is modified.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createT15AnalysisFixture} from './t15-analysis-fixture.mjs';
import {approveNewAnalysisFixtureAccount} from './analysis-admission-fixture.mjs';
import {createResearchStudiesService} from '../research-studies/commands.mjs';
import {setContext} from '../research-studies/repository.mjs';
import {createMaterialAccess} from '../ai-agent/session-materials-controller.mjs';
import {createSessionMediaIngests} from '../ai-agent/session-media-ingests.mjs';
import {createMediaIngestNative} from '../../scripts/ai-session-media-ingest-native.mjs';
import {createSessionMedia} from '../ai-agent/session-media.mjs';
import {createMediaInspection} from '../../scripts/ai-session-media-inspection.mjs';
import {createEeglabInspection,inspectEeglabSignature} from '../../scripts/ai-session-eeglab-inspection.mjs';
import {identifyMediaFile} from '../../src/media-content-identity.js';
import {createEeglabEnvelope} from '../../src/eeglab-envelope.js';

const scopeKey='hub-study-uploads-v1';
const {load}=runtimeDependencies();
const study=(path,name)=>load('study-operations/'+path,name);

export function featureFlowParameters(){
 const protocolId='calibration-v1';
 return {
  visits:['BASELINE','RECHECK'],
  conditions:{
   tongue:{protocolId,deviceId:'swatch',width:128,height:128,colorSpace:'sRGB',calibrationId:'sRGB-v1',regionRule:'manual-rect'},
   audio:{protocolId,deviceId:'tone',sampleRateHz:16000,samples:1600,segmentRule:'steady-voice',inputUnit:'FS',lowHz:100,highHz:400,taskId:'sustained-vowel',pcmBits:16,maxRelativeDifference:0.1},
   eeg:{protocolId,deviceId:'sine',sampleRateHz:256,samples:256,segmentRule:'resting',inputUnit:'µV',lowHz:8,highHz:12,leadId:'Cz',referenceId:'M1',stateId:'rest',preprocessingId:'unfiltered'}
  },
  selection:{tongue:{x:24,y:32,width:40,height:48},audio:{start:0},eeg:{start:0}}
 };
}

// Independent reference. The red patch has equal areas of r-6 and r+6.
// The pitch is known from an integer sample period. A full number of
// cycles in the selected 10 Hz component gives power amplitude² / 2.
// An off-band signal and a second lead expose whole-file RMS substitutions.
const stimuli=[
 {red:120,hz:200,amplitude:4},
 {red:142,hz:250,amplitude:6},
 {red:115,hz:160,amplitude:8},
 {red:107,hz:200,amplitude:null},
 {red:107,hz:125,amplitude:10}
];
const generate=String.raw`
import json, sys, struct, wave, zlib
from pathlib import Path
import numpy as np
from scipy.io import savemat
directory=Path(sys.argv[1])
def chunk(tag, data):
    return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data))
for i,c in enumerate(json.load(sys.stdin)):
    width=144 if c.get('faults') else 128
    img=np.full((128,width,3), (31+i,81,109), dtype='uint8')
    img[32:56,24:64,0]=c['red']-6
    img[56:80,24:64,0]=c['red']+6
    rows=b''.join(b'\0'+row.tobytes() for row in img)
    (directory/f'{i}.png').write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',width,128,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(rows))+chunk(b'IEND',b''))
    with wave.open(str(directory/f'{i}.wav'),'wb') as out:
        out.setparams((1,2,16000,32000,'NONE','not compressed'))
        pcm=np.rint((9000+i*101)*np.sin(2*np.pi*c['hz']*np.arange(32000)/16000)).astype('<i2')
        if c.get('faults'):
            pcm[0]=-32768
        out.writeframes(pcm.tobytes())
    if c['amplitude'] is None:
        continue
    t=np.arange(512)/256.
    data=np.stack([c['amplitude']*np.sin(2*np.pi*10*t)+2*np.sin(2*np.pi*22*t),7*np.cos(2*np.pi*9*t)]).astype('<f4')
    electrodes=np.array([('Cz','µV'),('Fz','µV')],dtype=[('labels','O'),('unit','O')])
    if i==1:
        (directory/f'{i}.fdt').write_bytes(data.T.tobytes())
    eeg=dict(nbchan=2,srate=256,pnts=512,trials=1,ref='M1',chanlocs=electrodes,data=f'{i}.fdt' if i==1 else data)
    savemat(str(directory/f'{i}.set'),dict(EEG=eeg))
`;

async function samples(directory,faults,fixedPair){
 const inputs=stimuli.map((s,i)=>i===3&&fixedPair?{...s,amplitude:12}:s);
 assert(process.env.RH_EEGLAB_PYTHON,'Use the configured RH_EEGLAB_PYTHON scientific runtime');
 execFileSync(process.env.RH_EEGLAB_PYTHON,['-I','-c',generate,directory],{input:JSON.stringify(inputs.map((s,i)=>i===3?{...s,faults}:s)),timeout:15000});
 return Promise.all(inputs.map(async({red,hz,amplitude},i)=>{
  const sample=async(ext,type)=>new File([await readFile(join(directory,i+'.'+ext))],i+'.'+ext,{type});
  const files={tongue:await sample('png','image/png'),audio:await sample('wav','audio/wav')};
  const expected=faults&&i===3?{tongue:'incomparable',audio:'failed'}:{tongue:red,audio:hz};
  if(amplitude!==null){
   const parts=[await sample('set','application/octet-stream')];
   if(i===1)parts.push(await sample('fdt','application/octet-stream'));
   files.eeg=await createEeglabEnvelope(parts);
   expected.eeg=amplitude**2/2;
  }
  return {files,expected};
 }));
}

async function setup(tx,f,fixedPair,preflight){
 const {id,scope}=f,tenantId=id.tenant;
 await approveNewAnalysisFixtureAccount(tx,f);
 const account=await tx.account.create({data:{tenantId,username:'raw-analyst',displayName:'合成采集研究者',role:'researcher',passwordHash:'synthetic-test-only'}});
 const role=await tx.permissionRole.create({data:{tenantId,key:'researcher',name:'合成原件研究者',
  menuPermissions:['workbench','subjects','data','knowledge','artifacts'],
  buttonPermissions:['data.upload','data.analyze','study.execute','form.fill','knowledge.edit','chat.use','artifact.create','artifact.read']}});
 const accountId=account.id;
 await tx.studyGroupMembership.create({data:{tenantId,studyGroupId:id.group,accountId,roleId:role.id}});
 await tx.researchProjectMembership.create({data:{...scope,accountId,roleKey:'researcher'}});
 await approveNewAnalysisFixtureAccount(tx,f,accountId);
 const agent={tenantId,agentId:tenantId+'-kb-research'};
 await tx.agent.create({data:{tenantId,id:agent.agentId,key:'synthetic-collection',type:'research',name:'合成采集',opencodeRoot:'test-only'}});
 await tx.agentConfig.create({data:{...agent,identity:'synthetic only',model:{},tools:['file.read'],env:{},skillsEnabled:[]}});
 await tx.agentAccess.create({data:{...agent,scopeKey:accountId,accountId}});
 const sid=(await tx.session.create({data:{...scope,...agent,accountId,channel:'knowledge',contextKey:'hub:lingshu-xinyu:conversation:'+randomUUID()}})).id;
 const later=await tx.visitPlan.create({data:{...scope,protocolVersionId:id.protocol,code:fixedPair?'V4':'RECHECK',name:'合成复查',sequence:fixedPair?4:2}});
 await tx.visitRequirement.create({data:{...scope,visitPlanId:later.id,kind:'form_response',code:'FORM',name:'合成观察记录',required:true,config:{formVersionId:id.form}}});
 if(fixedPair){
  for(const sequence of [2,3])await tx.visitPlan.create({data:{...scope,protocolVersionId:id.protocol,code:'V'+sequence,name:'中间访视'+sequence,sequence}});
  for(const [visitPlanId,role] of [[id.plan,'baseline'],[later.id,'followup']])
   for(const modality of modalities){
    const requirement=rawRequirement(modality,role);
    if(preflight&&role==='baseline'&&modality==='tongue'){
     const {conditions,selection}=featureFlowParameters();
     requirement.config.featureSetup={collectorId:accountId,reviewerId:f.user.accountId,
      variables:Object.fromEntries(modalities.map(k=>[k,{conditions:conditions[k],selection:selection[k]}]))};
    }
    await tx.visitRequirement.create({data:{...scope,visitPlanId,...requirement}});
   }
 }
 for(const subject of f.subjects.slice(0,2)){
  const now=new Date();
  subject.later=(await tx.subjectVisit.create({data:{...scope,subjectId:subject.subjectId,enrollmentId:subject.enrollmentId,visitPlanId:later.id,protocolVersionId:id.protocol,status:'planned',scheduleState:'scheduled',anchorAt:now,targetDate:now,windowStart:now,windowEnd:now}})).id;
 }
 return {sid,owner:{...scope,accountId,role:'researcher',isTenantAdmin:false,authVersion:account.authVersion},admin:f.user};
}

function createPipeline(tx,f,directory,objectStore){
 const {owner,studyId,id,scope}=f;
 const prisma={withTenantTransaction:async(tenant,_g,_p,fn)=>{assert.equal(tenant,id.tenant);return fn(tx);},forTenant:()=>tx};
 const studies=createResearchStudiesService({prisma,scope:{product:'researchhub',allowedTenantIds:[id.tenant]},
  lockAuthorization:load('common/worker-publication','lockAuthorizationMutation'),createResearchProject:()=>{throw Error('unexpected project creation');}});
 const sourceAccess=createMaterialAccess({ids:{tenant:id.tenant},load,transaction:(_u,fn)=>fn(tx)});
 const Chunk=load('sessions/chat-chunk-upload','ChatChunkUploadStore');
 const chunks=new Chunk({rootDirectory:join(directory,'chunks'),allowedExtensions:new Set(['.wav','.png','.eeglab'])});
 const store=new Map(),storage=objectStore??{
  async statObject(key){const x=store.get(key);if(!x)throw {code:'NoSuchKey'};return {size:x.bytes.length,metaData:x.meta};},
  async putFile(key,path,_type,meta){store.set(key,{bytes:await readFile(path),meta});},
  async getStream(key){return Readable.from([store.get(key).bytes]);},
  downloadToFile:(key,path)=>writeFile(path,store.get(key).bytes)
 };
 const parseRange=load('sessions/sessions.service','parseAttachmentByteRange');
 const inspectEeg=createEeglabInspection({python:process.env.RH_EEGLAB_PYTHON});
 const inspectMedia=createMediaInspection({parse:load('ingest/media-inspection','parseFfprobeOutput'),classify:load('ingest/media-inspection','classifyFfprobeFailure')});
 const media=createSessionMedia({
  access:sourceAccess,chunks,storage,parseRange,
  inspectSignature:input=>input.filename.endsWith('.eeglab')?inspectEeglabSignature(input):load('sessions/chat-upload-inspector','inspectChatUploadFile')(input),
  inspectMedia:(path,name,source)=>name.endsWith('.eeglab')?inspectEeg(path,name,source):inspectMedia(path,name,source)
 });
 const ingests=createSessionMediaIngests({studies,sourceAccess,storage,scopeKey,allowedStudyIds:[studyId],sourceScope:scope,parseRange,
  native:createMediaIngestNative({load,scopeKey,allowNativeTargets:true})});
 async function put(visitId,subjectId,modality,file){
  const {sid}=f;
  const identity=await identifyMediaFile(file);
  const start=await media.initialize(owner,sid,{requestKey:'upload-'+randomUUID(),filename:file.name,mimeType:file.type,size:file.size,fileIdentity:identity.fileIdentity});
  const bytes=Buffer.from(await file.arrayBuffer());
  await media.chunk(owner,sid,start.uploadId,0,Readable.from([bytes]),file.size);
  const uploaded=await media.complete(owner,sid,start.uploadId);
  assert.equal(uploaded.inspectionState,'complete','inspection failed '+modality);
  const planned=await ingests.prepare(owner,sid,uploaded.id,{studyId,subjectId,subjectVisitId:visitId,collectedAt:null,requestKey:'register-'+randomUUID()});
  const result=await ingests.confirm(owner,sid,uploaded.id,planned.id,{expectedVersion:planned.version,confirmationHash:planned.confirmationHash});
  assert.equal(result.state,'committed');
  assert.equal(result.visit.id,visitId);
  assert.equal(result.quality?.state,'measured','technical quality '+modality);
  const fileRow=await tx.modalityFile.findUnique({where:{id:result.receipt.modalityFileId}});
  assert.equal(fileRow.modality,modality);
  assert.equal(fileRow.subjectId,subjectId);
  assert.equal(fileRow.subjectVisitId,visitId);
  const {hubTechnicalQuality:quality}=fileRow.meta;
  assert.ok(quality.auditId);
  return {registrationId:planned.id,fileId:fileRow.id,auditId:quality.auditId,subjectId,visitId,modality,quality:result.quality};
 }
 return {prisma,studies,scopeKey,ingests,storage,store,put,sourceAccess};
}

async function collect(f,stimulus,beforeComplete){
 const {tx,id,owner,admin,scope,subjects,prisma,put}=f;
 const assign=study('formal-response-assignment','assignVisitFormInTransaction');
 const write=study('formal-response-commands','writeAnswersInTransaction');
 const review=study('formal-response-review','reviewFormalResponseInTransaction');
 const StudyOperations=study('study-operations.service','StudyOperationsService'),ops=new StudyOperations(prisma);
 const expected=[],registrations=[],assignments=[];
 for(const [index,person] of subjects.entries()){
  const values={};
  for(const [visitNumber,visitId] of [person.visitId,person.later].entries()){
   if(!visitId)continue;
   const key='feature-'+randomUUID(),asset=stimulus[index*2+visitNumber];
   await setContext(tx,owner,id.group,id.project);
   await ops.updateVisitInTransaction(tx,owner,visitId,{status:'in_progress',expectedVersion:0},id.group,id.project);
   for(const [kind,file] of Object.entries(asset.files)){
    registrations.push({...await put(visitId,person.subjectId,kind,file),expected:asset.expected[kind]});
   }
   values[f.visits[visitNumber]]=asset.expected;
   await setContext(tx,owner,id.group,id.project);
   const a=await assign(tx,owner,scope,visitId,id.form);
   const answers={value:index+visitNumber,completed:true};
   const saved=await write(tx,owner,scope,a.id,{requestKey:key+'-submit',expectedVersion:0,kind:'submit',answers});
   await setContext(tx,admin,id.group,id.project);
   const checked=await review(tx,admin,scope,a.id,{requestKey:key+'-review',expectedVersion:saved.version,expectedRef:saved.ref,kind:'review_approved'});
   const locked=await review(tx,admin,scope,a.id,{requestKey:key+'-lock',expectedVersion:checked.version,expectedRef:saved.ref,kind:'lock'});
   assignments.push({assignment:a.id,visitId,version:locked.version,ref:saved.ref,answers});
   if(beforeComplete)await beforeComplete(f,visitId);
   else await ops.completeVisitInTransaction(tx,admin,visitId,{expectedVersion:1},id.group,id.project);
  }
  expected.push({subjectId:person.subjectId,...values});
 }
 await setContext(tx,owner,id.group,id.project);
 return {registrations,assignments,expected};
}

async function createFeatureFlowFixture(tx,prefix,{directory,faults,fixedPair,preflight,beforeComplete,objectStore}){
 const fixture=await createT15AnalysisFixture(tx,prefix,3);
 const actors=await setup(tx,fixture,fixedPair,preflight);
 const f={tx,prefix,...fixture,...actors,user:actors.owner,...featureFlowParameters()};
 await setContext(tx,f.owner,f.id.group,f.id.project);
 await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');
 Object.assign(f,createPipeline(tx,f,directory,objectStore));
 if(fixedPair)f.visits=['BASELINE','V4'];
 f.definition={visits:f.visits,subjectIds:f.subjects.map(s=>s.subjectId),variables:Object.fromEntries(
  Object.keys(f.conditions).map(k=>[k,{conditions:f.conditions[k],selection:f.selection[k]}]))};
 if(preflight){
  const {checkFeatureSetup}=await import('../research-execution/feature-setup.mjs');
  const {featureCaptureStatus}=await import('../research-execution/feature-capture.mjs');
  const {getFeatureSetup,withFeatureSetup}=await import('../../src/analysis-readiness.js');
  const visitPlans=await tx.visitPlan.findMany({where:{...f.scope,protocolVersionId:f.id.protocol},include:{requirements:true}});
  const check=plans=>checkFeatureSetup(tx,f.scope,{visitPlans:plans,status:'draft'});
  const config=getFeatureSetup(visitPlans);
  assert.deepEqual(await check(visitPlans),[]);
  assert.deepEqual(config,{collectorId:f.owner.accountId,reviewerId:f.admin.accountId,variables:f.definition.variables});
  const self=await check(withFeatureSetup(visitPlans,{...config,reviewerId:f.owner.accountId}));
  assert.ok(self.includes('pair_independent'));
  const visit={protocolVersionId:f.id.protocol,visitPlan:{id:f.id.plan}};
  const status=await featureCaptureStatus(tx,f.owner,f.scope,visit);
  assert.equal(status?.assigned,true);
  assert.deepEqual(await featureCaptureStatus(tx,f.admin,f.scope,visit),{assigned:false});
  f.preflightProof={self,assigned:status};
 }
 Object.assign(f,await collect(f,await samples(directory,faults,fixedPair),beforeComplete));
 return f;
}

// Use the same WP01 fixture guard and identity checks as normal rollback
// transactions. A bounded longer transaction permits browser interaction.
export async function withFeatureFlowFixture(run,{faults=false,fixedPair=false,preflight=false,beforeComplete,objectStore}={}){
 const root=process.env.RH_TEST_WORKSPACE_ROOT||fileURLToPath(new URL('../../../',import.meta.url));
 const {loadFixtureInput}=await import(resolve(root,'app/server/scripts/wp01/local-config.mjs'));
 const guard=await import(resolve(root,'app/server/scripts/wp01/fixture-guard.mjs'));
 const {env}=loadFixtureInput(resolve(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
 const config=guard.validateFixtureConfig(env);
 assert.equal(config.databaseName,'wp01_test_full_baseline');
 assert(['localhost','127.0.0.1','[::1]'].includes(new URL(config.directUrl).hostname));
 await guard.assertFixtureTarget(env);
 const prefix=config.runId+'__rawpair_'+randomUUID().slice(0,8);
 const db=guard.fixtureClient(config.directUrl),directory=await mkdtemp(join(tmpdir(),'rh-feature-flow-'));
 const rollback=new Error('FEATURE_FLOW_ROLLBACK');
 let result;
 try{
  await db.$transaction(async tx=>{
   await tx.$executeRawUnsafe('SET LOCAL statement_timeout = 10000');
   guard.checkFixtureIdentity(config,'direct',await guard.readFixtureIdentity(tx));
   const f=await createFeatureFlowFixture(tx,prefix,{directory,faults,fixedPair,preflight,beforeComplete,objectStore});
   guard.checkFixtureIdentity(config,'app',await guard.readFixtureIdentity(tx));
   result=await run(f);
   throw rollback;
  },{maxWait:8000,timeout:120000}).catch(error=>{if(error!==rollback)throw error;});
  return result;
 }finally{
  await db.$disconnect();
  await rm(directory,{recursive:true,force:true});
  await guard.withFixtureTransaction(env,'direct',async tx=>assert.equal(await tx.tenant.count({where:{id:prefix+'_tenant'}}),0),{readOnly:true});
 }
}

export async function featureController(f){
 const {require,load}=runtimeDependencies();
 const {createResearchStudiesController}=await import('../research-studies/controller.mjs');
 const {runtimeAnalysisFactory}=await import('../research-runtime/analysis.mjs');
 const origin='http://127.0.0.1:19501';
 const scope={product:'researchhub',allowedTenantIds:[f.id.tenant],deploymentId:'hub',enabledWorkerKinds:[]};
 const factory=runtimeAnalysisFactory({
  env:{RESEARCH_METHODS_WORKER_URL:'http://127.0.0.1:19505',RESEARCH_METHODS_WORKER_TOKEN:randomUUID(),RH_EEGLAB_PYTHON:process.env.RH_EEGLAB_PYTHON},
  load,prisma:f.prisma,scope,storage:f.storage,readTechnicalSource:f.ingests.readTechnicalSource,
  readFeatureSource:f.ingests.readFeatureSource,mediaScopeKey:f.scopeKey
 });
 const Controller=createResearchStudiesController({require,load,prisma:f.prisma,scope,origin,storage:f.storage,
  createAnalysisServices:studies=>factory.create(studies)});
 const ctrl=new Controller();
 return async(user,name,body,query={},from=origin,protocolId)=>{
  let cache;
  const result=await ctrl[name]({user,headers:{origin:from,'content-type':'application/json'}},
   {setHeader:(key,value)=>{if(key==='Cache-Control')cache=value;}},body,{id:f.studyId,...(protocolId?{protocolId}:{})},query);
  assert.equal(cache,'no-store');
  return JSON.parse(JSON.stringify(result));
 };
}
