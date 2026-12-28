import test from 'node:test';
import assert from 'node:assert/strict';
import {researchPlanEdits,isResearchPlanDirty,keepResearchPlanEditBase} from '../src/research-plan-form.js';
const pico={question:'研究问题？',p:'人群',i:'干预',c:'对照',o:'结局'}, base={pico,editor:'原稿'};
test('every PICO field invalidates the previous protocol, even without group changes',()=>{
 for(const key of Object.keys(pico)){
  const next={...pico,[key]:'新的研究假设'};
  const result=researchPlanEdits(next,base.editor,base);
  assert.deepEqual(result.fields,[key]);
  assert.equal(result.mixed,false);
  assert.equal(result.editorChanged,false);
  assert(isResearchPlanDirty(next,base.editor,base));
 }
});
test('simultaneous unsaved edits, selective recovery and new-version protection',()=>{
 const next={...pico,p:'肝郁气滞证组',o:'EEG 特征'};
 const edits=researchPlanEdits(next,'修订',base);
 assert.deepEqual(edits.fields,['p','o']);assert(edits.mixed);
 assert(keepResearchPlanEditBase(isResearchPlanDirty(next,'修订',base),8,{sourceStatus:'current',version:9}));
 assert.deepEqual(researchPlanEdits(pico,'修订',base),{fields:[],editorChanged:true,mixed:false});
 assert.deepEqual(researchPlanEdits(next,base.editor,base),{fields:['p','o'],editorChanged:false,mixed:false});
 assert(!isResearchPlanDirty({...pico},base.editor,base));
});
