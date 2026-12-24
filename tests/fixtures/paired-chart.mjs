import {execFileSync} from 'node:child_process';
import {pairedVersions} from '../../src/paired-analysis.js';
import {pairedProjection} from '../../server/research-analysis/paired-projection.mjs';

const studyId='study',planId='plan';
const variables=['observation','optional','empty'].map(key=>({key,fieldKey:key,valueType:'number',formVersionId:'form',unit:key==='empty'?null:'分'}));
const metadata={purposeKey:'synthetic-research-only',protocolVersionId:'protocol',statisticalUnit:'subject',...pairedVersions};
function visit(n,visitCode,values){
 const subjectId='private-subject-'+n,visitId=subjectId+'-'+visitCode;
 return {subjectId,enrollmentId:'enrollment'+n,visitId,visitCode,protocolVersionId:'protocol',visitVersion:3,
  visitStatus:'completed',completionIntegrity:'current',cells:variables.map(({key,unit,fieldKey,formVersionId},i)=>({
   key,unit,value:values[i],missing:values[i]===null?'not_recorded':values[i]===''?'blank':null,
   source:{formVersionId,fieldKey,formDefinitionHash:'c'.repeat(64),responseVersion:2,
    ref:{assignmentId:'a-'+visitId,responseId:'r-'+visitId,revisionNo:1,contentHash:'d'.repeat(64)}}
  }))};
}
export function pairedFixture({corrected=false}={}){
 const hash=(corrected?'b':'a').repeat(64);
 const snapshotId=corrected?'reissued':'snapshot',runId=corrected?'rerun':'run';
 const definition={...metadata,schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',method:'descriptive',
  visitCode:'BASELINE',pairedVisitCode:'V2',subjectIds:[3,1,2].map(n=>'private-subject-'+n),variables:structuredClone(variables),reason:'synthetic'};
 const common={...metadata,studyId,executionPolicyVersionId:'policy',consentViewHash:hash,blindingViewHash:hash};
 const basis={...common,type:'study-analysis-snapshot',snapshotId,planId,manifestHash:hash,qualityGateId:'gate',qualityGateVersion:1,planReviewId:'review'};
 const first=visit(1,'BASELINE',[corrected?2:0,0,1]);
 if(corrected)for(const cell of first.cells){
  cell.source.responseVersion=3;cell.source.ref.revisionNo=2;cell.source.ref.contentHash='e'.repeat(64);
 }
 const manifest=pairedProjection({...common,schemaVersion:'t15-formal-projection-v1',hashAlgorithm:'m10-canonical-manifest-sha256',
  analysisPlan:{id:planId,contentHash:'f'.repeat(64),reviewId:'review',reviewSequence:1},subjectCount:3,variables,rows:[
   visit(1,'V2',[2,0,null]),visit(2,'BASELINE',[4,8,2]),visit(3,'V2',[7,9,null]),
   visit(2,'V2',[3,null,null]),visit(3,'BASELINE',[5,'',null]),first
  ]},definition);
 const plan={studyId,planId,definition,review:{decision:'approved',reviewId:'review',sequence:1,reason:'approved'},
  contentHash:'f'.repeat(64),capabilities:{canSubmitPlan:true,canReviewPlan:false,canReleaseSnapshot:true},snapshots:[],nextSnapshotsCursor:null};
 const snapshot={basis,manifest,qualityGate:{id:'gate',version:1,manifestHash:hash,status:'released',blockingCount:0,blockingFingerprints:[]}};
 const fields=variables.map(({key},i)=>({key,type:'number',label:['观察值','可选观察值','复查未填写'][i]}));
 const configuration={study:{id:studyId,title:'合成配对核对'},forms:[{id:'form',name:'观察表',versionNumber:1,schema:{fields}}]};
 // Exercise the project worker without starting an HTTP service or connecting to a DB.
 const data={manifestHash:hash,columns:manifest.variables.map(v=>({key:v.key,type:'number'})),
  rows:manifest.rows.map(row=>({rowId:row.subjectId,values:Object.fromEntries(row.cells.map(c=>[c.key,c.missing===null?c.value:null]))}))};
 const worker=JSON.parse(execFileSync('python3',['-B','-c',`import json,sys
from descriptive_statistics import execute_descriptive_statistics
status,result=execute_descriptive_statistics(json.load(sys.stdin))
assert status == 200
print(json.dumps(result))`],{input:JSON.stringify(data),cwd:new URL('../../services/research-methods/',import.meta.url)}));
 const caps={studyId,runId,status:'completed',reviewStatus:'confirmed',capabilities:{canReview:false,canCancel:false}};
 const run={id:runId,studyId,accountId:'owner',status:caps.status,reviewStatus:caps.reviewStatus,
  inputSummary:{studyId,snapshotId},dataSources:{analysisBasis:{...basis}},skillKey:'descriptive-statistics',
  inputHash:hash,skillVersion:1,executorName:'descriptive-summary',executorVersion:'descriptive-v1',
  environment:{llm:false,workerVersion:'t19-1'},outputs:worker.outputs,numericEvidence:worker.numericEvidence};
 return {studyId,runId,plan,snapshot,configuration,run,caps};
}
