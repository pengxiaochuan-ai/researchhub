import {test} from 'node:test';import assert from 'node:assert/strict';
import {createAdmissionGuard} from './controller.mjs';
class HttpException extends Error{constructor(body,status){super(body.message);this.body=body;this.status=status;}}
test('HTTP gate preserves public projection and exact self-service, checks every business request and fails closed',async()=>{
 let publicRoute=false,count=0,denied=true;
 const guard=createAdmissionGuard({reflector:{getAllAndOverride:()=>publicRoute},service:{hubKey:'lingshu-xinyu',assertApproved:async()=>{count++;if(denied)throw Object.assign(Error('pending'),{status:403,code:'HUB_ADMISSION_REQUIRED'});}},HttpException});
 const context=(path,method='GET')=>({getHandler(){},getClass(){},switchToHttp:()=>({getRequest:()=>({path,method,user:{accountId:'actor'}})})});
 assert.equal(await guard.canActivate(context('/api/auth/me')),true);assert.equal(count,0);
 assert.equal(await guard.canActivate(context('/api/hubs/lingshu-xinyu/admission')),true);assert.equal(count,0);
 for(const path of ['/api/hubs/lingshu-xinyu/admissions','/api/knowledge/bases','/api/ai/default-skills'])await assert.rejects(guard.canActivate(context(path)),e=>e.status===403&&e.body.code==='HUB_ADMISSION_REQUIRED');
 publicRoute=true;assert.equal(await guard.canActivate(context('/api/hubs/lingshu-xinyu/overview')),true);assert.equal(count,3);
 publicRoute=false;denied=false;await guard.canActivate(context('/api/knowledge/bases'));await guard.canActivate(context('/api/knowledge/bases'));assert.equal(count,5);
});

test('business guard waits for profile contention, then checks current membership without caching it',async()=>{
 const {assembleAdmission}=await import('./assembly.mjs');
 const decorator=()=>()=>{},require=()=>new Proxy({HttpException},{get:(t,k)=>t[k]??decorator});
 let approved=true,locks=0;
 const tx={
  account:{findFirst:async()=>({id:'actor'})},
  $queryRawUnsafe:async sql=>sql.includes('SELECT status FROM')?[{status:approved?'approved':'pending'}]:[]
 };
 const calls=[];
 const elevated={$transaction:async(fn,options)=>{calls.push(options);return fn(tx);}};
 const {guard,service}=assembleAdmission({require,load:()=>async()=>{locks++;},prisma:{elevated},scope:{product:'researchhub',allowedTenantIds:['t']},origin:'https://example.test'});
 const gate=guard({getAllAndOverride:()=>false});
 const user={tenantId:'t',accountId:'actor',authVersion:1};
 const ctx={getHandler(){},getClass(){},switchToHttp:()=>({getRequest:()=>({path:'/api/sessions/hub-source/history',method:'GET',user})})};
 assert.equal(await gate.canActivate(ctx),true);
 approved=false;
 await assert.rejects(gate.canActivate(ctx),{status:403});
 assert.equal(locks,2);
 assert.deepEqual(calls,[{maxWait:8000,timeout:10000},{maxWait:8000,timeout:10000}]);
 await assert.rejects(service.assertApproved({...user,tenantId:'other'}),{status:401});
});
