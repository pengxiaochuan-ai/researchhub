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
const designJob={status:'failed',errorCode:'KNOWLEDGE_CHAT_FAILED',errorMessage:'HUB_DESIGN_OUTPUT_INVALID:quantity:options.2.fit:internal-secret'};
test('blocked comparison identifies the affected suggestion and settled usage once, with no draft or automatic retry',async()=>{
 const html=await render({...designJob,designFailure:{reason:'quantity',field:'fit',optionNumber:3,actualTokens:3545}});
 assert.match(html,/第 3 项建议的适用条件.*数量无法核实/);
 assert.match(html,/问题已保留.*分组.*比较指标/);
 assert.match(html,/本次已用 3,545 Token.*不会自动重试.*另计用量/);
 assert.equal((html.match(/role="status"/g)||[]).length,1);
 assert.doesNotMatch(html,/internal-secret|HUB_DESIGN|options\.2|<button/);
});
test('design feedback never guesses usage or displays untrusted diagnostic fields',async()=>{
 for(const actualTokens of [null,undefined,-1,1.5,'3545',Number.MAX_SAFE_INTEGER+1]){
  const html=await render({...designJob,designFailure:{reason:'quantity',field:'internal-secret',optionNumber:9,actualTokens}});
  assert.match(html,/本次用量尚未核实/);
  assert.doesNotMatch(html,/internal-secret|第 9 项|\d Token/);
 }
 const zero=await render({...designJob,designFailure:{reason:'source',field:'examples',actualTokens:0}});
 assert.match(zero,/资料例证.*未通过核对.*本次已用 0 Token/);
 assert.doesNotMatch(zero,/数量无法核实/);
});
test('design feedback follows each matching failed job and does not parse older internal messages',async()=>{
 const designFailure={reason:'quantity',field:'controls',optionNumber:1,actualTokens:123};
 const html=await render({...designJob,designFailure},[user,{...user,id:'other'}]);
 assert.equal((html.match(/123 Token/g)||[]).length,1);
 assert.match(html,/第 1 项建议的控制方法/);
 assert.doesNotMatch(await render({...designJob,designFailure,status:'completed'}),/123 Token/);
 assert.doesNotMatch(await render(designJob),/internal-secret|数量无法核实|\d Token/);
});

test('low model balance blocks paid search while a verified result can still open a project draft',async()=>{
 const {default:Messages}=await server.ssrLoadModule('/pages/shared/AgentMessages.jsx');
 const messages=[{...user,meta:{reviewOffer:{terms:[['acupuncture']],scope:['europepmc']}}},
  {id:'answer',role:'assistant',content:'研究对照',meta:{sourceStatus:'snapshot',provenance:{
   webEvidence:{sources:[{id:'W1',title:'Study',url:'https://example.org',coverage:'abstract'}]},
   webOutput:{review:{rows:[{id:'W1',summary:'比较两组',fields:[]}],counts:[]}}}}}];
 const show=disabled=>renderToStaticMarkup(React.createElement(Messages,{messages,reviewContext:{
  sessionId:'s',search:()=>{},quotaBlocked:true,disabled}}));
 const isDisabled=(html,text)=>html.match(/<button[^>]*>[^<]*<\/button>/g)?.find(s=>s.includes(text))?.includes('disabled');
 assert.equal(isDisabled(show(false),'仅本次检索公开资料'),true);
 assert.equal(isDisabled(show(false),'形成课题草稿'),false);
 assert.equal(isDisabled(show(true),'形成课题草稿'),true);
});

test('a snapshot synthesis scopes absence to its selected sentences and leaves article quotes and the signed text intact',async()=>{
 const {visibleAnswer}=await import('../src/agent-study-conditions.js');
 const content='**综合判断**　部分研究仅报告组内变化。\n\n> 部分研究仅报告原文。';
 const m={role:'assistant',content,meta:{sourceStatus:'snapshot',provenance:{webOutput:{review:{frozen:true,narrative:{}}}}}};
 const text=visibleAnswer(m,content);
 assert.match(text,/仅限本批选句/);assert.match(text,/部分选句仅报告组内变化/);assert.match(text,/> 部分研究仅报告原文/);
 assert.equal(m.content,content);assert.equal(visibleAnswer({...m,role:'user'},content),content);
});

test('the authorized evidence row opens on a withheld summary and keeps the null phrase and original analysis population',async()=>{
 const {ResearchReview}=await server.ssrLoadModule('/pages/shared/ResearchReview.jsx');
 const quote='The intention-to-treat analysis found no statistically significant difference between groups.';
 const item={id:'W1',quote,summary:'本句待核实',withheld:true};
 const meta={sourceStatus:'snapshot',provenance:{webEvidence:{sources:[{id:'W1',title:'Trial',url:'https://example.org',coverage:'abstract'}]},
 webOutput:{review:{rows:[{id:'W1',fields:[]}],counts:[],frozen:true,narrative:{items:[item]}}}}};
 const renderReview=()=>renderToStaticMarkup(React.createElement(ResearchReview,{message:{meta}}));
 assert.match(renderReview(),/<details open="">\s*<summary>核对原文与研究条件/);
 assert.match(renderReview(),/不能据此认定等效/);assert(renderReview().includes(quote));
 const {review}=meta.provenance.webOutput;
 review.rows.push({id:'W3',fields:[]});review.excludedSources=['〔W3〕人群不符'];
 meta.provenance.webEvidence.sources.push({id:'W3',title:'Other',url:'https://example.org/other',coverage:'abstract'});
 assert.match(renderReview(),/未纳入综述.*人群不符/);
 meta.sourceStatus='restricted';assert.equal(renderReview(),'');
});

test('a frozen narrative distinguishes this batch from unread search matches and never exposes a revoked selection',async()=>{
 const {visibleAnswer}=await import('../src/agent-study-conditions.js');
 const content='## 小型叙述性综述\n\n**综合判断**　本次仅据选段。';
 const review={frozen:true,excluded:10,excludedSources:['A','B'],narrative:{items:[{},{}]}};
 const m={role:'assistant',content,meta:{sourceStatus:'snapshot',provenance:{webOutput:{review}}}};
 assert.match(visibleAnswer(m,content),/本批纳入 2 篇，已概括 2 篇。2 条未纳入/);
 review.narrative.items[0].withheld=true;
 assert.match(visibleAnswer(m,content),/已概括 1 篇，另有 1 篇仅保留原句待核对/);
 m.meta.sourceStatus='restricted';assert.equal(visibleAnswer(m,'授权已撤回'),'授权已撤回');
 assert.equal(m.content,content);
});

test('missing usage does not imply a free call, no evidence, or an automatic retry',async()=>{
 const html=await render({status:'failed',errorCode:'KNOWLEDGE_CHAT_FAILED',errorMessage:'MODEL_USAGE_INVALID:missing_usage'});
 assert.match(html,/用量待核实/);
 assert.match(html,/不会自动重试/);
 assert.doesNotMatch(html,/未调用模型|missing_usage|已扣费|未计费/);
});

test('temporary provider failures distinguish an interruption from absent evidence without exposing internals',async()=>{
 const job={status:'failed',errorCode:'KNOWLEDGE_CHAT_FAILED',errorMessage:'MODEL_ROUTE_UNAVAILABLE: deepseek-v4-pro:http_500'};
 for(const status of [500,502,503,504]){
  const html=await render({...job,errorMessage:job.errorMessage.replace('500',String(status))});
  assert.match(html,/模型服务暂时不可用/);
  assert.match(html,/核对本次用量/);
  assert.match(html,/不会自动重试/);
  assert.doesNotMatch(html,/http_|deepseek|未调用模型|未计费|已扣费/);
 }
 assert.match(await render({...job,synthesisFailure:{actualTokens:123}}),/123 Token/);
 assert.doesNotMatch(await render({...job,errorMessage:job.errorMessage+' unexpected'}),/unexpected|模型服务暂时不可用/);
});

test('candidate papers remain readable on a failed synthesis and never enable a plan or a second request',async()=>{
 const item={id:'W1',url:'https://europepmc.org/article/MED/123',title:'Paper title',source:'Europe PMC',abstract:'<img src=x>Study abstract',truncated:true};
 const literature={items:[item],partial:true};
 const active=await render({status:'processing',literature});
 assert.match(active,/正在生成 AI 解读/);
 const html=await render({status:'failed',literature,errorCode:'KNOWLEDGE_CHAT_FAILED',errorMessage:'MODEL_ROUTE_UNAVAILABLE: deepseek-v4-pro:http_500'});
 for(const text of [active,html]){
  assert.match(text,/Paper title/);assert.match(text,/原文摘要（节选）/);
  assert.match(text,/部分检索未完成/);assert.match(text,/&lt;img/);
  assert.doesNotMatch(text,/<img|核对方案依据|<button/);
 }
 assert.doesNotMatch(await render({status:'completed',literature}),/Paper title/);
 assert.doesNotMatch(await render({status:'failed',literature:{items:[{...item,url:'javascript:test'}]}}),/Paper title/);
});
