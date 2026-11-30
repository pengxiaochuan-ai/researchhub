import test from 'node:test';
import assert from 'node:assert/strict';
import {opportunityReference,opportunityCreationScope,opportunityProjectUrl,opportunityDetailUrl,checkedOpportunity,prefillOpportunity,safeOriginSource} from '../src/opportunity-project-origin.js';
import {readResearchProjectRoute} from '../src/research-projects-session.js';
import {discoveryHref} from '../src/hub-discovery-session.js';
import {createProjectPreparation,projectPreparationHash} from '../src/project-preparation-session.js';
const ref={hubKey:'synthetic-hub',opportunityId:'opportunity-1',version:1};
const values={title:'Synthetic title',question:'Synthetic question',researchType:'',hubKey:ref.hubKey,pico:{p:'',i:'',c:'',o:''}};
const source={id:ref.opportunityId,version:1,title:'Source title',question:'Source question',summary:'Source summary',gap:'Source gap',tags:['synthetic'],evidence:[{label:'Synthetic reference',url:'https://example.org/source'}]};
test('source creation links round trip exact reference and current detail retains actual Hub',()=>{
 const url=new URL(opportunityProjectUrl(ref),'https://hub.test');
 assert.deepEqual(readResearchProjectRoute('q01',url.search),{kind:'creation',id:null,sourceOpportunity:ref});
 assert.equal(new URL(opportunityDetailUrl(ref),'https://hub.test').searchParams.get('hubKey'),ref.hubKey);
 assert.equal(new URL(discoveryHref(ref.opportunityId,ref.hubKey),'https://hub.test').searchParams.get('hubKey'),ref.hubKey);
 assert.throws(()=>discoveryHref(ref.opportunityId,'../hub'));
});
test('partial, duplicated, forged, ambiguous and invalid version origin routes cannot open creation',()=>{
 const good=new URL(opportunityProjectUrl(ref),'https://hub.test').search;
 for(const suffix of ['&projectIntentId=project','&sourceHubKey=second','&sourceOpportunityId=second','&sourceOpportunityVersion=2','&opportunityOrigin=fake'])assert.throws(()=>readResearchProjectRoute('q01',good+suffix));
 for(const query of ['?researchCreation=1&sourceHubKey=synthetic-hub','?researchCreation=1&sourceOpportunityId=one','?researchCreation=1&sourceOpportunityVersion=1'])assert.throws(()=>readResearchProjectRoute('q01',query));
 for(const version of ['0','-1','1.5','01','1e2','9007199254740992',''])assert.throws(()=>readResearchProjectRoute('q01',good.replace('sourceOpportunityVersion=1','sourceOpportunityVersion='+version)));
 for(const invalid of [{...ref,title:'forged'},{...ref,hubKey:'../hub'},{...ref,opportunityId:'../private'},{...ref,version:'1'}])assert.throws(()=>opportunityReference(invalid));
 assert.deepEqual(readResearchProjectRoute('q01','?researchCreation=1'),{kind:'creation',id:null});
});
test('verified prefill never invents type/PICO or replaces manual edits, and a new source is explicit',()=>{
 const checked=checkedOpportunity(source,ref),blank={title:'',question:'',hubKey:'',researchType:'',pico:{p:'manual population',i:'',c:'',o:''}};
 const defaults=prefillOpportunity(blank,checked);assert.equal(defaults.title,source.title);assert.equal(defaults.question,source.question);assert.equal(defaults.hubKey,ref.hubKey);assert.equal(defaults.researchType,'');assert.deepEqual(defaults.pico,blank.pico);
 const manual={...defaults,title:'Manual title',question:'Manual question'};assert.deepEqual(prefillOpportunity(manual,{...checked,title:'Changed',question:'Changed'},checked),manual);
 assert.throws(()=>checkedOpportunity({...source,version:2},ref),e=>e.code==='OPPORTUNITY_ORIGIN_CHANGED'&&e.currentSource.version===2);
 assert.throws(()=>checkedOpportunity({...source,id:'other',version:2},ref),e=>!e.currentSource);
});
test('snapshot external links exclude script, insecure transport and embedded credentials',()=>{
 for(const url of ['javascript:alert(1)','data:text/plain,x','http://example.org','https://user:pass@example.org','/api/private'])assert.equal(safeOriginSource(url),null);
 assert.equal(safeOriginSource('https://example.org/source'),'https://example.org/source');
});
function preparationFixture(){
 const storage=new Map(),calls=[],actor={actorId:'synthetic-owner',authVersion:1,route:'/pages/q01/'},saved={id:'project-source',version:1,...values,study:null,opportunityOrigin:{...checkedOpportunity(source,ref),capturedAt:'2026-11-30T00:00:00Z'}};let lose=true;
 const store={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 const request=async(path,options={})=>{calls.push({path,...options});if(options.method){if(lose)throw Object.assign(Error('lost response'),{unknown:true});return{item:saved,capabilities:{canEdit:true},creationGroups:[]};}return{item:saved,capabilities:{canEdit:true},creationGroups:[]};};
 const flow=(reference=ref,extra={})=>createProjectPreparation({request,storage:store,scope:()=>actor,key:()=> 'source-request-key',...(reference?{creationScope:opportunityCreationScope(reference)}:{}),...extra});
 return{storage,calls,saved,flow,allow:()=>{lose=false;}};
}
test('origin proof scopes are unique by Hub/id/version, never borrow ordinary creation or another source',async()=>{
 const f=preparationFixture(),a=f.flow(),v={...values,sourceOpportunity:ref};await assert.rejects(a.start({mode:'draft',values:v}));
 assert(a.pending());assert.equal(f.flow({...ref,version:2}).pending(),null);assert.equal(f.flow({...ref,hubKey:'other-hub'}).pending(),null);assert.equal(f.flow({...ref,opportunityId:'other'}).pending(),null);assert.equal(f.flow(null).pending(),null);
 const serialized=[...f.storage.values()].join('');assert(!serialized.includes(values.title));assert(!serialized.includes('sourceOpportunity'));assert(!serialized.includes(source.summary));
 const normal=f.flow(null);await assert.rejects(normal.start({mode:'draft',values}));assert.equal(f.storage.size,2);f.allow();await f.flow().retryOriginal(v);assert.equal(f.storage.size,1);assert(f.flow(null).pending());
});
test('refresh retry reconstructs exact source reference hash and rejects source substitution without writes',async()=>{
 const f=preparationFixture(),v={...values,sourceOpportunity:ref};await assert.rejects(f.flow().start({mode:'draft',values:v}));const original=f.calls[0].body,proof=f.flow().pending();
 assert.deepEqual(original.sourceOpportunity,ref);assert.equal(await projectPreparationHash(original),proof.requestHash);
 const refreshed=f.flow();const count=f.calls.length;await assert.rejects(refreshed.retryOriginal({...v,sourceOpportunity:{...ref,version:2}}),/内容与上次提交不一致/);assert.equal(f.calls.length,count);
 f.allow();await refreshed.retryOriginal(v);assert.deepEqual(f.calls.findLast(c=>c.method).body,original);assert.equal(f.storage.size,0);
});
test('ordinary PATCH never includes source ref, origin snapshots or forged source content',async()=>{
 const f=preparationFixture();f.allow();await f.flow(null,{projectId:f.saved.id}).start({mode:'draft',values:{...values,sourceOpportunity:ref,opportunityOrigin:{title:'forged'}},item:f.saved,dirty:true});
 const update=f.calls.find(c=>c.method==='PATCH');assert(update);assert.equal(update.body.sourceOpportunity,undefined);assert.equal(update.body.opportunityOrigin,undefined);assert.equal(update.body.expectedVersion,1);
});
