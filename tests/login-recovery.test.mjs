import test from 'node:test';
import assert from 'node:assert/strict';
import {createLoginFlow} from '../src/login-recovery.js';

const profile={accountId:'new',username:'new@example.org'};
const previous={accountId:'old',username:'old@example.org'};
const fail=code=>{throw Object.assign(Error(code),{code});};
function fixture({login=()=>profile,me=()=>previous,self=()=>({accountId:'new'})}={}){
 const events=[],states=[];
 const flow=createLoginFlow({
  client:{login(){events.push('post');return login();},me(options){events.push('me');return me(options);}},
  admission:{self(){events.push('self');return self();}},
  publish:s=>states.push(s),clearPassword:()=>events.push('clear'),
  changed:()=>events.push('changed'),enter:u=>events.push('enter:'+u.accountId)
 });
 return {flow,events,states,last:()=>states.at(-1)};
}
for(const code of ['AUTH_NETWORK','AUTH_TIMEOUT','AUTH_RESPONSE_INVALID','AUTH_UNAVAILABLE']){
 test(code+' reads actual browser identity without replaying login or entering an earlier session',async()=>{
  const {flow,events,last}=fixture({login:()=>fail(code),self:()=>({accountId:'old'})});
  await flow.login({username:profile.username});
  assert.deepEqual(events,['post','clear','me']);
  assert.equal(last().recovered,true);
  assert.equal(last().user,previous);
  await flow.proceed();
  assert.deepEqual(events,['post','clear','me','self','changed','enter:old']);
 });
}
test('typing cancels the initial read and stale identity cannot replace a confirmed login',async()=>{
 const slow=Promise.withResolvers();
 let signal;
 const {flow,events,last}=fixture({me:opts=>{signal=opts.signal;return slow.promise;}});
 const pending=flow.initial();
 assert.equal(last().busy,'');
 flow.edit();
 assert(signal.aborted);
 await Promise.all([flow.login({}),flow.login({})]);
 slow.resolve(previous);await pending;
 assert.equal(last().user,profile);
 assert.deepEqual(events,['me','post','clear','changed','self','enter:new']);
});
test('a failed verification allows a read-only recheck and handles anonymous state',async()=>{
 let n=0;
 const {flow,events,last}=fixture({login:()=>fail('AUTH_TIMEOUT'),me:()=>n++?null:fail('AUTH_NETWORK')});
 await flow.login({});
 assert(last().recheck);
 await flow.recheck();
 assert.equal(last().user,null);
 assert.match(last().notice,/未登录/);
 assert.deepEqual(events,['post','clear','me','me']);
});
test('definitive credential rejection never switches to an older cookie',async()=>{
 const {flow,events,last}=fixture({login:()=>fail('AUTH_INVALID_CREDENTIALS')});
 await flow.login({});
 assert(last().error);assert.deepEqual(events,['post']);
});
test('admission error allows explicit retry, changed account must be displayed first',async()=>{
 let n=0;
 const {flow,events,last}=fixture({self:()=>n++?{accountId:'old'}:fail('HUB_ADMISSION_NETWORK')});
 await flow.login({});
 assert.equal(last().user,profile);assert(last().error);
 await flow.proceed();
 assert.equal(last().user,previous);assert(last().recovered);
 assert.deepEqual(events,['post','clear','changed','self','self','me']);
});
test('leaving while submission is unresolved suppresses stale navigation and verification',async()=>{
 const deferred=Promise.withResolvers();
 const {flow,events}=fixture({login:()=>deferred.promise});
 const pending=flow.login({});flow.cancel();
 deferred.reject({code:'AUTH_TIMEOUT'});await pending;
 assert.deepEqual(events,['post']);
});

import {notifyLoginChanged} from '../src/login-recovery.js';

test('public login page signals a session change without sending any user or invitation fields',()=>{
 const sent=[],local=[];
 class Channel{
  constructor(name){assert.equal(name,'researchhub-auth');}
  postMessage(msg){sent.push(msg);}
  close(){sent.push('closed');}
 }
 const target=new EventTarget();
 target.addEventListener('qiyan:auth-changed',e=>local.push(e.detail.broadcasted));
 notifyLoginChanged(target,Channel);
 assert.deepEqual(sent,[{type:'changed'},'closed']);assert.deepEqual(local,[true]);
 notifyLoginChanged(target,class{constructor(){throw new Error('blocked');}});
 assert.deepEqual(local,[true,false]);
});
