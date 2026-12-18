import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createDirectoryService} from './commands.mjs';
import {buildAdminVerification} from './admin-verification.mjs';
import {createDirectoryClient} from '../../src/directory-session.js';

const user={accountId:'admin',tenantId:'tenant',authVersion:1},ctx={user},hubKey='lingshu-xinyu';
function fixture(){
 const create=randomUUID(),review=randomUUID();
 const entities=[
  {id:'team',kind:'team',stableKey:'team-form-'+create},
  {id:'institution',kind:'organization',stableKey:'team-new-org-team-'+review},
  {id:'person',kind:'researcher',stableKey:'team-new-person-lead-'+review},
 ];
 const fact=(id,entityId,kind='profile',relatedEntityId=null)=>({
  id,entityId,kind,relatedEntityId,assertionKey:id,revision:1,hash:'a'.repeat(64),
  payload:kind==='profile'?{name:id,directions:[]}:{current:true,memberRole:'lead'},
  decision:{decision:'approve',version:1,audience:'public'}
 });
 const heads=[fact('t','team'),fact('o','institution'),fact('p','person'),fact('a','team','affiliation','institution'),fact('m','person','team_member','team'),fact('b','person','affiliation','institution')];
 const {record,reference}=buildAdminVerification({tenantId:user.tenantId,hubKey,teamId:'team',draftVersion:1,actor:{id:user.accountId},audience:'public',facts:heads,id:randomUUID()});
 heads.forEach(f=>{f.provenance=[reference];});
 const operations=[{operation:'create',key:create,result:{version:1}},{operation:'review',key:review,result:{version:2}}];
 let draft={hubKey,version:2,reviewedVersion:2,data:{name:'test',verificationMethod:'administrator'},operations,verifications:[record]};
 const audit=[];
 const tx={
  async $queryRawUnsafe(sql,...args){
   if(sql.startsWith('SELECT * FROM rh_directory.decision'))return [];
   if(sql.startsWith('SELECT id,kind,stable_key'))return entities.filter(e=>e.id===args[1]);
   assert.fail(sql);
  },
  async $queryRaw([sql],...args){
   if(sql.startsWith('SELECT current_setting'))return [{tenant:user.tenantId,hub:hubKey}];
   if(sql.startsWith('SELECT h.hub_key'))return [{hub_key:hubKey}];
   if(sql.startsWith('SELECT id,"displayName"'))return [{id:args[0],admin:args[0]==='admin'}];
   if(sql.startsWith('SELECT DISTINCT'))return [];
   if(sql.startsWith('WITH heads'))return [structuredClone({entities,heads})];
   if(sql.startsWith('SELECT team_draft'))return [{draft:structuredClone(draft)}];
   if(sql.startsWith('SELECT id,kind,stable_key'))return entities;
   if(sql.startsWith('SELECT id,entity_id'))return heads.filter(f=>f.id===args[2]);
   if(sql.startsWith('SELECT id FROM rh_directory.assertion'))return heads.filter(f=>f.entityId===args[2]&&f.assertionKey===args[3]);
   if(sql.startsWith('SELECT decision_version'))return [heads.find(f=>f.id===args[2]).decision];
   assert.fail(sql);
  },
  async $executeRaw([sql],...args){
   if(sql.startsWith('SELECT '))return;
   if(sql.startsWith('INSERT INTO rh_directory.decision')){
    const [tenant,hub,,id,version,decision,audience]=args;
    assert.deepEqual([tenant,hub,version,decision,audience],['tenant',hubKey,2,'revoke','none']);
    heads.find(f=>f.id===id).decision={version,decision,audience};return;
   }
   if(sql.startsWith('UPDATE rh_directory.entity SET team_draft')){draft=JSON.parse(args[0]);return;}
   assert.fail(sql);
  },
  auditLog:{createMany({data}){audit.push(...data);}}
 };
 const s=createDirectoryService({db:{tenantId:user.tenantId,hubKey,transaction:fn=>fn(tx)}});
 const body=async()=>({expectedVersion:2,planHash:(await s.teamWorkspace(ctx,'team')).withdrawal.planHash,requestKey:randomUUID()});
 return {s,body,heads,audit,entities,fact};
}
test('native team withdrawal is scoped, versioned, audited and recoverable after lost response',async()=>{
 const {s,body,audit,heads}=fixture();
 const w=await s.teamWorkspace(ctx,'team');
 assert.equal(w.withdrawal.people,1);assert.equal(w.withdrawal.institutions,1);
 const input=await body();
 await assert.rejects(s.withdrawTeamWorkspace({user:{...user,accountId:'other'}},'team',input),{status:403});
 await assert.rejects(s.withdrawTeamWorkspace({user:{...user,tenantId:'other'}},'team',input),{status:401});
 await assert.rejects(s.withdrawTeamWorkspace(ctx,'team',{...input,expectedVersion:1}),{status:409});
 await assert.rejects(s.withdrawTeamWorkspace(ctx,'team',{...input,extraIds:['another']}),{status:400});
 assert.equal(audit.length,0);
 const result=await s.withdrawTeamWorkspace(ctx,'team',input);
 assert.equal(result.changedFacts,6);
 assert.deepEqual(await s.withdrawTeamWorkspace(ctx,'team',input),result);
 assert.deepEqual(await s.teamWorkspaceReceipt(ctx,'team',input.requestKey),{operation:'withdraw',result});
 assert.equal(audit.length,7);
 assert.equal(audit.at(-1).action,'directory_team_withdraw');
 assert.ok(heads.every(f=>f.decision.decision==='revoke'&&audit.some(a=>a.target===f.id&&a.action==='directory_decision_revoke')));
 const after=await s.teamWorkspace(ctx,'team');
 assert.equal(after.withdrawal,null);assert.equal(after.hasPublished,false);assert.equal(after.verifications.length,1);assert.equal(after.withdrawn,true);
 await assert.rejects(s.team({},'team'),{status:404});
});
test('concurrent shared member protects its organization while only the old membership and team facts stop',async()=>{
 const {s,body,heads,audit,fact}=fixture(),input=await body();
 heads.push({...fact('another','person','team_member','other-team'),provenance:[]});
 await assert.rejects(s.withdrawTeamWorkspace(ctx,'team',input),{status:409});
 assert.equal(audit.length,0);
 const w=await s.teamWorkspace(ctx,'team');
 assert.equal(w.withdrawal.people,0);assert.equal(w.withdrawal.institutions,0);
 await s.withdrawTeamWorkspace(ctx,'team',await body());
 assert.deepEqual(heads.filter(f=>f.decision.decision==='revoke').map(f=>f.id),['t','a','m']);
});
test('prior institution and independent team sources are protected',async()=>{
 const {s,body,entities,heads}=fixture();
 entities[1].stableKey='existing-org';
 assert.equal((await s.teamWorkspace(ctx,'team')).withdrawal.institutions,0);
 const input=await body();
 heads[0].provenance=[];
 assert.equal((await s.teamWorkspace(ctx,'team')).withdrawal,null);
 await assert.rejects(s.withdrawTeamWorkspace(ctx,'team',input),{status:409});
});
test('client sends only the confirmation bound to the server plan',async()=>{
 const input={expectedVersion:2,requestKey:randomUUID(),planHash:'a'.repeat(64)};
 const client=createDirectoryClient({fetchImpl:async(path,options)=>{
  assert.equal(path,'/api/hubs/lingshu-xinyu/directory-admin/team-workspaces/team/withdrawals');
  assert.equal(options.headers['X-ResearchHub-Request'],'team-workspace-v1');
  assert.deepEqual(JSON.parse(options.body),input);
  return Response.json({version:3});
 }});
 assert.equal((await client.withdrawTeamWorkspace('team',input)).version,3);
 await assert.rejects(client.withdrawTeamWorkspace('team',{...input,ids:['other']}),{status:400});
});
