import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {bindRuntimeTransactions,verifyRuntimeSchema} from '../database/transactions.mjs';
import {deploymentRequestPolicy} from '../http/deployment-request.mjs';
import {createDirectoryController} from './controller.mjs';
import {createDirectoryService} from './commands.mjs';

// The same controller, team draft and entity services as HTTP. Only the database and decorators are simulated.
test('an existing directory can create a team with audit while an explicitly bounded fixture cannot',async()=>{
 const expected={database:'test',appRole:'app',directRole:'direct',deploymentId:'deployment',tenantId:'tenant',markerDigest:'1'.repeat(64)};
 const fingerprint='f'.repeat(32),hub='lingshu-xinyu',audit=[],records=[],user={tenantId:'tenant',accountId:'admin',authVersion:1};
 const tx={
  async $queryRawUnsafe(sql){
   if(sql.startsWith('SELECT current_database'))return [{...expected,role:expected.appRole,superuser:false,bypassRls:false}];
   if(sql.startsWith('SELECT * FROM rh_directory.entity'))return [];
   if(sql.startsWith('SELECT count(*)'))return [{n:100}];
   assert.fail(sql);
  },
  async $queryRaw([sql],...args){
   if(sql.startsWith('SELECT h.hub_key'))return [{hub_key:hub}];
   if(sql.startsWith('SELECT id,"displayName"'))return [{id:args[0],admin:args[0]==='admin'}];
   if(sql.startsWith('SELECT id FROM rh_directory.entity')||sql.startsWith('SELECT DISTINCT'))return [];
   if(sql.startsWith('WITH heads'))return [{entities:records,heads:[]}];
   if(sql.startsWith('SELECT team_draft'))return [{draft:null}];
   assert.fail(sql);
  },
  async $executeRawUnsafe(){},
  async $executeRaw([sql],...args){
   if(sql.startsWith('INSERT INTO rh_directory.entity'))records.push({id:args[1],kind:args[2]});
   if(sql.startsWith('UPDATE rh_directory.entity'))assert.equal(JSON.parse(args[0]).data.name,'合成团队');
  },
  auditLog:{createMany:({data})=>audit.push(...data)},
 };
 const env=bindRuntimeTransactions({expected,prisma:{
  app:{$transaction:fn=>fn(tx)},
  elevated:{$transaction:fn=>fn({$executeRawUnsafe(){},$queryRawUnsafe:sql=>sql.startsWith('SELECT current_database')?[{...expected,role:expected.directRole}]:[{fingerprint}]})},
 }});
 await verifyRuntimeSchema(env,{fingerprint,schemas:['rh_directory']});
 const runtimePolicy=deploymentRequestPolicy({origin:'https://example.test',apiAuthority:'example.test'});
 const require=()=>new Proxy({HttpException:class extends Error{constructor(body,status){super(body.message);Object.assign(this,body,{status});}}},{get:(o,k)=>o[k]??(()=>()=>{})});
 const Controller=await createDirectoryController({ids:{tenant:user.tenantId},env,require,runtimePolicy});
 const req={method:'POST',headers:{host:'example.test',origin:runtimePolicy.origin,'content-type':'application/json'},url:'/api/hubs/'+hub+'/directory-admin/team-workspaces'};
 const body={requestKey:randomUUID(),data:{name:'合成团队'}};
 const create=actor=>new Controller().createTeamWorkspace({...req,user:actor,body},{setHeader(){}},hub,null,body);
 await assert.rejects(create({...user,accountId:'member'}),{status:403});
 await assert.rejects(create({...user,tenantId:'other'}),{status:401});
 const bounded=createDirectoryService({db:{tenantId:user.tenantId,hubKey:hub,budget:{team:4},transaction:fn=>fn(tx)}});
 await assert.rejects(bounded.createTeamWorkspace({user},body),{code:'DIRECTORY_FIXTURE_BUDGET'});
 assert.equal(audit.length,0);
 const result=await create(user);
 assert.equal(result.version,1);
 assert.deepEqual(records,[{id:result.id,kind:'team'}]);
 assert.deepEqual(audit.map(a=>a.action),['directory_entity_create','directory_team_create']);
 assert.ok(audit.every(a=>a.accountId===user.accountId&&a.tenantId===user.tenantId&&a.target===result.id));
});
