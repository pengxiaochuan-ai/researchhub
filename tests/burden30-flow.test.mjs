import test from 'node:test';
import assert from 'node:assert/strict';
import {taskSearchFilter} from '../server/study-tasks/formal-task-links.mjs';
import {readOverviewPages} from '../scripts/my-research-overview.mjs';
import {createAccountAccess} from '../server/wp02/account-service.mjs';
import {consumeRate} from '../server/wp02/repository.mjs';
import {createAccountAccessClient} from '../src/account-session.js';
import {reportDeliveryLabel} from '../src/formal-reports-session.js';
import {myResearchDraftLink} from '../src/my-research-draft-route.js';

test('workbench search is an extra AND clause, keeps Chinese type labels, exact id and escaped literals',()=>{
 const projects=[{name:'访视研究',id:'p'}];
 const {AND:[{OR}]}=taskSearchFilter('访视',projects);
 assert.equal(OR[1].id,'访视');assert.deepEqual(OR[2].taskType.in,['data_capture']);assert.deepEqual(OR[3].researchProjectId.in,['p']);
 assert.equal(taskSearchFilter('%_\\',projects).AND[0].OR[0].name.contains,'\\%\\_\\\\');
 assert.deepEqual(taskSearchFilter('',projects),{});
});
test('workbench query rejects ambiguous scopes, owner overrides and overlong searches',()=>{
 for(const q of [{taskSearch:'访视'},{taskPage:'1',taskSearch:['A']},{taskPage:'1',taskSearch:'x'.repeat(101)},{hubCopies:'1',draftPage:'2',accountId:'other'},{hubCopies:'1'},{draftPage:'1',hubCopies:'true'}])assert.throws(()=>readOverviewPages(q),/INVALID/);
 assert.equal(readOverviewPages({hubCopies:'1',draftPage:'3'}).hubCopies,true);
 assert.equal(readOverviewPages({taskSearch:' 访视 ',taskPage:'1'}).taskSearch,'访视');
});
test('fixed copies always open the authorized copy, never call plan flow',()=>{
 const d={id:'copy',studyGroupId:'g',researchProjectId:'p',workspace:{kind:'hub-copy'}};
 assert.deepEqual(myResearchDraftLink(d),{href:'/pages/h01/?hubKey=lingshu-xinyu&section=assets&copyId=copy',label:'继续成果副本 →'});
 assert.equal(myResearchDraftLink({...d,canOpenWorkspace:false}),null);
});
test('registration checks capacity after token validation only, reset is never gated on seats',async()=>{
 let challenge=null,reads=0;
 const tx={$queryRawUnsafe:async()=>[challenge],tenant:{findUnique:async()=>({quotaSeats:1})},account:{count:async()=>++reads}};
 const api=createAccountAccess({config:{},db:{tenantId:'t',transaction:f=>f(tx)},registerAdmissionInTransaction:()=>{}});
 const input={token:'x'.repeat(43)};
 await assert.rejects(api.checkRegistration({},input),{code:'WP02_INVALID_TOKEN'});assert.equal(reads,0);
 challenge={expiresAt:new Date(Date.now()+60000),deliveryStatus:'captured'};
 await assert.rejects(api.checkRegistration({},input),{code:'WP02_SEATS_FULL'});
 assert.deepEqual(await api.checkReset({},input),{valid:true});assert.equal(reads,1);
});
test('rate window returns the remaining time rounded up, not always 60 seconds',async()=>{
 await assert.rejects(consumeRate({$queryRawUnsafe:async()=>[]},{now:new Date(31234),windowMs:60000}),{status:429,retryAfterSeconds:29});
 const client=createAccountAccessClient({enabled:true,fetchImpl:async()=>new Response(JSON.stringify({retryAfterSeconds:153}),{status:429})});
 await assert.rejects(client.requestRegistration({email:'synthetic@example.test',requestKey:'request-123'}),{status:429,retryAfterSeconds:153});
});
test('blocked or unknown sources cannot show available delivery just because released',()=>{
 for(const status of ['in_review','released','approved'])assert.doesNotMatch(reportDeliveryLabel({status,analysisState:'blocked'}),/已发布|当前可交付/);
 assert.doesNotMatch(reportDeliveryLabel({status:'released'}),/当前可交付/);
 assert.match(reportDeliveryLabel({status:'released',analysisState:'current'}),/当前可交付/);
});

import {displayPairedMean} from '../src/formal-methods-session.js';
import {reportsUrl,readReportsRoute} from '../src/formal-reports-session.js';
test('paired mean keeps signed differences and the reading precision of the numeric summary',()=>{
 assert.equal(displayPairedMean(2/3),'+0.67');
 assert.equal(displayPairedMean(-1/3),'-0.33');
 assert.equal(displayPairedMean(1),'+1');
 assert.equal(displayPairedMean(-0),'0');
 assert.equal(displayPairedMean(0.0001),'+1.00e-4');
});
test('report recovery link stays in the same study without reopening an invalid artifact',()=>{
 const link=new URL(reportsUrl('rh-study-original'),'https://example.org');
 assert.equal(readReportsRoute(link.search).studyId,'rh-study-original');
 assert.equal(link.searchParams.has('artifactId'),false);
});
