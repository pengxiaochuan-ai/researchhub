import test from 'node:test';
import assert from 'node:assert/strict';
import {historyHref,historyProjects,historyPage,historyBody,historyActionClient} from '../src/agent-history-search.js';
import {readArticleAiRoute,resolveHubAiScope} from '../src/article-ai-session.js';
import {safeAuthenticatedReturnTo} from '../src/route-context.js';
import {safeSessionReturn} from '../src/session-lifecycle.js';
import {createKnowledgeClient} from '../src/knowledge-session.js';

const user={studyGroups:['A','B'].map(id=>({id,name:'组'+id,researchProjects:[{id:'p'+id,name:'同名课题'}]}))};
const scope={studyGroupId:'B',researchProjectId:'pB'};
const hub={id:'second',kind:'hub',title:'问题',...scope};
const projects=historyProjects(user);
const article={...hub,kind:'article',recordId:'pmc-PMC123',recovery:{requestKey:'abcdefgh',inputHash:'1'.repeat(64)}};
const parse=url=>readArticleAiRoute(url.split('?')[1]);

test('all personal scopes, identical project names, and exact-pair validation',()=>{
 assert.equal(projects.size,2);
 assert.notEqual(...[...projects.values()].map(p=>p.label));
 assert.deepEqual(historyBody(2,'  ',undefined),{page:2,limit:20});
 assert.deepEqual(historyBody(1,'  关键词  ',[...projects.values()][1]),{page:1,limit:20,keyword:'关键词',...scope});
 assert.equal(historyPage({items:[hub],page:1,hasMore:false},projects,1).items[0].id,'second');
 for(const row of [{...hub,studyGroupId:'A'},{id:'unscoped'}, {...hub,id:'bad/entry'}]){
   assert.throws(()=>historyPage({items:[row],page:1,hasMore:false},projects,1));
 }
 assert.throws(()=>historyPage({items:[hub],page:1,hasMore:false},projects,1,[...projects.values()][0]));
});
test('history switches scope without visit/report leakage and survives sign-in',()=>{
 for (const row of [hub,article]){
  const href=historyHref(row),route=parse(href);
  assert.equal(route.kind,row.kind);
  assert.deepEqual(resolveHubAiScope(user,route),scope);
  assert.equal(resolveHubAiScope({studyGroups:user.studyGroups.slice(0,1)},route),null);
  assert.equal(safeSessionReturn(href),href);
  assert.equal(safeAuthenticatedReturnTo(href),href);
  assert.equal(route.sessionId??route.articleSessionId,row.id);
  if(row===article)assert.deepEqual(route.recovery,row.recovery);
  for (const bad of ['&studyGroupId=A','&uploadStudyId=other','&reportQa=1','&articleSessionId=x']){
   assert.equal(parse(href+bad).kind,'invalid');
  }
 }
});
test('keywords stay out of URLs and edits use the row scope',async()=>{
 const calls=[],fetchImpl=async(path,options)=>{calls.push({path,...options});return Response.json({});};
 const client=createKnowledgeClient({scope:()=>({studyGroupId:'A',researchProjectId:'pA'}),fetchImpl});
 await client.post('/sessions/hub-source/history/search',historyBody(1,'试验'));
 await historyActionClient(hub,fetchImpl).patch('/sessions/second/history-action',{action:'pin',pinned:true});
 assert.equal(calls[0].path,'/api/sessions/hub-source/history/search');
 assert.equal(JSON.parse(calls[0].body).keyword,'试验');
 assert.equal(calls[1].headers['X-Study-Group-Id'],'B');
 assert.equal(calls[1].headers['X-Research-Project-Id'],'pB');
});
