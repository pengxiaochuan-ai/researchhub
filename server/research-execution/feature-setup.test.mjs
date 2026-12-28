import test from 'node:test';
import assert from 'node:assert/strict';
import {calibrationVariables,blankVariables} from '../../src/feature-pairs.js';
import {setVisitPair,withFeatureSetup,getFeatureSetup} from '../../src/analysis-readiness.js';
import {checkFeatureSetup,validSetupDraft,setupIssues} from './feature-setup.mjs';
import {normalizeConfiguration} from './protocols.mjs';
import {templateConfiguration} from './protocol-templates.mjs';

const setup=()=>({collectorId:'researcher',reviewerId:'reviewer',variables:calibrationVariables()});
const visits=()=>setVisitPair(['BASELINE','V3','V4'].map((code,i)=>({name:code,code,sequence:i+1,requirements:[]})),'V4');
const config=visitPlans=>({title:'合成方案',purpose:'测试',primaryOutcomes:[],secondaryOutcomes:[],visitPlans});
test('save a partial draft but require complete settings at submission',async()=>{
 const partial={collectorId:'',reviewerId:'',variables:blankVariables()};
 const rows=normalizeConfiguration(config(withFeatureSetup(visits(),partial))).visitPlans;
 assert.deepEqual(setupIssues(rows),['pair_tongue','pair_audio','pair_eeg']);
 const check=(status,visitPlans)=>checkFeatureSetup(null,null,{status,visitPlans});
 assert.deepEqual(await check('approved',visits()),['pair_setup']);
 assert.deepEqual(await check('executing',visits()),[]);
 assert.deepEqual(await check('executing',withFeatureSetup(visits(),false)),['pair_setup']);
});
test('binding follows the baseline, copying a template removes both identities',()=>{
 const bound=normalizeConfiguration(config(withFeatureSetup(visits(),setup())));
 assert.deepEqual(setupIssues(bound.visitPlans),[]);
 assert.deepEqual(getFeatureSetup(setVisitPair(bound.visitPlans,'V3')),setup());
 assert.equal(getFeatureSetup(setVisitPair(bound.visitPlans,'')),null);
 assert.deepEqual(getFeatureSetup(templateConfiguration(bound).visitPlans),{...setup(),collectorId:'',reviewerId:''});
 assert.deepEqual(getFeatureSetup(bound.visitPlans),setup());
});
test('reject forged approval, operator, nested results and additional bindings',()=>{
 for(const patch of [x=>x.approved=true,x=>x.variables.audio.operator='other',x=>x.variables.eeg.selection.result=8,x=>x.variables.tongue.conditions.colorSpace='Gray']){
  const value=setup();patch(value);
  assert.equal(validSetupDraft(value),false);
  assert.throws(()=>normalizeConfiguration(config(withFeatureSetup(visits(),value))),{status:400});
 }
 const rows=withFeatureSetup(visits(),setup());
 rows[2].requirements[0].config.featureSetup=setup();
 assert.deepEqual(setupIssues(rows),['pair_setup']);
 assert.throws(()=>normalizeConfiguration(config(rows)),{status:400});
});
test('out-of-range selection, unusable waveform and impossible frequency block independently',()=>{
 const x=setup();
 x.variables.tongue.selection.x=125;
 x.variables.audio.conditions.samples=1;
 x.variables.eeg.conditions.highHz=200;
 assert.deepEqual(setupIssues(withFeatureSetup(visits(),x)),['pair_tongue','pair_audio','pair_eeg']);
});

test('a plan must fit both the extraction algorithm and the upload channel',()=>{
 for(const change of [
  v=>v.tongue.conditions.width=20001,
  v=>Object.assign(v.audio.conditions,{sampleRateHz:800000,lowHz:5000,highHz:20000}),
  v=>v.audio.selection.start=110000000,
  v=>v.eeg.selection.start=132000000
 ]){
  const x=setup();change(x.variables);
  assert.deepEqual(setupIssues(withFeatureSetup(visits(),x)),['pair_parameters']);
 }
});
