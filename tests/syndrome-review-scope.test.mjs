import test from 'node:test';
import assert from 'node:assert/strict';
import {broaderMeasurementQuestion as q} from '../src/syndrome-review-scope.js';
const d={methods:['舌象','语音','脑电'],comparison:[]};
const review={evidenceFocus:'syndrome-measures',discrimination:d};
const r={date:null,designs:[],indexes:['europepmc','pubmed'],limit:10,topic:'抑郁症肝郁气滞证舌象、语音、脑电客观化'};
test('measurement expansion cannot invent disease or forward free text',()=>{
 assert.equal(q(review,{current:r}),'国内外关于抑郁症肝郁气滞证的客观化研究进展如何？');
 assert.equal(q(review,{current:{...r,topic:r.topic.slice(3)}}),'国内外关于肝郁气滞证的客观化研究进展如何？');
 for(const delta of [{date:{}},{designs:['rct']},{indexes:['pubmed']},{topic:'test'+r.topic},{limit:15}])assert.equal(q(review,{current:{...r,...delta}}),null);
 for(const delta of [{partial:true},{discrimination:null},{discrimination:{...d,comparison:['W1']}}])assert.equal(q({...review,...delta},{current:r}),null);
});
test('deduplication alone is allowed, but incomplete sources or other exclusions do not suggest expanding',()=>{
 const receipt={status:'complete',total:3,returned:3,omitted:0};
 const result={...review,partial:true,exclusions:{重复题录:3},counts:[receipt,receipt]};
 assert(q(result,{current:r}));
 assert.equal(q({...result,counts:[receipt,{...receipt,status:'failed'}]},{current:r}),null);
 assert.equal(q({...result,exclusions:{重复题录:2,未核对:1}},{current:r}),null);
});
