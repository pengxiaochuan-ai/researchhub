import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
const vite=await createServer({configFile:false,esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false},appType:'custom',logLevel:'error'});after(()=>vite.close());
test('composer keeps over-limit input with an associated error instead of native truncation',async()=>{
 const {default:Composer}=await vite.ssrLoadModule('/pages/shared/AgentCommandComposer.jsx');
 const html=renderToStaticMarkup(React.createElement(Composer,{client:{},initialQuestion:'🧪'.repeat(4001)}));
 assert(!html.includes('maxLength=')&&!html.includes('maxlength='));assert(html.includes('🧪'.repeat(4001)));
 assert(html.includes('aria-invalid="true"'));assert(html.includes('aria-describedby="hub-agent-question-error"'));assert(html.includes('role="alert"'));assert(html.includes('4000'));assert.match(html,/<button(?=[^>]*aria-label="发送")[^>]*disabled[^>]*>/);
 const normal=renderToStaticMarkup(React.createElement(Composer,{client:{},initialQuestion:'科研问题'.repeat(60)}));assert(!normal.includes('role="alert"'));assert(!normal.includes('aria-invalid="true"'));assert(!normal.match(/<button(?=[^>]*aria-label="发送")[^>]*disabled[^>]*>/));
 const recovering=renderToStaticMarkup(React.createElement(Composer,{client:{},initialQuestion:'保留问题',unavailable:true,inputUnavailable:false}));assert(!recovering.match(/<textarea[^>]*disabled/));assert.match(recovering,/<button(?=[^>]*aria-label="发送")[^>]*disabled[^>]*>/);
 const denied=renderToStaticMarkup(React.createElement(Composer,{client:{},paused:true,unavailable:true,inputUnavailable:false}));assert.match(denied,/<textarea[^>]*disabled/);
});

test('low generation balance allows only local study inventory and ranking in a clean explicit project',async()=>{
 const {default:Composer}=await vite.ssrLoadModule('/pages/shared/AgentCommandComposer.jsx');
 const quota={blocked:true,canStart:false,businessReady:false,requiredTokens:'12288',effectiveRemainingTokens:'100',studyConditionsOnly:true,message:'余额不足'};
 const render=(initialQuestion,extra={})=>renderToStaticMarkup(React.createElement(Composer,{
  client:{},studyOnlyContext:true,initialQuestion,networkIntent:{enabled:false},quota,...extra
 }));
 const blocked=/<button(?=[^>]*aria-label="发送")[^>]*disabled[^>]*>/;
 for(const q of ['介绍下你自己','你有哪些能力？','怎么新建课题？']){
  assert.doesNotMatch(render(q,{guideContext:true}),blocked);
  assert.match(render(q,{guideContext:true,networkIntent:{enabled:true}}),blocked);
  assert.match(render(q,{guideContext:false}),blocked);
 }
 for(const q of ['介绍下你自己，然后写一份研究方案','请检索随机对照试验','请帮我分析这篇论文'])
  assert.match(render(q,{guideContext:true}),blocked);
 const inventory='本课题有哪些已核验设备和已批准量表？';
 for(const q of [inventory,'请结合本课题获批条件排序候选方向','本研究可用样本有多少？','依据本研究可用量表，哪个选题最可行？']){
  assert.doesNotMatch(render(q),blocked,q);assert.match(render(q),/不联网、不调用模型/);
 }
 for(const q of ['结合我们课题组已有脑电设备能做什么研究？','本课题按基线和复查计算配对分析',inventory+'再查文献',
  '请按本课题条件排序方向并生成研究方案','本课题已批准量表，解释上传数据','我们的样本能否入组？','本课题设备，调用模型','本研究设备上传到知识库','请登记本课题设备','请批准本课题量表和设备'])assert.match(render(q),blocked,q);
 for(const extra of [{paused:true},{unavailable:true},{running:true},{networkIntent:{enabled:true}},{studyOnlyContext:false},
  {quota:{...quota,studyConditionsOnly:undefined}},{quota:{...quota,requiredTokens:'0'}},{quota:{...quota,effectiveRemainingTokens:'13000'}},
  {quota:{...quota,businessReady:true}},{quota:{blocked:true}}])assert.match(render(inventory,extra),blocked);
});

test('visit original upload is distinct from generation quota and never enables a paid question',async()=>{
 const {default:Composer}=await vite.ssrLoadModule('/pages/shared/AgentCommandComposer.jsx');
 const render=visitUploadAvailable=>renderToStaticMarkup(React.createElement(Composer,{
  client:{},visitUploadAvailable,initialQuestion:'请生成统计计划',quota:{blocked:true,message:'余额不足'}
 }));
 assert.match(render(true),/访视原件仍可上传.*余额不足/);
 assert.doesNotMatch(render(false),/原件仍可上传/);
 assert.match(render(true),/<button(?=[^>]*aria-label="发送")[^>]*disabled[^>]*>/);
});

test('a typed question remains visibly unsent until session materials are checked',async()=>{
 const {default:Composer}=await vite.ssrLoadModule('/pages/shared/AgentCommandComposer.jsx');
 const render=(checkingMaterials,initialQuestion)=>renderToStaticMarkup(React.createElement(Composer,{client:{},unavailable:checkingMaterials,inputUnavailable:false,checkingMaterials,initialQuestion}));
 assert.match(render(true,'试验有哪些？'),/问题尚未发送/);
 assert.doesNotMatch(render(false,'试验有哪些？'),/问题尚未发送/);
 assert.doesNotMatch(render(true,''),/问题尚未发送/);
});
