import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createHubTurnRuntime} from './hub-turn.mjs';
import {executeHubModel} from './hub-model-execution.mjs';
import {DESIGN_INSTRUCTION,designMethods,designFamilies,designMethodHash,acceptDesignOutput,designExamples} from '../ai-agent/research-design.mjs';
import {runtimeDependencies} from './dependencies.mjs';
const coreDigest=JSON.parse(readFileSync(new URL('../../deploy/release-policy.json',import.meta.url),'utf8')).coreDigest;
const load=runtimeDependencies({coreRoot:process.env.HUB_CORE_DIR,digest:coreDigest}).load;
const proposal=()=>JSON.stringify({summary:'可随机时优先考虑干预比较；无法随机时需承认混杂限制。',options:[{designId:'randomized',fit:'干预可主动分配且有符合伦理的对照。',bias:'序列生成、分配隐藏与盲法应分别核对。',controls:'预设主要结局并记录偏离和失访。',limits:'随机标签不保证没有偏倚。',methodIds:['M1']}],examples:[],missing:['请明确主要结局及可用对照。']});
function fixture({revoke=false,tamper=false,raw=proposal(),realOpenCode=false,withSources=false,capture=false,captureFails=false}={}){
 const user={tenantId:'t',accountId:'a',authVersion:1,studyGroupId:'g',researchProjectId:'p'},opts={requestKey:'design-free-key',existingUserMessageId:'um',execution:{claim:{kind:'knowledge-chat',taskId:'j',executionToken:'token',workerOwner:'worker'}},kbIds:[],kbAgent:true};
 const calls=[],tx={message:{create:async a=>{calls.push('assistant');return a.data;}}},prisma={elevated:{$transaction:fn=>fn(tx)}};
 const prepared={marker:{methodHash:designMethodHash,instructionHash:'a'.repeat(64)},receipt:{skill:{key:'doubao-medical-protocol-design',version:1}},resources:[]};
 let proof;const snippet='方法：患者依据随机数字表法分为观察组与对照组。',sources=withSources?[{sourceRecordId:'rhsr-'+'a'.repeat(40),title:'合成试验',snippetField:'abstract',snippetHash:createHash('sha256').update(snippet).digest('hex')}]:[];
 const adapter={prepare:async(_u,_s,_j,db)=>{calls.push(db?'tx-skill':'skill');if(db&&revoke)throw Error('SKILL_REVOKED');return prepared;},input:(_p,q,r)=>({examples:designExamples(r.meta.sources,r.meta.sourceTexts),messages:[{role:'system',content:DESIGN_INSTRUCTION},{role:'user',content:JSON.stringify({question:q,methods:designMethods,designFamilies})}]}),accept:acceptDesignOutput,...capture?{captureFailure:async(turn,response,error,verify)=>{calls.push('capture');assert.equal(response.text,raw);assert.match(error.message,/HUB_DESIGN_OUTPUT_INVALID:/);await verify(tx);if(captureFails)throw Error('STORAGE_FAILED');}}:{},provenance:(_p,_i,a)=>({schema:'hub-design-fit.v1',marker:prepared.marker,validation:a.validation,methodology:a.methodology})};
 class NativeSessions{
  constructor(db,_s,o){this.db=db;this.o=o;}
  async assertKnowledgeSession(){return{agentId:'agent',contextKey:'hub:lingshu-xinyu'};}
  async sendMessage(u,s,text,options){const result=await this.o.run({user:u,history:[],userMessage:text,ctx:{...u,sessionId:s,execution:options.execution,requestKey:options.requestKey,assertExecution:async()=>{},model:{provider:'deepseek',model:'deepseek-v4-pro',maxTokens:1536},abortSignal:new AbortController().signal}},()=>{});const p=structuredClone(result.provenance);if(tamper)p.hubResearchDesign.marker.methodHash='changed';return this.db.elevated.$transaction(db=>db.message.create({data:{role:'assistant',sessionId:s,content:result.finalText,meta:{provenance:p}}}));}
 }
 const runtime=createHubTurnRuntime({prisma,NativeSessions,NativeOrchestrator:class{},agentId:'agent',load,researchDesign:adapter,tools:{toolDefs:()=>[]},authorize:async()=>{},retrieve:async()=>({mutated:false,result:withSources?'[1] 合成来源':'无匹配资料',meta:{toolName:'hub_source_search',sources,sourceTexts:withSources?[snippet]:[]}}),revalidate:async(_u,s,db)=>{assert.deepEqual(s,sources);calls.push(db?'tx-source':'source');},
  provider:{chat:async(messages,model,options)=>{assert.equal(options.jsonMode,true);proof.validateRequest('https://api.deepseek.com/chat/completions',{model:model.model,max_tokens:model.maxTokens,thinking:{type:'disabled'},messages});calls.push('provider');return{text:raw,usedMock:false,route:{provider:'deepseek',model:model.model},usage:{model:model.model,promptTokens:10,completionTokens:5,totalTokens:15}};}},modelExecution:async(p,fn)=>{proof=p;return fn();},readBudget:async()=>undefined,
  executeModel:realOpenCode?(args=>executeHubModel(args)):async({complete,modelCall})=>({...await modelCall(complete),runtimeEvidence:{runtime:'hub-opencode',completionMode:'persisted-final',providerCalls:1,sessionId:'synthetic'}}),
 });return{run:(question='比较研究设计的适用条件与偏倚')=>runtime.sessions.sendMessage(user,'s',question,opts),calls};
}
test('method-only design turn uses native publication, one bound request and exact Skill/method receipt',async()=>{
 const f=fixture(),m=await f.run();assert.match(m.content,/设计建议/);assert.match(m.content,/方法学依据/);assert.deepEqual(m.meta.provenance.hubSources,[]);assert.equal(f.calls.filter(c=>c==='provider').length,1);assert(f.calls.indexOf('tx-skill')<f.calls.indexOf('assistant'));
});
test('source checks and Skill revocation remain inside the final native assistant transaction',async()=>{
 const f=fixture({withSources:true});await f.run();assert(f.calls.includes('tx-source'));
 for(const args of [{revoke:true},{tamper:true},{raw:'坏JSON'},{raw:proposal().replace('混杂限制','有效率90%')}]){const g=fixture(args);await assert.rejects(g.run());assert(!g.calls.includes('assistant'));assert.equal(g.calls.filter(c=>c==='provider').length,1);}
});
test('real installed OpenCode persists design-fit completion using a free synthetic Provider, no model service',async()=>{
 const f=fixture({realOpenCode:true}),m=await f.run();assert.equal(m.meta.provenance.hubOpenCode.version,'2.4.3');assert.equal(m.meta.provenance.hubOpenCode.completionMode,'persisted-final');assert.equal(f.calls.filter(c=>c==='provider').length,1);
});
test('rejected response is captured once without delivery or a second provider call; capture failure preserves original failure',async()=>{
 for(const captureFails of [false,true]){const f=fixture({raw:'not JSON',capture:true,captureFails});await assert.rejects(f.run(),e=>{assert.equal(e.code,'HUB_DESIGN_OUTPUT_INVALID');assert.match(e.message,captureFails?/evidence-unavailable$/:/evidence-saved$/);return true;});assert.equal(f.calls.filter(x=>x==='provider').length,1);assert.equal(f.calls.filter(x=>x==='capture').length,1);assert(!f.calls.includes('assistant'));}
});

test('the design turn binds a repeated comparison to this question alone and never re-dispatches',async()=>{
 const raw=proposal().replace('可随机时','比较两组多模态特征时，若可随机');
 const good=fixture({raw}),answer=await good.run('如何设计比较两组多模态特征的研究？请说明研究设计。');
 assert.match(answer.content,/比较两组多模态特征/);
 const bad=fixture({raw,capture:true});await assert.rejects(bad.run(),/HUB_DESIGN_OUTPUT_INVALID:quantity:summary:/);
 assert(!bad.calls.includes('assistant'));
 for(const f of [good,bad])assert.equal(f.calls.filter(c=>c==='provider').length,1);
});
