import test from 'node:test';import assert from 'node:assert/strict';
import {studyWorkflowStages} from '../src/study-workflow-stages.js';
import {formalUrl} from '../src/formal-preparation-session.js';import {analysisUrl} from '../src/formal-analysis-session.js';import {reportsUrl} from '../src/formal-reports-session.js';
const item=()=>({study:{id:'study'},capabilities:{canRead:true},workflowCapabilities:{canReadVisits:true,canReadAnalysis:true,canReadReports:true},preparation:{label:'方案执行中'}});
test('WF12 four stages retain one Study and reuse original task pages; visit entry opens the full schedule directly',()=>{const v=studyWorkflowStages(item(),'study');assert.deepEqual(v.map(x=>x.label),['准备研究','访视与采集','分析结果','审核交付']);assert.deepEqual(v.map(x=>x.href),[formalUrl('s11','study'),'/pages/s09/?formalCapture=1&studyId=study',analysisUrl('study'),reportsUrl('study')]);assert(v.every(x=>!x.href.includes('snapshotId')&&!x.href.includes('runId')));});
test('WF12 missing domain rights keep the stage visible without a dead-end actionable link',()=>{const i=item();i.workflowCapabilities.canReadAnalysis=false;i.workflowCapabilities.canReadReports=false;const v=studyWorkflowStages(i,'study');assert.equal(v.length,4);assert.equal(v[2].href,null);assert.equal(v[3].href,null);assert.match(v[2].detail,/权限/);assert.match(v[3].detail,/权限/);});
test('WF12 mixed study, unreadable or missing runtime capabilities cannot expose a usable task flow',()=>{for(const i of [{...item(),study:{id:'other'}},{...item(),workflowCapabilities:null},{...item(),capabilities:{canRead:false}}])assert.throws(()=>studyWorkflowStages(i,'study'));});
test('WF12 lack of a protocol does not claim preparation complete or enable any business write',()=>{const i=item();i.preparation={label:'研究准备中'};const v=studyWorkflowStages(i,'study');assert.match(v[0].detail,/核对方案/);assert.doesNotMatch(v[0].detail,/已批准|已启用/);assert(v.every(x=>!('action' in x)));});
test('current execution wins over a newer draft, otherwise open the selected preparation version',()=>{
 const x=item();
 x.preparation.protocols=[{id:'draft',versionNumber:3,status:'draft'},{id:'live',versionNumber:2,status:'executing'}];
 x.preparation.executingProtocol=x.preparation.protocols[1];
 assert.equal(studyWorkflowStages(x,'study')[0].href,formalUrl('s11','study','live'));
 delete x.preparation.executingProtocol;
 x.preparation.protocols.pop();
 assert.equal(studyWorkflowStages(x,'study')[0].href,formalUrl('s11','study','draft'));
 x.workflowCapabilities.canReadVisits=false;
 assert.equal(studyWorkflowStages(x,'study')[1].href,null);
});
