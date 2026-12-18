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
