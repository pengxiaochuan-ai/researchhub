import test from 'node:test';
import assert from 'node:assert/strict';
import dictionary from '../hub-sources/search-dictionary-v1.json' with {type:'json'};
import {compileAgentQuestion} from '../hub-sources/agent-question-plan.mjs';
import {researchQuestion} from './research-question.mjs';
import {reviewOffers} from './research-review-route.mjs';
import {routeSkillTask} from './skill-routing.mjs';
import {planLiteratureQuery} from './literature-query.mjs';

const asOf='2026-12-30';
const trial='电针治疗抑郁症有哪些高质量随机对照试验？请简要列出并注明来源。';
const sleep='针刺治疗失眠的随机对照试验证据如何？';
const other='近三年在PubMed查询电针治疗焦虑的随机对照试验，证据如何？列出3篇。';
const route=(text,enabled)=>routeSkillTask({text,context:{kind:'hub'},researchReviewEnabled:true,
 smartSearchEnabled:true,networkIntent:{schema:'hub-network-intent.v1',enabled},asOf});
function offer(content){
 return reviewOffers([{id:'m',role:'user',content}],[{userMessageId:'m',status:'failed',errorMessage:'HUB_TOPIC_EMPTY'}]).get('m');
}

test('non-clinical headings never change trial eligibility, dates, scope or source limits',()=>{
 for(const title of ['【UI回归测试1230】','【科研问题 2】：','[文献检索] ','【问题】','【检索测试03】']){
  for(const plain of [trial,sleep,other]){
   const tagged=title+plain;
   const ordinary=route(plain,true);
   assert.equal(ordinary.scope,'public-web');
   assert.deepEqual(route(tagged,true).taskPlan,ordinary.taskPlan,title);
   assert.notEqual(route(tagged,false).scope,'public-web');
   const local=compileAgentQuestion(tagged,dictionary);
   assert.equal(local.mode,'mapped');
   assert.equal(local.originalQuery,tagged);
   assert.equal(local.agentTaskPlan.originalQuestion,tagged);
   assert.deepEqual(local.conceptGroups,compileAgentQuestion(plain,dictionary).conceptGroups);
   assert.equal(offer(tagged).command,tagged);
   assert.deepEqual(offer(tagged).terms,ordinary.taskPlan.plan.terms);
  }
  assert.equal(planLiteratureQuery(title+sleep).pubmedQuery,planLiteratureQuery(sleep).pubmedQuery);
 }
});

test('unsupported labels, private content and additional restrictions cannot be discarded',()=>{
 for(const prefix of ['【成人】','【项目密级】','【排除孕妇】','【不联网】','【问题：病案号1234】','【问题】【成人】','[课题编号123]','【科研问题】根据上传的病历，','【问题3】只查本领域，','【问题】不要联网，','【问题】仅纳入双盲试验，','【问题】成人，','【问题】排除安慰剂，','【测试】仅限有全文，']){
  const q=prefix+sleep;
  assert.notEqual(route(q,true).scope,'public-web',prefix);
  assert.equal(offer(q),undefined,prefix);
  assert.equal(researchQuestion(q)?.terms,undefined,prefix);
 }
});
