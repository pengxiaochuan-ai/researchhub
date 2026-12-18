import test,{after} from'node:test';import assert from'node:assert/strict';import React from'react';import{renderToStaticMarkup}from'react-dom/server';import{createServer}from'vite';
const server=await createServer({configFile:false,esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false},appType:'custom',logLevel:'error'});after(()=>server.close());
const user={id:'u',role:'user',content:'比较研究设计并列出来源'};
async function render(job,messages=[user]){const{default:Messages}=await server.ssrLoadModule('/pages/shared/AgentMessages.jsx');return renderToStaticMarkup(React.createElement(Messages,{messages,jobs:[{id:'j',userMessageId:'u',...job}]}));}
test('quota failure in existing status keeps question and explains cause',async()=>{const html=await render({status:'failed',errorCode:'TOKEN_QUOTA_EXCEEDED',errorMessage:'internal-secret'});assert.match(html,/Token 额度不足/);assert.match(html,/问题已保留/);assert.match(html,/不会自动重试/);assert(!html.includes('internal-secret'));assert(html.includes(user.content));assert.equal((html.match(/role="status"/g)||[]).length,1);assert(!html.includes('<button'));});
test('unknown errors remain generic',async()=>{const html=await render({status:'failed',errorCode:'UNKNOWN',errorMessage:'internal-secret'});assert.match(html,/本次未交付回答/);assert(!html.includes('internal-secret'));assert(!html.includes('额度不足'));});
test('completed or processing statuses ignore stale quota code',async()=>{assert.match(await render({status:'completed',errorCode:'TOKEN_QUOTA_EXCEEDED'}),/本次回答已完成/);assert.match(await render({status:'processing',errorCode:'TOKEN_QUOTA_EXCEEDED'}),/正在处理/);});
test('existing clarification stays intact',async()=>{assert.match(await render({status:'failed',errorCode:'HUB_LITERATURE_PLAN_CLARIFICATION',errorMessage:'请明确目标人群'}),/需要补充：请明确目标人群/);});
test('a verified empty Hub search suggests a narrower question without exposing errors',async()=>{
 const html=await render({status:'failed',errorCode:'KNOWLEDGE_CHAT_FAILED',errorMessage:'HUB_AGENT_NO_EVIDENCE'});
 assert.match(html,/当前领域没有可用依据/);assert(!html.includes('HUB_AGENT_NO_EVIDENCE'));
});
test('failed search and empty records remain distinct',async()=>{
 const show=errorMessage=>render({status:'failed',errorCode:'KNOWLEDGE_CHAT_FAILED',errorMessage});
 assert.match(await show('SMART_SEARCH_UNAVAILABLE'),/本次未取得可核对的网页依据/);
 assert.match(await show('SMART_NO_RECORD'),/未找到可核对的记录/);
});
test('numeric blocking does not invite automatic retry or display the draft',async()=>{
 const html=await render({status:'failed',errorCode:'KNOWLEDGE_CHAT_FAILED',errorMessage:'HUB_ANSWER_NOT_DELIVERABLE:NUMERIC_BOUNDARY'});
 assert.match(html,/无法与依据核对的数值/);assert(!html.includes('NUMERIC_BOUNDARY'));
});
