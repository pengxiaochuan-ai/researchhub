import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewPapers} from './review-papers.mjs';
test('candidate projections are bounded public index records without metadata masquerading as abstracts',()=>{
 const base={id:'W1',title:'Title',text:'Text',index:'pubmed',coverage:'abstract',url:'https://pubmed.ncbi.nlm.nih.gov/1234/',secret:'private'};
 const data=reviewPapers([base,{...base,id:'W2',index:'trials',url:'https://clinicaltrials.gov/study/NCT12345678',coverage:'registry'},
  {...base,id:'W3',index:'europepmc',url:'https://europepmc.org/article/MED/187',coverage:'metadata'}]);
 assert.deepEqual(data.map(i=>i.abstract),['Text','','']);assert.equal(data[1].registry,true);
 assert(!JSON.stringify(data).includes('private'));
 for(const change of [{url:'https://pubmed.ncbi.nlm.nih.gov/1234/?secret'},{url:'https://localhost/'},{index:'constructor'},{text:'X'.repeat(6001)}])
  assert.deepEqual(reviewPapers([{...base,...change}]),[]);
});
