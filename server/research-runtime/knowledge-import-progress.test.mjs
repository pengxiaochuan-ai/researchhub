import assert from 'node:assert/strict';
import test from 'node:test';
import {createKnowledgeImportProgress} from './knowledge-import-progress.mjs';

test('reports PDF ranges only under the matching native claim and returns normalized stages', async () => {
  const {attach, report}=createKnowledgeImportProgress();
  const rows=new Map();
  const queue={
    progress({taskId},stage,progress){ rows.set(taskId,{id:taskId,status:'processing',stage,progress}); },
    status(){ return [...rows.values()]; },
    async process(taskId){
      const claim={taskId};
      await this.progress(claim,'parsing',45);
      await report(taskId==='large'?144:2,taskId==='large'?452:2);
    },
  };
  attach(queue);
  await report(50,100);
  assert.deepEqual(await queue.status(),[]);
  await Promise.all([queue.process('large'),queue.process('small')]);
  const byId=Object.fromEntries((await queue.status()).map(row=>[row.id,row]));
  assert.deepEqual([byId.large.stage,byId.large.parsedPages,byId.large.totalPages],['parsing',144,452]);
  assert.deepEqual([byId.small.parsedPages,byId.small.totalPages],[2,2]);
  rows.set('large',{...rows.get('large'),status:'failed'});
  await queue.progress({taskId:'small'},'creating_draft',85);
  assert.deepEqual((await queue.status()).map(row=>row.stage),['failed','indexing']);
});
