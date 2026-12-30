import test from 'node:test';
import assert from 'node:assert/strict';
import {readResearchProjectRoute,hubProjectUrl,projectHubChoice} from '../src/research-projects-session.js';
import {safeSessionReturn} from '../src/session-lifecycle.js';
import {createAuthClient} from '../src/auth-session.js';
import {publicationRequest} from '../src/hub-source-api.js';
import {clinicalRegistryOptions,filterClinicalRegistries,recruitmentLocations} from '../src/clinical-registry-filters.js';

test('only active choices seed Q01; re-open, opportunity and direct entry win over domain hints',()=>{
 const hubs=[{hubKey:'a'},{key:'b'}];
 for(const key of ['a','b']){
  const path=hubProjectUrl('o01','?hubKey='+key);
  assert.equal(safeSessionReturn(path),path);
  const search=path.slice(path.indexOf('?'));
  assert.equal(projectHubChoice(hubs,readResearchProjectRoute('q01',search).hubKey),key);
  assert.equal(readResearchProjectRoute('q01',search+'&projectIntentId=saved').hubKey,undefined);
  const source=readResearchProjectRoute('q01',search+'&sourceHubKey=original&sourceOpportunityId=opp-abcd&sourceOpportunityVersion=1');
  assert.equal(source.sourceOpportunity.hubKey,'original');assert(!source.hubKey);
 }
 assert.equal(projectHubChoice(hubs,'expired'),'');
 assert.equal(hubProjectUrl('r01',''),'/pages/q01/?researchCreation=1&hubKey=lingshu-xinyu');
 assert.throws(()=>readResearchProjectRoute('q01','?researchCreation=1&hubKey=a&hubKey=b'));
 assert.equal(readResearchProjectRoute('q01','?researchCreation=1').hubKey,undefined);
});
test('anonymous paper reader never probes /me or member API; denied members do not fall back',async t=>{
 const calls=[];
 const fetchImpl=async path=>{calls.push(path);return new Response(JSON.stringify({user:null}))};
 const reader=createAuthClient({tenantSlug:'tenant',publicReader:true,fetchImpl});
 assert.equal(await reader.me(),null);
 t.mock.method(globalThis,'fetch',async path=>{calls.push(path);return new Response('{}',{status:path.includes('/member/')?403:200})});
 await publicationRequest(null,'publications?limit=20');
 await assert.rejects(publicationRequest({mode:'real',id:'member',authenticated:true},'publications?limit=20'),{status:403});
 assert.deepEqual(calls,['/api/auth/reader','/api/hub-sources/publications?limit=20','/api/hub-sources/member/publications?limit=20']);
});
test('recruitment is distinct from registration and only approved fields are filterable',()=>{
 const recruitment={status:{value:'尚未开始'},sites:[{province:{value:'北京'},city:{value:''}}]};
 const row={studySummaryStatus:'approved',studySummary:{recruitment}};
 const pending={...row,studySummaryStatus:'pending_review'};
 assert.deepEqual(recruitmentLocations(recruitment),['北京 · 市区县未披露']);
 assert.deepEqual(clinicalRegistryOptions([pending,row]).recruitment,['尚未开始']);
 assert.deepEqual(filterClinicalRegistries([pending,row],{recruitment:'尚未开始'}),[row]);
});
