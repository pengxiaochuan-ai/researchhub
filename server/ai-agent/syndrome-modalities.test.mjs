import test from 'node:test';
import assert from 'node:assert/strict';
import {researchQuestion} from './research-question.mjs';
import {reviewOffers,reviewRoute} from './research-review-route.mjs';
const q='抑郁症患者中，舌象、语音和脑电 EEG 能否帮助区分肝郁气滞证和其他证型？请检索国内外研究，比较已有证据、局限和可验证的研究方向。';
const offer=content=>reviewOffers([{id:'u',role:'user',content}],[{userMessageId:'u',status:'failed',errorMessage:'HUB_TOPIC_EMPTY'}]).get('u');
test('natural discrimination question keeps population, syndrome and explicitly named measurement alternatives',()=>{
 const p=researchQuestion(q);
 assert.equal(p?.evidenceFocus,'syndrome-measures');
 assert.deepEqual(p.indexes,['europepmc','pubmed']);
 assert(p.terms[0].includes('liver qi stagnation')&&p.terms[2].includes('depression'));
 for(const key of ['tongue','voice','EEG'])assert(p.terms[1].includes(key));
 assert(!p.terms[1].includes('metabolomics'));
 assert.deepEqual(offer(q).terms,p.terms);
 assert.deepEqual(researchQuestion(p.topic).terms,p.terms);
 assert.equal(reviewRoute({text:q,networkIntent:{schema:'hub-network-intent.v1',enabled:false}}),null);
});
test('a single modality is never enlarged to include the others',()=>{
 for(const word of ['舌图','舌象','舌像']){
  const p=researchQuestion('请查找抑郁症肝郁气滞证的'+word+'客观辨识研究');
  assert(p?.terms[1].includes('tongue'));assert(!p.terms[1].includes('EEG'));
 }
});
test('no implicit expansion, private or unrecognized terms',()=>{
 for(const word of ['只看EEG','必须同时测量','非抑郁症','患者张某','我的研究','排除药物','未公开','病案号','fMRI','不要联网','仅限本地','仅限成人','脑电设备','孕妇','不使用语音','国内单中心']){
  assert.equal(offer(word+q),undefined,word);
 }
});
import {eligibleSyndromeBasis,discriminationEvidence,renderMeasurements} from './syndrome-measures.mjs';
const group='Patients with depression were classified into liver qi stagnation syndrome and other subtypes.';
const quote='Resting EEG was measured in patients.';
const src={id:'W1',coverage:'abstract',title:'Major depressive disorder and clinical subtypes',text:group+' '+quote};
const row={id:'W1',preprint:false,summary:'摘要提及脑电。',quote,methods:['脑电'],fields:[{field:'证候分组',quote:group,offset:0}]};
test('a signed, anchored classification method is not proof of discriminative performance',()=>{
 assert(eligibleSyndromeBasis(row,src));
 for(const s of [{...src,title:'A case report'},{...src,coverage:'metadata'},{...src,text:quote},{...src,text:'x'+src.text},{...src,id:'W2'}])assert(!eligibleSyndromeBasis(row,s));
 for(const r of [{...row,preprint:true},{...row,fields:[]},{...row,methods:['舌象']}])assert(!eligibleSyndromeBasis(r,src));
 const topic=researchQuestion(q).topic;
 const discrimination=discriminationEvidence(topic,[row],[{...src,title:'Case report of major depressive disorder'}]);
 const body=renderMeasurements({topic,rows:[row],linked:true,discrimination,direction:{focus:'change',ids:['W1']},counts:[]});
 assert.match(body,/病例报告/);assert.match(body,/同病异证/);assert.match(body,/舌象、语音/);
 assert.doesNotMatch(body,/同步|前后变化|干预有效/);
});

import {linkedFields,measureItem} from './syndrome-measures.mjs';
test('same-sentence grouping is counted once for new reviews and never reinterprets a pre-existing record',()=>{
 const topic='抑郁症肝郁气滞证脑电客观化';
 const quote='Patients with depression were classified into liver qi stagnation syndrome and other subtypes and underwent EEG recording.';
 const source={id:'W1',title:'EEG in depression with liver qi stagnation syndrome',coverage:'abstract',text:'Background. '+quote};
 const item={id:'W1',preprint:false,...measureItem(source,quote,topic,true)};
 const legacy={...item,fields:linkedFields(source,item,false)};
 assert.deepEqual(legacy.fields,[]);
 assert.deepEqual(discriminationEvidence(topic,[legacy],[source]).comparison,[]);
 const row={...item,fields:linkedFields(source,item)};
 assert.deepEqual(discriminationEvidence(topic,[row],[source]).comparison,['W1']);
 assert.equal(row.fields[0].offset,12);
 assert.equal(eligibleSyndromeBasis(row,{...source,text:quote}),false);
 assert.equal(eligibleSyndromeBasis({...row,preprint:true},source),false);
 assert.equal(eligibleSyndromeBasis(row,{...source,title:'Case report of depression'}),false);
});
