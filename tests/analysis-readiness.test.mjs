import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectBaseline,setVisitPair,hasPair,pairIssues,releaseAnalysisIssues,syntheticScope,rawRequirement} from '../src/analysis-readiness.js';
const plain=['BASELINE','V2','V3','V4'].map((code,i)=>({sequence:i+1,code,anchor:'enrollment',targetDayOffset:[0,14,28,56][i],requirements:i===2?[rawRequirement('audio'),rawRequirement('tongue')]:[]}));
test('baseline remaps all references without renaming visits or crossing another key',()=>{
 const config={visits:[{key:'baseline',order:1,name:'复测'},{key:'v1',order:2},{key:'v3',order:3,name:'入组'}],mappings:[{visitKeys:['baseline','v3']},{visitKeys:['v3','v1']}]};
 selectBaseline(config,'v3');
 assert.deepEqual(config.visits.map(v=>v.key),['v2','v1','baseline']);
 assert.equal(config.visits[2].name,'入组');
 assert.deepEqual(config.mappings.map(m=>m.visitKeys),[['v2','baseline'],['baseline','v1']]);
});
test('two triplets, separate V3 capture, safe reassignment and no automatic inference',()=>{
 const v=setVisitPair(plain,'V4');
 assert.deepEqual(v.map(t=>t.requirements.length),[3,0,2,3]);
 assert.deepEqual(pairIssues(v),[]);
 assert.equal(hasPair(plain),false);
 const edited=setVisitPair(v,'V3');
 assert.deepEqual(pairIssues(edited),[]);
 assert.equal(edited[3].requirements.length,3);
 assert.equal(hasPair(setVisitPair(edited,'')),false);
 assert.deepEqual(releaseAnalysisIssues(plain,{}),[]);
});
test('wrong visit order, repeats, optional visits, mismatched modality, incomplete roles and scope prevent readiness',()=>{
 const pair=()=>setVisitPair(plain,'V4');
 for(const patch of [{allowRepeat:true},{sequence:1},{required:false},{targetDayOffset:0}]){
  const p=pair();Object.assign(p[3],patch);assert(pairIssues(p).includes('pair_order'));
 }
 for(const patch of [{modality:'audio'},{sourceKind:'processed'},{pairRole:'baseline'}]){
  const p=pair();Object.assign(p[3].requirements[0].config,patch);assert(pairIssues(p).includes('pair_files'));
 }
 const p=pair();p[0].code='V1';assert(pairIssues(p).includes('pair_baseline'));
 const allowed={dataUse:{status:'configured',rules:{scope:syntheticScope}},blinding:{status:'not_applicable'}};
 assert.deepEqual(releaseAnalysisIssues(pair(),allowed),[]);
 allowed.dataUse.rules.scope+=' and other data';
 assert.deepEqual(releaseAnalysisIssues(pair(),allowed),['pair_scope']);
 assert.deepEqual(releaseAnalysisIssues(pair(),{}),['pair_scope','pair_blinding']);
});
