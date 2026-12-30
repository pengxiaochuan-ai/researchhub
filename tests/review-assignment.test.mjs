import test from 'node:test';
import assert from 'node:assert/strict';
import {methodsUrl,readMethodsRoute} from '../src/formal-methods-session.js';
import {safeSessionReturn} from '../src/session-lifecycle.js';
import {readAssignment,createAssignmentClient} from '../src/review-assignment-session.js';

const assignmentId='ra-'+'a'.repeat(64),digest='b'.repeat(64);
const route={studyId:'study',runId:'run',reviewAssignment:assignmentId};
const view={studyId:'study',studyTitle:'研究',assignmentId,runId:'run',kind:'run',artifactId:null,expiresAt:'2099-01-02T00:00:00Z',digest,contentMd:'<script>content</script>',status:'pending',decision:null};
const signed={...view,status:'signed',decision:'approved'};
const actor={authenticated:true,id:'reviewer',authVersion:2};
function open(respond){
 const calls=[];
 let user=actor;
 const assignment=createAssignmentClient({route,actor,current:()=>user,request:async(path,options)=>{
  if(path==='/auth/me')return {accountId:user.id,authVersion:user.authVersion};
  assert.equal(path,'/research-studies/study/analysis/review-assignments');
  assert.equal(options.method,'POST');calls.push(options.body);
  return respond(options.body);
 }});
 return {assignment,calls,switchTo:u=>{user=u;}};
}
test('only a run-specific S06 review URL survives a login return',()=>{
 const url=methodsUrl('study',{runId:'run',reviewAssignment:assignmentId});
 assert.equal(safeSessionReturn(url),url);
 assert.equal(readMethodsRoute(url.split('?')[1]).reviewAssignment,assignmentId);
 for(const value of [url.replace('runId=run&',''),url+'&reviewAssignment='+assignmentId,url+'&snapshotId=s&planId=p',url+'&x=0',url.slice(0,-1),url.replace('ra-','RA-')])assert.equal(safeSessionReturn(value),'/pages/p01/');
});
test('study, run, assignment, type, digest, expiration and status are required',()=>{
 assert.deepEqual(readAssignment(view,route),view);
 assert.equal(readAssignment({...signed,status:'applied',kind:'report',artifactId:'report'},route).status,'applied');
 for(const patch of [{runId:'x'},{studyId:'x'},{assignmentId:'x'},{kind:'report'},{artifactId:'x'},{decision:'returned'},{digest:'a'},{expiresAt:'invalid'},{expiresAt:'2000-01-01T00:00:00Z'},{status:'signed'},{contentMd:''}]){
  assert.throws(()=>readAssignment({...view,...patch},route));
 }
});
test('only the bound content can be signed once; recover a lost response by inspection',async()=>{
 let stored=view;
 const {assignment,calls}=open(body=>{
  if(body.action==='inspect')return stored;
  stored=signed;throw Object.assign(Error(),{unknown:true});
 });
 await assignment.inspect();
 await assert.rejects(assignment.sign('approved','   '));
 await assert.rejects(assignment.sign('other','同意'));
 const result=assignment.sign('approved',' 核对一致 ');
 await assert.rejects(assignment.sign('approved','核对一致'));
 assert.deepEqual(await result,signed);
 await assert.rejects(assignment.sign('returned','再核对'));
 assert.deepEqual(calls.map(x=>x.action),['inspect','sign','inspect']);
 assert.deepEqual(calls[0],{action:'inspect',assignmentId});
 assert(calls[1].requestKey);assert.equal(calls[1].comment,'核对一致');assert.equal(calls[1].digest,digest);
});
test('a changed actor or session before submit or while reading cannot see or sign the assignment',async()=>{
 for(const change of [{id:'other'},{authVersion:3},{authenticated:false}]){
  const x=open(()=>view);await x.assignment.inspect();x.switchTo({...actor,...change});
  await assert.rejects(x.assignment.sign('approved','核对一致'));assert.equal(x.calls.length,1);
  const y=open(()=>{y.switchTo({...actor,...change});return view;});
  await assert.rejects(y.assignment.inspect());
 }
});
test('a revoked assignment is hidden and a reply for another digest never confirms the decision',async()=>{
 let denied=false;
 const x=open(body=>{
  if(denied)throw Object.assign(Error(),{status:403});
  return body.action==='inspect'?view:{...signed,digest:'d'.repeat(64)};
 });
 await x.assignment.inspect();
 await assert.rejects(x.assignment.sign('approved','核对一致'));
 denied=true;await assert.rejects(x.assignment.inspect());
 await assert.rejects(x.assignment.sign('approved','核对一致'));
 assert.equal(x.calls.filter(b=>b.action==='sign').length,1);
});
test('a stale demo preference never supplies identity for a formal review link',async()=>{
 const {designIdentityMode}=await import('../src/research-design-session.js');
 const query=methodsUrl('study',{runId:'run',reviewAssignment:assignmentId}).split('?')[1];
 assert.equal(designIdentityMode(true,true,'s06',query),true);
 assert.equal(designIdentityMode(false,true,'s06',query),false);
 assert.equal(designIdentityMode(true,true,'s06','?reviewAssignment='+assignmentId),false);
});
