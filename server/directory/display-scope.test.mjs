import test from 'node:test';
import assert from 'node:assert/strict';
import {projectDirectory,visibleDirectoryFacts,approvedDirectoryFacts,facetDirectory,listDirectory,mapDirectory,directoryRevision} from './read-model.mjs';
import {projectOverviewMetrics} from '../hub/metrics.mjs';

const scope={tenantId:'rh-kb-local-b0e2af9d-tenant',hubKey:'lingshu-xinyu'};
const teams=['rhde-af6f5f0913104f50827d550ec384159d','rhde-05bfbbbbd5724a17bf6ba9181f81d001','rhde-4e90f4fe7df24c0aaeecddd448e652ee'];
const people=['rhde-c0357ffd7af14dcb9955a5b9d55b7c30','rhde-445730ab45ba414baa3fcbbd2b26fa4a','rhde-ee5525c10d204ca1b9e2100a91f9bc35'];
const orgs=['rhde-9dc1226e5bf845ca86db007c588a368c','rhde-e739dec1d24c47d8a5b19030a0e2563e','rhde-3fa1454c37ea4767a732d4af1f72d7f5','rhde-e022fefa08b24c32b9475b3db9ea86fe'];
const known=[...teams,...people,...orgs];
const query={page:1,pageSize:10,sort:'relevance'};

function fixture(){
 const entities=[],heads=[];
 function add(entityId,kind,payload,relatedEntityId=null){
  const id=String(heads.length);
  heads.push({id,entityId,kind,relatedEntityId,payload,assertionKey:id,revision:1,hash:id,
   decision:{version:1,decision:'approve',audience:'public',expiresAt:null,createdAt:'2026-11-07T10:00:00.000Z'},
   sources:[{available:true,fingerprint:'source'}]});
 }
 for(const [kind,ids] of Object.entries({team:teams,researcher:people,organization:orgs})){
  for(const id of [...ids,kind]){
   entities.push({id,kind});
   add(id,'profile',{name:id===kind?'合成材料科研团队':'已更名',directions:[id===kind?'材料科学':'隔离方向']});
  }
 }
 for(const e of ['team',...teams])add(e,'affiliation',{current:true},'organization');
 for(const e of orgs)add('researcher','affiliation',{current:true},e);
 for(const e of teams)add('researcher','team_member',{memberRole:'lead',current:true},e);
 for(const e of people)add(e,'team_member',{memberRole:'lead',current:true},'team');
 add('team','collaboration',{current:true},teams[0]);
 return {...scope,entities,heads};
}
for(const audience of ['public','tenant'])test('isolated identities and links stay out of '+audience+' directory, facets, search, maps and totals',()=>{
 const g=fixture(),before=structuredClone(g);
 for(const kind of ['team','researcher','organization']){
  const rows=projectDirectory(g,audience,{kind});
  assert.deepEqual(rows.map(r=>r.id),[kind]);
  assert.equal(rows[0].name,'合成材料科研团队');
  for(const id of known)assert(!JSON.stringify(rows).includes(id));
  if(kind==='team'){
   assert.deepEqual(rows[0].leads,[]);
   assert.equal(rows[0].organization.id,'organization');
   assert.equal(mapDirectory(rows,query,directoryRevision(g)).matchedTeamCount,1);
   assert.equal(listDirectory(rows,{...query,q:'已更名'},directoryRevision(g)).pagination.totalItems,0);
   assert(!JSON.stringify(facetDirectory(rows,query)).includes('隔离方向'));
  }
  if(kind==='researcher'){
   assert.deepEqual(rows[0].teams,[]);
   assert.deepEqual(rows[0].affiliations,[]);
  }
 }
 assert(visibleDirectoryFacts(g,audience).every(f=>!known.includes(f.entityId)&&!known.includes(f.relatedEntityId)));
 assert.equal(approvedDirectoryFacts(g,audience).length,g.heads.length);
 assert.equal(projectOverviewMetrics([],g).institutions.value,1);
 assert.equal(projectOverviewMetrics([],g).researchers.value,1);
 assert.deepEqual(g,before);
});
test('only registered tenant, hub, entity kind and key determine visibility, not text or history',()=>{
 for(const change of [{tenantId:'other'},{hubKey:'other'}]){
  const g={...fixture(),...change};
  assert.equal(projectDirectory(g,'tenant').length,teams.length+1);
  assert.equal(projectDirectory(g,'public',{kind:'researcher'}).length,people.length+1);
 }
 const g=fixture();
 g.entities.find(e=>e.id===teams[0]).kind='organization';
 assert(projectDirectory(g,'public',{kind:'organization'}).some(e=>e.id===teams[0]));
 g.heads.find(f=>f.entityId==='team'&&f.kind==='profile').decision.decision='revoke';
 assert.deepEqual(projectDirectory(g,'tenant'),[]);
});
test('a retained team loses only its known rehearsal ranking until actual evidence replaces it',()=>{
 const g=fixture(),id='rhde-19ccf8f5caa84034b0dea6a897a0b43b';
 g.entities.find(e=>e.id==='team').id=id;
 const h=g.heads.find(f=>f.entityId==='team'&&f.kind==='profile');
 h.entityId=id;
 h.payload.hubMatch={status:'CONFIRMED',tier:'HIGH_RELEVANCE',reason:'合成清单第5条：针灸情志主题，仅本机合成验证。'};
 assert.deepEqual(projectDirectory(g,'public')[0].relevance,{tier:null,label:null,reason:null});
 h.payload.hubMatch.reason='本领域已审核的研究方向';
 assert.equal(projectDirectory(g,'public')[0].relevance.tier,'HIGH_RELEVANCE');
});
test('December tenant rehearsal keeps approved facts while hiding its own linked member and institution',()=>{
 const g=fixture(),team=teams[2],lead=people[2],org=orgs[3];
 for(const h of g.heads){
  if(h.entityId===team&&h.kind==='affiliation')h.relatedEntityId=org;
  if(h.entityId===lead&&h.kind==='team_member')h.relatedEntityId=team;
  if([team,lead,org].includes(h.entityId))h.decision.audience='tenant';
 }
 const approved=approvedDirectoryFacts(g,'tenant');
 assert(approved.some(f=>f.entityId===lead&&f.relatedEntityId===team));
 assert(approved.some(f=>f.entityId===team&&f.relatedEntityId===org));
 for(const kind of ['team','researcher','organization']){
  const displayed=projectDirectory(g,'tenant',{kind});
  assert.deepEqual(displayed.map(r=>r.id),[kind]);
  assert.deepEqual(displayed,projectDirectory(g,'public',{kind}));
 }
 assert.deepEqual(approvedDirectoryFacts(g,'tenant'),approved);
});
