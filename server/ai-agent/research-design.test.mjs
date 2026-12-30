import test from 'node:test';
import assert from 'node:assert/strict';
import {designRequest,DESIGN_MODE,designMethods,acceptDesignOutput,designExamples,designReservationMaxTokens} from './research-design.mjs';
import {routeSkillTask} from './skill-routing.mjs';
import {createHash} from 'node:crypto';

test('design fit routes only standalone Hub methodology requests, never article, private data or writes',()=>{
 for(const text of ['梳理针灸情志病研究常见的研究设计，说明适用条件和偏倚','比较队列研究、病例对照研究与横断面研究的适用条件','针灸失眠研究该用什么研究设计？']){
  assert(designRequest(text),text);
  assert.equal(routeSkillTask({text,context:{kind:'hub'},researchDesignEnabled:true}).mode,DESIGN_MODE);
  assert.notEqual(routeSkillTask({text,context:{kind:'hub'}}).mode,DESIGN_MODE);
 }
 for(const text of ['解读这篇文章的研究设计','计算随机试验样本量','生成完整研究方案并保存草稿','联网查找最新研究设计','请翻译研究设计'])assert.equal(designRequest(text),false,text);
 assert.notEqual(routeSkillTask({text:'比较研究设计的适用条件',context:{kind:'article'},researchDesignEnabled:true}).mode,DESIGN_MODE);
});
const output=()=>({summary:'设计取决于研究问题和实施条件，不能按资料数量推断领域频率。',options:[{designId:'randomized',fit:'适于可伦理分配干预并有明确对照的问题。',bias:'随机序列不能代替分配隐藏，仍需核对失访与结局测量。',controls:'预先明确对照和结局，并核对隐藏流程及评估者盲法。',limits:'不能仅凭随机标签认定低偏倚。',methodIds:['M1','M3']}],examples:[],missing:['请补充目标人群、对照与主要结局。']});
test('method-only output has independently traceable methods and no forged Hub publication evidence',()=>{
 const r=acceptDesignOutput(JSON.stringify(output()),[]);
 assert.match(r.text,/适用条件/);assert.match(r.text,/偏倚与控制/);assert.match(r.text,/\[M1\]/);
 assert.match(r.text,/未取得匹配的已审核临床例证/);
 assert(r.methodology.every(m=>designMethods.some(ref=>ref.id===m.id&&ref.url===m.url)));
});
test('foreign methods, invented citations, URLs, numerical claims and formal bias grades fail closed',()=>{
 for(const mutate of [v=>v.options[0].methodIds=['M99'],v=>v.options[0].methodIds=['M2'],v=>v.summary+='[1]',v=>v.summary+=' https://evil.example',v=>v.summary+='有效率90%',v=>v.summary+='样本量一百例',v=>v.options[0].limits='本研究偏倚风险为低风险',v=>v.examples=[{index:1,designId:'randomized',reason:'随机分组'}]]){
  const v=output();mutate(v);assert.throws(()=>acceptDesignOutput(JSON.stringify(v),[]),/DESIGN_OUTPUT/);
 }
});
test('source examples require exact selected-text identity and conservative design cues',()=>{
 const sources=[{index:1,title:'机制探讨',snippetField:'abstract',snippetHash:'x'}],texts=[{index:1,text:'从古籍讨论针灸情志病机制。'}];
 assert.throws(()=>designExamples(sources,texts),/DESIGN_EVIDENCE/);
});
test('nonrandomization, explicit negation and review citations never become primary RCT evidence',()=>{
 for(const text of ['本研究采用非随机对照设计。','本研究未采用随机分组。','方法：患者无法随机分组。','本系统综述纳入随机对照试验。','目的：既往患者随机分组研究显示效果。方法：本研究进行文献综述。','Methods: No participants were randomized.','Methods: Patients were never randomized.','Methods: Patients were enrolled without being randomized.','Methods: Patients were nonrandomized.','Methods: Patients cannot be randomized.','Methods: Patients can’t be randomized.','Methods: Patients won’t be randomized.']){
  const s={index:1,title:'研究方法',snippetField:'abstract',snippetHash:createHash('sha256').update(text).digest('hex')},examples=designExamples([s],[text]);
  assert(!examples[0].cues.includes('randomized'));
  const v=output();v.examples=[{index:1,designId:'randomized'}];assert.throws(()=>acceptDesignOutput(JSON.stringify(v),examples),/DESIGN_OUTPUT/);
 }
 const v=output();v.options[0].methodIds=['M3'];assert.throws(()=>acceptDesignOutput(JSON.stringify(v),[]),/DESIGN_OUTPUT/);
 for(const text of ['方法：采用随机数字表法将患者分为观察组与对照组。','方法：患者依据随机数字表法分为观察组与对照组。'])assert(designExamples([{title:'试验',snippetField:'abstract',snippetHash:createHash('sha256').update(text).digest('hex')}],[text])[0].cues.includes('randomized'));
 for(const text of ['Methods: Patients were randomized to intervention or control.','Methods: Participants were randomly assigned to intervention or control.'])assert(designExamples([{title:'Trial',snippetField:'abstract',snippetHash:createHash('sha256').update(text).digest('hex')}],[text])[0].cues.includes('randomized'));
 const text='结合古籍记载探讨机制。';assert.deepEqual(designExamples([{title:'研究进展',snippetField:'abstract',snippetHash:createHash('sha256').update(text).digest('hex')}],[text])[0].cues,[]);
});
test('native eight-call reservation units cover the single bound request without multiplying its prompt again',()=>{
 const messages=[{role:'system',content:'方法'.repeat(2000)},{role:'user',content:'合成问题'}],maxTokens=1536,upper=2*Buffer.byteLength(JSON.stringify(messages))+4096+maxTokens;
 const perCall=designReservationMaxTokens(messages,maxTokens);assert(perCall*8>=upper);assert(perCall*8<upper+8);assert.throws(()=>designReservationMaxTokens(messages,NaN));
});

test('output rejection retains only bounded reason, field path and exact output digest',()=>{
 const cases=[
  {raw:'not JSON private-payload',reason:'json',path:'root'},
  {value:{...output(),extra:'private-payload'},reason:'schema',path:'root'},
  {change:v=>v.options[0].fit='样本量一百例',reason:'quantity',path:'options.0.fit'},
  {change:v=>v.options[0].methodIds=['M99'],reason:'method',path:'options.0.methodIds'},
  {change:v=>v.examples=[{index:1,designId:'randomized'}],reason:'schema',path:'root'},
  {change:v=>v.options[0].fit='https://private.example/sensitive',reason:'format',path:'options.0.fit'},
  {change:v=>v.options[0].fit='证明疗效有效',reason:'assertion',path:'options.0.fit'},
 ];
 for(const c of cases){const v=c.value??output();c.change?.(v);const raw=c.raw??JSON.stringify(v);assert.throws(()=>acceptDesignOutput(raw,[]),e=>{assert.equal(e.code,'HUB_DESIGN_OUTPUT_INVALID');assert.equal(e.message,'HUB_DESIGN_OUTPUT_INVALID:'+c.reason+':'+c.path+':'+createHash('sha256').update(raw).digest('hex'));assert(!e.message.includes('private'));assert(e.message.length<180);return true;});}
});
test('source diagnostic never renders an unsupported inferred classification',()=>{
 const v=output();v.examples=[{index:1,designId:'randomized'}];assert.throws(()=>acceptDesignOutput(JSON.stringify(v),[{index:1,cues:[]}]),e=>{assert.equal(e.code,'HUB_DESIGN_OUTPUT_INVALID');assert.match(e.message,/^HUB_DESIGN_OUTPUT_INVALID:source:examples.0:/);return true;});
});
test('non-numerical methodology idioms do not become person counts, scores or class counts',()=>{
 for(const text of ['对照应来自同一人群。','应统一分类标准。','应统一分配流程。']){
  const v=output();v.options[0].controls=text;
  assert(acceptDesignOutput(JSON.stringify(v),[]).text.includes(text));
 }
 for(const text of ['同一人群纳入一百例。','统一分类后的正确率为90%。','统一分配一百名患者。','同一人群评分降低两分。','应比较两组干预。','应进行一次测量。']){
  const v=output();v.options[0].controls=text;
  assert.throws(()=>acceptDesignOutput(JSON.stringify(v),[]),/HUB_DESIGN_OUTPUT_INVALID:quantity:options.0.controls:/);
 }
});

test('a redundant bound method tail is rendered only through the verified methodIds',()=>{
 const v=output();v.options[0].controls='可核对随机序列生成、分配隐藏、盲法对象、盲态维护、主要终点和评估者；参考M1。';
 const raw=JSON.stringify(v),r=acceptDesignOutput(raw,[]);assert.match(r.text,/可核对随机序列生成、分配隐藏、盲法对象、盲态维护、主要终点和评估者/);assert(!r.text.includes('参考M1'));assert.deepEqual(r.validation.methodIds,['M1','M3']);assert.equal(JSON.stringify(v),raw);assert.equal(r.validation.proposalHash,createHash('sha256').update(JSON.stringify(v)).digest('hex'));
 for(const tail of ['；参见 M1、M3。',';参考M1,M3.']){const x=output();x.options[0].controls+=tail;assert(!acceptDesignOutput(JSON.stringify(x),[]).text.includes('参考M1'));}
});
test('method tail normalization never repairs foreign, unbound or embedded references and scientific claims',()=>{
 for(const text of ['核对方法；参考M99。','核对方法；参考M2。','核对方法；参考M1、M2。','核对方法M1。','参考M1的措施。','核对方法；参考M1[1]。','核对方法；参考M1。另有正文。','核对方法；参考M1。；参考M1。','；参考M1。','核对方法；参考M1/M3。','核对方法 https://bad.example；参考M1。','纳入一百例；参考M1。','有效率90%；参考M1。','证明疗效有效；参考M1。']){const v=output();v.options[0].controls=text;assert.throws(()=>acceptDesignOutput(JSON.stringify(v),[]),/HUB_DESIGN_OUTPUT_INVALID/);}
 const v=output();v.summary+='；参考M1。';assert.throws(()=>acceptDesignOutput(JSON.stringify(v),[]),/HUB_DESIGN_OUTPUT_INVALID:format:summary/);
});

test('the bound M6 time zero term becomes a Chinese time origin without admitting numerical claims',()=>{
 const cohort=text=>{const v=output();v.options=[{...v.options[0],designId:'cohort',methodIds:['M6'],controls:text}];return v;};
 const r=acceptDesignOutput(JSON.stringify(cohort('可核对time zero、基线窗口、暴露与结局测量、随访和删失规则；参考M6。')),[]);assert.match(r.text,/时间起点、基线窗口/);assert(!r.text.includes('time zero'));assert.deepEqual(r.validation.methodIds,['M6']);
 const followup=acceptDesignOutput(JSON.stringify(cohort('需明确time zero与随访。')),[]);
 assert.match(followup.text,/需明确时间起点与随访/);
 const wording='明确源人群、time zero、基线窗口、暴露定义；基线变量在time zero前可测；标准化测量，核对各组可比性。';
 const raw=JSON.stringify(cohort(wording));
 const checked=acceptDesignOutput(raw,[]);
 assert.equal(checked.text.match(/时间起点/g)?.length,2);
 assert.equal(checked.validation.proposalHash,createHash('sha256').update(raw).digest('hex'));
 assert.match(acceptDesignOutput(JSON.stringify(cohort('基线协变量应在 Time Zero 前完成测量，采用相同标准和共同起点。')),[]).text,/时间起点/);
 const unbound=output();unbound.options[0].controls=wording;
 assert.throws(()=>acceptDesignOutput(JSON.stringify(unbound),[]),/HUB_DESIGN_OUTPUT_INVALID:quantity:/);
 for(const text of ['基线变量在time zero前可测，随访两年。','基线变量在time zero前可测；纳入120人。','基线变量在time zero前可测，新增三组。','基线变量在time zero前可测；zero事件。','基线变量在time zero小时前可测。','疗效在time zero前可测。','time zero与随访两年。','time zero后随访两年。','time zero纳入一百例。','time zero评分降低两分。','time zero0。','time zero%。','time zero例。','time zero events。','zero事件。','atime zero。'])assert.throws(()=>acceptDesignOutput(JSON.stringify(cohort(text)),[]),/HUB_DESIGN_OUTPUT_INVALID:quantity:/);
 const v=output();v.options[0].controls='可核对time zero。';assert.throws(()=>acceptDesignOutput(JSON.stringify(v),[]),/HUB_DESIGN_OUTPUT_INVALID:quantity:/);
});

test('a group comparison is a design constraint only for the same explicitly requested endpoint',()=>{
 const question='如何设计比较两组多模态特征的研究？';
 const v=output();v.summary='比较两组多模态特征时，先明确目标人群。';
 v.options[0].fit='适于比较两组的多模态特征。';
 const raw=JSON.stringify(v),accepted=acceptDesignOutput(raw,[],question);
 assert(accepted.text.includes(v.summary));assert(accepted.text.includes(v.options[0].fit));
 assert.equal(accepted.validation.proposalHash,createHash('sha256').update(raw).digest('hex'));
 for(const other of [undefined,'比较研究设计','比较三组多模态特征','比较两组临床指标','不比较两组多模态特征']){
  assert.throws(()=>acceptDesignOutput(raw,[],other),/HUB_DESIGN_OUTPUT_INVALID:quantity:summary:/);
 }
 for(const claim of ['比较三组多模态特征','比较两组结局','应比较两组干预','另设两组','纳入一百例','评分下降两分','有效率90%','研究设计可分为两类']){
  const changed={...v,summary:v.summary+claim};
  assert.throws(()=>acceptDesignOutput(JSON.stringify(changed),[],question),/HUB_DESIGN_OUTPUT_INVALID:quantity:summary:/);
 }
});

test('later options can refer to the same named groups without repeating the verb',()=>{
 const question='如何设计比较两组多模态特征的观察研究？', v=output();
 v.options[0].fit='适于描述某时点两组多模态特征的分布。';
 assert(acceptDesignOutput(JSON.stringify(v),[],question).text.includes(v.options[0].fit));
 for(const fit of ['另设两组多模态特征','新增两组多模态特征','描述两组临床特征','两组多模态特征差异为两分','两组多模态特征各测三项','比较十二组多模态特征']){
  v.options[0].fit=fit;
  assert.throws(()=>acceptDesignOutput(JSON.stringify(v),[],question),/INVALID:quantity:/);
 }
});
test('anaphoric references to the requested groups never license additional counts',()=>{
 const q='如何设计比较两组多模态特征的研究？',v=output(),accept=()=>acceptDesignOutput(JSON.stringify(v),[],q);
 v.options[0].fit='暴露在结局前确定，且两组有共同随访起点。';
 assert(accept().text.includes(v.options[0].fit));
 assert.throws(()=>acceptDesignOutput(JSON.stringify(v),[]),/INVALID:quantity:/);
 for(const fit of ['另设两组进行比较','分为两组进行比较','两组均纳入三十例','两组之间相差六分','两组基线均值为五']){v.options[0].fit=fit;assert.throws(accept,/INVALID:quantity:/);}
});

test('explicit comparison counts bind only to the specified endpoint and its group references',()=>{
 for(const [question,fit] of [
  ['比较两组特征研究设计','需明确两组的界定，确保两组同源，统一分组、统一分析流程。'],
  ['比较两组多模态特征的研究设计','两组定义应事先明确，两组抽样框须可比。'],
  ['如何对比 2 组的多模态特征？','比较两组多模态特征时，核对两组是否来自同一总体。'],
  ['研究对象已分为两组，比较多模态特征','两组的定义和共同来源应先明确。'],
  ['两组比较基线指标','两组间可能存在选择偏倚。'],
  ['比较三组临床指标','三组临床指标均需使用统一分层标准。'],
  ['比较两组特征','评估同一组的选择偏倚，说明两组如何定义。'],
  ['拟比较两组特征','需核对两组的来源、两组在同期的测量方式及两组间的可比性。']
 ]){
  const v=output();v.options[0].fit=fit;
  assert(acceptDesignOutput(JSON.stringify(v),[],question).text.includes(fit),fit);
 }
});
test('a requested comparison cannot authorize new groups, numbers, outcomes or a different comparison',()=>{
 const q='如何设计比较两组多模态特征的观察研究？';
 for(const [question,fit] of [
  ...['不需要比较两组多模态特征','禁止对比两组多模态特征','并非比较两组多模态特征','如果比较两组多模态特征','是否比较两组多模态特征','比较两组多模态特征还是三组多模态特征','比较十二组多模态特征'].map(x=>[x,'描述两组多模态特征']),
  ...['设置两组多模态特征','推荐将患者随机分为两组多模态特征','另设 2 组多模态特征','两组定义明确，各三十 例','两 组均二十 名','两组之间差为三','效应值为三','两组各招募50人','两组的临床指标','统一分组后总分为八','两组同源，随访三个月','三组定义相同','两组同源，每组 twenty participants','引入两组多模态特征','两组各有一百例','两组比例为二比一','按两组多模态特征再分成两组','将受试者分为两组进行观察'].map(x=>[q,x])
 ]){
  const v=output();v.options[0].fit=fit;
  assert.throws(()=>acceptDesignOutput(JSON.stringify(v),[],question),/INVALID:quantity:options.0.fit:/,question+' / '+fit);
 }
});

test('focused measurement advice omits the unrelated design taxonomy and retains checked method links',()=>{
 const text='基线与复查的测量方法不同，怎样判断是否可比？';
 const result=acceptDesignOutput(JSON.stringify(output()),[],text);
 assert.doesNotMatch(result.text,/分类口径/);
 assert.match(result.text,/方法学依据/);
 assert.match(result.text,/\[M1\]/);
 assert.match(acceptDesignOutput(JSON.stringify(output()),[],'常用研究设计如何分类？').text,/分类口径/);
});

test('paired changes can be discussed jointly without authorizing counts or results',()=>{
 const q='复健前后步速和握力如何比较，是否同步变化？';
 const proposal=output();
 proposal.summary='同一受试者测量后先比较各自变化，再看两项变化是否相关。';
 assert.match(acceptDesignOutput(JSON.stringify(proposal),[],q).text,/各项变化是否相关/);
 for(const extra of ['效应值为三','纳入两组患者','一百两项指标各自变化','随访两个月','两项变化均显著提高']){
  const v=output();v.summary=proposal.summary+extra;
  assert.throws(()=>acceptDesignOutput(JSON.stringify(v),[],q),/INVALID:quantity/);
 }
});

test('only exact follow-up and timed instrument references from the cohort question can become neutral labels',()=>{
 const q='我们在同一批受试者训练前和第4周各测了一次2分钟平衡测试和耐力评分。有的人第4周只测一项。数据该怎么整理和分析？';
 const sample='同一批受试者在训练前和第4周各测一次2分钟平衡测试和耐力评分，属于按人配对的纵向观察。';
 const check=(phrase,query=q)=>{
  const v=output();Object.assign(v.options[0],{designId:'cohort',methodIds:['M6'],fit:phrase});
  return acceptDesignOutput(JSON.stringify(v),[],query);
 };
 const incomplete=check(sample+'仅测一项时，另一项缺测，任一项指标均须独立质控。');
 assert.match(incomplete.text,/其他指标缺测/);
 assert.throws(()=>check('仅测一项时，另一项缺测。',q.replace('只测一项','缺测')),/quantity/);
 const {text}=check(sample);assert.match(text,/复测/);assert.doesNotMatch(text,/第4周|2分钟|各测一次/);
 for(const phrase of [sample.replace('4周','5周'),sample.replace('2分钟','12分钟'),sample.replace('一次','两次'),sample+'平均改善4分。',sample+'共4例。',sample+'差异为2分钟。',sample+'分为4组。'])assert.throws(()=>check(phrase),/quantity/);
 assert.throws(()=>check(sample,'训练前后怎么测？'),/quantity/);
});

test('paired advice distinguishes per-outcome observation sets from joint changes without adding findings',()=>{
 const proposal=output();
 Object.assign(proposal.options[0],{designId:'cohort',methodIds:['M6']});
 const read=q=>acceptDesignOutput(JSON.stringify(proposal),[],q);
 const a=read('同批参与者基线和第12周重复测量步速及评分，有缺测，数据如何整理并分析？');
 assert.match(a.text,/保留其他指标的有效配对/);
 assert.doesNotMatch(a.text,/散点图/);
 const b=read('训练前后步速增得多，耐力是不是也增得多？前后怎么测、数据怎么配对、该怎么分析？');
 assert.match(b.text,/各相关指标均有有效配对/);
 assert.match(b.text,/散点图/);
 assert.equal(a.validation.proposalHash,b.validation.proposalHash);
 assert.notEqual(a.validation.outputHash,b.validation.outputHash);
 assert.doesNotMatch(read('如何比较队列研究与病例对照研究？').text,/配对分析核对/);
});

test('designing a comparative observational study can include limits of the evidence without requesting a literature search',()=>{
 const ask=(text,options={})=>routeSkillTask({text,context:{kind:'hub'},researchReviewEnabled:true,researchDesignEnabled:true,smartSearchEnabled:true,networkIntent:{schema:'hub-network-intent.v1',enabled:false},...options});
 for(const text of [
  '生产合成验收1218：如何设计一项比较两组多模态特征的观察研究？请简明说明研究设计、混杂因素、证据局限、哪些结论无法推出，并列出可回看的依据。',
  '请问怎样设计一项对比两组特征的观察性研究？请说明混杂和证据的局限性。',
  '如何设计比较两组多模态特征的观察研究？',
  '对比两组特征，研究设计怎么选？证据有哪些局限？',
 ]){
  const selected=ask(text);
  assert.equal(selected.mode,DESIGN_MODE,text);
  assert.equal(selected.scope,'read-only-design-fit');
  assert.deepEqual(selected.requiredTools,['hub_source_search']);
  assert.equal(selected.anchorQuestion,text);
  assert.notEqual(ask(text,{researchDesignEnabled:false}).mode,DESIGN_MODE);
  assert.notEqual(ask(text,{context:{kind:'article'}}).mode,DESIGN_MODE);
 }
 for(const text of ['如何设计一项观察研究并检索证据局限？','如何设计一项观察研究，并保存草稿？','根据患者编号设计观察研究，说明证据局限','根据本院数据，怎样设计观察性研究？','这篇研究设计有哪些证据局限？','这批证据的局限如何？','查找两组的观察研究证据','结合已有证据的局限比较研究设计','如何设计一项观察研究并计算样本量？','研究设计怎么选？证据等级如何？','如何设计一项观察性研究，再综述既往证据局限？']){
  assert.equal(designRequest(text),false,text);
 }
});
