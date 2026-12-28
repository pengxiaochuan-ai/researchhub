import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readScopedOverview} from './scoped-overview.mjs';
import {parseAssetOverviewQuery} from '../../scripts/research-assets-overview-local.mjs';
import {presentAssetOverview} from '../../scripts/research-assets-overview.mjs';
import {readAssetOverview,assertAssetOverview} from '../../src/research-assets-overview.js';
import {assertCatalogAssetDetail,readCatalogListLocation} from '../../src/research-assets-catalog-session.js';
import {assertAssetPreviewExtras} from '../../src/research-assets-views.js';

const user={tenantId:'tenant',accountId:'actor',authVersion:3,role:'tenant_admin'};
const a={studyGroupId:'group',researchProjectId:'a'};
const b={studyGroupId:'group',researchProjectId:'b'};
const assetId=id=>'rhab-00000000-0000-4000-8000-'+id.repeat(12);
const selected={...a,selectedAssetId:assetId('a'),selectedVersion:'1'};
function fixture(){
 const account={...user,id:user.accountId,isTenantAdmin:true,status:'active',tenant:{status:'active'}};
 const loaded=[],checked=[],denied=new Set();
 const tx={
  account:{findFirst:async()=>account},
  researchProject:{findFirst:async({where})=>{
   checked.push(where.id);
   return denied.has(where.id)?null:{id:where.id,name:'Study '+where.id};
  }},
  $executeRawUnsafe:async sql=>{assert.match(sql,/^SELECT set_config/);}
 };
 const state={valid:true,fail:false};
 const loadRecords=async(connection,p,assertSources)=>{
  assert.equal(connection,tx);
  loaded.push(p.researchProjectId);
  if(state.fail)throw Object.assign(Error('unavailable'),{status:503});
  const {tenantId,studyGroupId,researchProjectId}=p;
  const createdAt='2026-12-22T12:00:00.000Z';
  return [{
   registry:{tenantId,studyGroupId,researchProjectId,ownerAccountId:p.accountId,
    assetId:assetId(researchProjectId),kind:'publication',workingVersionNo:1,workingState:'approved',
    revision:1,ownerName:'Owner',createdAt,updatedAt:createdAt},
   policies:[{version:1,metadata:{title:'Sample '+researchProjectId,summary:'Summary',domains:[]},
    sourceKind:'artifact',sourceBindings:[],sourceValid:await assertSources(),createdAt}],
   family:{family:'business',maxVersions:2147483647},events:[],grants:[]
  }];
 };
 const request=query=>readScopedOverview({user,tx,parsed:parseAssetOverviewQuery(query),
  projects:[{scope:a,canCreate:true},{scope:b,canCreate:false}],context:async()=>{},loadRecords,
  assertSources:async()=>state.valid});
 return {request,loaded,checked,account,denied,state};
}

test('A01 filtered reads retain the global authorization revision and picker while checking sources for exactly one study',async()=>{
 const {request,loaded,checked}=fixture();
 const one=await request(a);
 assert.deepEqual(checked,['a','b']);assert.deepEqual(loaded,['a']);
 const all=await request({});
 assert.deepEqual(loaded,['a','a','b']);
 assert.deepEqual(one.scopes,all.scopes);assert.deepEqual(one.creationScopes,all.creationScopes);
 assert.equal(one.identityRevision,all.identityRevision);
 assert.deepEqual(one.catalog.items,all.catalog.items.filter(r=>r.assetScope.researchProjectId==='a'));
 assert.deepEqual(one.contexts,all.contexts.filter(r=>r.assetScope.researchProjectId==='a'));
 assert.equal(one.catalog.total,1);assert.equal(all.catalog.total,2);
 assert.equal(one.recommendations.total,1);assert.equal(all.recommendations.total,2);
});

test('A01 row selection uses one native preview without body or a second source read across all preview tabs',async()=>{
 const {request,loaded}=fixture();
 for(const previewTab of ['basic','versions','citations','relations']){
  const route=readCatalogListLocation('?'+new URLSearchParams({...selected,previewTab}));
  const result=await readAssetOverview({user,route,fetchImpl:async url=>{
   const q=new URL(url,'https://example.test').searchParams;
   assert.equal(q.get('previewTab'),previewTab);
   return Response.json(await request(q));
  }});
  const v=assertCatalogAssetDetail(result.selectedPreview,{scope:a,assetId:assetId('a'),versionNo:1},{preview:true});
  assertAssetPreviewExtras(v,previewTab,a);
  assert.equal(v.identityRevision,result.contexts[0].identityRevision);
  assert(!Object.hasOwn(v,'contentMd'));
  assert.equal(v.state,'approved');
 }
 assert.deepEqual(loaded,['a','a','a','a']);
 assert(!Object.hasOwn(await request(selected),'selectedPreview'));
});

test('A01 validates selected scope, version, actor and recovery on each fresh request',async()=>{
 const {request,state,account,denied,loaded}=fixture();
 const query={...selected,previewTab:'basic'};
 await request(query);
 await assert.rejects(request({...query,selectedAssetId:assetId('b')}),{status:404});
 await assert.rejects(request({...query,selectedVersion:'2'}),{status:404});
 state.valid=false;
 await assert.rejects(request(query),{status:404});
 state.valid=true;state.fail=true;
 await assert.rejects(request(query),{status:503});
 state.fail=false;
 const recovered=await request(query);
 assert.equal(recovered.selectedPreview.id,assetId('a'));
 const route=readCatalogListLocation('?'+new URLSearchParams(query));
 assert.throws(()=>assertAssetOverview(recovered,{user:{...user,accountId:'other'},route}),{status:409});
 for(const patch of [{tenantId:'other'},{studyGroupId:'other'},{researchProjectId:'b'},
                     {identityRevision:'b'.repeat(64)},{contentMd:'untrusted'},{version:2}]){
  const invalid={...recovered,selectedPreview:{...recovered.selectedPreview,...patch}};
  assert.throws(()=>assertAssetOverview(invalid,{user,route}),{status:409});
 }
 denied.add('a');const count=loaded.length;
 await assert.rejects(request(query),{status:403});
 assert.equal(loaded.length,count);
 account.authVersion++;
 await assert.rejects(request(b),{status:401});
 assert.equal(loaded.length,count);
});

test('A01 fails closed on incomplete target study and malformed preview query',()=>{
 const part={scope:a,identityRevision:'hash',scopeOnly:true};
 for(const studyFilter of [null,a])assert.throws(()=>presentAssetOverview({parts:[part],user,studyFilter}),{status:409});
 for(const input of [{...selected,previewTab:'body'},{...a,previewTab:'basic'},
  {selectedAssetId:assetId('a'),selectedVersion:'1',previewTab:'basic'}]){
  assert.throws(()=>parseAssetOverviewQuery(input),{status:400});
 }
});
