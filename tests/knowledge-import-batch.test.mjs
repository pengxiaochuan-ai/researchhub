import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareImportBatch,parseRecentBatch} from '../src/knowledge-reuse/pages/knowledge/knowledge-import-batch.ts';

test('only identical content within the same format is skipped and original labels stay aligned',async()=>{
 const files=[new File(['ab'],'甲.pdf'),new File(['ab'],'乙.PDF'),new File(['zz'],'甲.pdf'),new File(['ab'],'甲.txt')];
 const batch=await prepareImportBatch(files);
 assert.deepEqual(batch.selected,[files[0],files[2],files[3]]);
 assert.deepEqual(batch.names,['甲.pdf（文件 1）','甲.pdf（文件 3）','甲.txt']);
 assert.deepEqual(batch.skipped,['乙.PDF 与 甲.pdf（文件 1） 内容相同，已跳过。']);
 assert(!batch.unchecked);
});
test('a digest error never silently drops a file',async()=>{
 const broken=new File(['ab'],'a.pdf');broken.arrayBuffer=async()=>{throw Error('not readable');};
 const batch=await prepareImportBatch([broken,new File(['ab'],'b.pdf')]);
 assert(batch.unchecked);assert.equal(batch.selected.length,2);
});
test('cached names cannot prescribe status, document ids or arbitrary links',()=>{
 const raw={taskIds:['f'],filenames:{f:'/unsafe/合成.pdf'},skipped:[],docId:'untrusted',status:'complete'};
 assert.deepEqual(parseRecentBatch(JSON.stringify(raw)),{taskIds:['f'],filenames:{f:'合成.pdf'},skipped:[]});
 for(const taskIds of [['missing'],['f','f'],['../x'],[],null])assert.equal(parseRecentBatch(JSON.stringify({...raw,taskIds})),null);
});

test('pre-queue failures survive refresh with names and known categories, never server errors or document authority',async()=>{
 const {rejectedImport}=await import('../src/knowledge-reuse/pages/knowledge/knowledge-import-batch.ts');
 assert.equal(rejectedImport('坏件.pdf','附件内容不是受支持的安全文件格式').reason,'unsafe');
 const rejected=[rejectedImport('/x/破损.pdf','附件扩展名与服务端检测到的文件签名不一致'),rejectedImport('另一个.pdf','PRIVATE-raw')];
 assert.deepEqual(rejected,[{filename:'破损.pdf',reason:'format'},{filename:'另一个.pdf',reason:'other'}]);
 for(const taskIds of [[],['queued']]){
  const batch=parseRecentBatch(JSON.stringify({taskIds,filenames:{queued:'成功.pdf'},skipped:[],rejected:rejected.map(r=>({...r,docId:'evil',error:'PRIVATE-raw'}))}));
  assert.deepEqual(batch.rejected,rejected);assert.deepEqual(batch.taskIds,taskIds);assert(!/evil|PRIVATE/.test(JSON.stringify(batch)));
 }
 for(const change of [{reason:'bad'},{filename:null},{filename:''}])assert.equal(parseRecentBatch(JSON.stringify({taskIds:[],filenames:{},rejected:[{...rejected[0],...change}]})),null);
 assert.equal(parseRecentBatch(JSON.stringify({taskIds:[],filenames:{},rejected:Array(21).fill(rejected[0])})),null);
});
test('OCR spacing review identifies only a source page, never inserts inferred spaces or changes a code',async()=>{
 const {spacingReviewPage}=await import('../src/knowledge-reuse/pages/knowledge/knowledge-document-view.ts');
 const text='## 第 1 页\n\nA   B\n\n## 第 2 页\n\nOCRTEST1218syntheticcodeWAVE496';
 assert.equal(spacingReviewPage(text),2);
 assert.equal(spacingReviewPage(text.replace('OCRTEST1218syntheticcodeWAVE496','OCR TEST 1218 synthetic code WAVE 496')),null);
 for(const value of ['OCRTEST1218syntheticcodeWAVE496','## 第 2000 页\n\nOCRTEST1218syntheticcodeWAVE496','## 第 1 页\n\n1234567890123456789'])assert.equal(spacingReviewPage(value),null);
});
