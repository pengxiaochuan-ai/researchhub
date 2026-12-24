import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('./smart-search-grounding.mjs').catch(()=>({}));
const source={id:'W1',url:'https://www.nccih.nih.gov/health/acupuncture-effectiveness-and-safety',title:'Acupuncture: Effectiveness and Safety | NCCIH',coverage:'webpage-excerpt',text:'How acupuncture works is not fully understood. Acupuncture has nonspecific effects (effects due to incidental aspects of a treatment rather than its main mechanism of action).',retrievedAt:'2026-11-12T00:00:00Z'};
const quote='How acupuncture works is not fully understood.';
const fact={kind:'source_fact',text:'针灸的作用机制尚未完全阐明。',sourceIds:['W1'],quotes:[{sourceId:'W1',text:quote}]};
const inference={kind:'ai_inference',text:'设计对照时，建议分别考虑特异性和非特异性效应；这不证明原文研究存在盲法缺陷。',sourceIds:['W1'],quotes:[{sourceId:'W1',text:'Acupuncture has nonspecific effects (effects due to incidental aspects of a treatment rather than its main mechanism of action).'}]};
const raw=claims=>JSON.stringify({claims,limitations:'本次只读取网页选段，不能代表全文。'});
function accept(claims,sources=[source]){assert.equal(typeof api.acceptGroundedAnswer,'function');return api.acceptGroundedAnswer(raw(claims),sources);}

test('facts expose their exact supporting excerpt while methodological inference is visibly not a source conclusion',()=>{
 const r=accept([fact,inference]);assert(r.text.includes('原文事实'));assert(r.text.includes('AI推论（非原文结论）'));assert(r.text.includes(quote));assert(r.text.includes(inference.text));assert.equal(r.grounding.claims[0].quotes[0].text,quote);
});
test('the original unsupported NCCIH blinding paragraph is locally withheld, not promoted to inference or allowed to hide other facts',()=>{
 const r=accept([fact,{...fact,text:'由于假针灸对照难以完全盲法，疗效评估存在方法学挑战。',quotes:[{sourceId:'W1',text:'Sham acupuncture procedures are difficult to blind completely.'}]}]);
 assert(r.text.includes(fact.text));assert(!r.text.includes('由于假针灸对照'));assert(r.text.includes('依据不足'));assert.equal(r.grounding.claims[1].status,'withheld');
 const borrowed=accept([fact,{...fact,text:'NCCIH指出假针灸难以完全盲法。',quotes:inference.quotes}]);assert(!borrowed.text.includes('NCCIH指出假针灸'));
});
test('WHO authorization cannot be inferred from third-party repository inclusion, including in limitations',()=>{
 const third={...source,url:'https://repository.gheli.harvard.edu/repository/14380/',title:'Anxiety Disorders',text:'This fact sheet from the World Health Organization describes anxiety disorders.'},f={...fact,text:'该目录收录WHO焦虑障碍资料。',quotes:[{sourceId:'W1',text:third.text}]};
 const r=accept([f,{...f,text:'所有数据均来自WHO官方或经WHO授权的资料。'}],[third]);assert(r.text.includes(f.text));assert(!r.text.includes('所有数据均来自'));assert(r.text.includes('授权关系'));
 const extra=api.acceptGroundedAnswer(JSON.stringify({claims:[f],limitations:'所有数据均来自WHO官方或经WHO授权的资料。'}),[third]);assert(!extra.text.includes('经WHO授权的资料'));assert(extra.text.includes('授权关系'));
});
test('honest unknown authorization is retained, but a negative clause cannot conceal a positive authorization claim',()=>{
 const negative={...inference,text:'目录收录不代表WHO授权；当前选段无法确认授权关系。'};
 assert(accept([fact,negative]).text.includes(negative.text));
 const r=accept([fact,{...inference,text:'目录收录不代表WHO授权，但本资料已经WHO授权。'}]);assert(!r.text.includes('本资料已经WHO授权'));
 for(const text of ['该页面不是WHO官方网页而是WHO授权的转载。','目录收录不等于WHO授权且本资料已经WHO授权。'])assert(!accept([fact,{...inference,text}]).text.includes(text));
});
test('a third-party page cannot become a WHO official page through an unrelated negation or common wording variant',()=>{
 const third={...source,url:'https://repository.gheli.harvard.edu/repository/14380/'};
 for(const text of ['目录收录不代表WHO授权且本页面属于WHO官方页面。','这不是随机网页而是WHO官方网页。','该页面属于WHO官网。','This is the official webpage of WHO.'])assert(!accept([fact,{...inference,text}],[third]).text.includes(text));
 const negative='该页不是WHO官方网页。';assert(accept([fact,{...inference,text:negative}],[third]).text.includes(negative));
});
test('facts require every cited source to carry an exact quote and fabricated IDs remain fatal',()=>{
 const second={...source,id:'W2',text:'A different public source with no claim-specific evidence.'};
 const r=accept([fact,{...fact,text:'两来源共同证明了同一结论。',sourceIds:['W1','W2']}],[source,second]);assert(!r.text.includes('两来源共同证明'));
 assert.throws(()=>accept([{...fact,sourceIds:['W999']}]),/SMART_OUTPUT_INVALID/);
 const forged=accept([fact,{...fact,text:'另一项事实。',quotes:[{sourceId:'W2',text:quote}]}],[source,second]);assert(!forged.text.includes('另一项事实'));
});
test('a supported quote is not borrowed from a different source and neither quotes nor prose may create model URLs',()=>{
 const second={...source,id:'W2',url:'https://example.org/',text:'Different source.'};
 assert(!accept([fact,{...fact,text:'伪引文结论。',sourceIds:['W2'],quotes:[{sourceId:'W2',text:quote}]}],[source,second]).text.includes('伪引文结论'));
 assert.throws(()=>accept([{...fact,text:'见 https://invented.example/'}]),/SMART_OUTPUT_INVALID/);
});
test('missing or malformed grounding cannot silently fall back to the old free-form answer',()=>{
 assert.equal(typeof api.acceptGroundedAnswer,'function');
 for(const value of [{answer:'旧自由文本',sourceIds:['W1'],limitations:'scope'},{claims:[],limitations:'scope'},{claims:[{...fact,kind:'unknown'}],limitations:'scope'}])assert.throws(()=>api.acceptGroundedAnswer(JSON.stringify(value),[source]),/SMART_OUTPUT_INVALID/);
});
test('limitations cannot bypass paragraph grounding with unquoted scientific assertions',()=>{
 const r=api.acceptGroundedAnswer(JSON.stringify({claims:[fact],limitations:'NCCIH指出所有假针灸研究均无法盲法，且已被证明有效。'}),[source]);assert(!r.text.includes('所有假针灸研究'));assert(r.text.includes('网页选段'));
});
test('grounding receipts remain source-bound and cannot be altered after delivery',()=>{
 const r=accept([fact,inference]);assert.equal(typeof api.assertGroundingReceipt,'function');assert.doesNotThrow(()=>api.assertGroundingReceipt(r.validation,[source]));
 const tampered=structuredClone(r.validation);tampered.grounding.claims[0].quotes[0].text='invented';assert.throws(()=>api.assertGroundingReceipt(tampered,[source]));
 assert.throws(()=>api.assertGroundingReceipt(r.validation,[{...source,text:'The source changed.'}]));
});
test('a locally withheld paragraph with both valid and invented quotes remains withheld on refresh without restricting other facts',()=>{
 const text='本段不得作为来源事实交付。',r=accept([fact,{...fact,text,quotes:[...fact.quotes,{sourceId:'W1',text:'An invented extra sentence which the source does not contain.'}]}]);
 assert(!r.text.includes(text));assert(r.text.includes(fact.text));assert.equal(r.grounding.claims[1].status,'withheld');assert.doesNotThrow(()=>api.assertGroundingReceipt(r.validation,[source]));
});
test('whitespace padding and a punctuation-only match do not count as a supporting excerpt',()=>{
 for(const text of ['            ','           .']){
  const r=accept([fact,{...fact,text:'空依据不得交付。',quotes:[{sourceId:'W1',text}]}]);assert(!r.text.includes('空依据不得交付'));assert.equal(r.grounding.claims[1].status,'withheld');assert.doesNotThrow(()=>api.assertGroundingReceipt(r.validation,[source]));
 }
});

test('a translated full date keeps its quoted format without loosening number filtering or altering stored claims',()=>{
 const q='Last reviewed: 30 January 2026';
 const dated={...source,text:q};
 const claim={...fact,text:'复审时间为 2026 年 1 月 30 日，样本量 999。',quotes:[{sourceId:'W1',text:q}]};
 const render=c=>api.acceptGroundedAnswer(raw([c]),[dated],s=>s.replace(/\b(1|999)\b/g,'待核'));
 const ok=render(claim);
 assert.match(ok.text,/复审时间为 30 January 2026，样本量 待核/);
 assert.equal(ok.grounding.claims[0].text,claim.text);
 api.assertGroundingReceipt(ok.validation,[dated]);
 assert.match(render({...claim,text:'2026 年 1 月 29 日'}).text,/待核 月 29 日/);
 assert.match(render({...claim,kind:'ai_inference'}).text,/待核 月 30 日/);
});

test('compact synthesis links each inference to exactly the quoted papers, rejecting stale or invented references',()=>{
 const read=[{...source,kind:'public-research-record'},{...source,kind:'public-research-record',id:'W2',url:'https://example.org/paper',text:'Only a different measure was collected.'}];
 const data={facts:[{id:'W1',text:'首篇事实。',quote},{id:'W2',text:'另一指标。',quote:read[1].text}],limits:{text:'指标不同。',refs:['W2']},gap:{text:'两者缺少直接对比。',refs:['W1','W2']},proposal:{text:'应做直接比较。',refs:['W1']}};
 const expand=o=>api.expandPaperSynthesis(JSON.stringify(o),read);
 const valid=api.acceptGroundedAnswer(expand(data),read);
 assert.equal(valid.grounding.claims.length,5);
 assert.equal(valid.grounding.claims[2].quotes[0].text,read[1].text);
 assert.deepEqual(valid.grounding.claims[3].sourceIds,['W1','W2']);
 api.assertGroundingReceipt(valid.validation,read);
 for(const refs of [[],['W3'],['W1','W1'],null])assert.throws(()=>expand({...data,proposal:{...data.proposal,refs}}));
 assert.throws(()=>expand({...data,facts:[data.facts[0],data.facts[0]]}));
 assert.throws(()=>expand({...data,facts:[data.facts[0]]}));
 assert.throws(()=>api.expandPaperSynthesis(JSON.stringify(data),[read[0],{...read[1],coverage:'search-snippet'}]));
 const wrong=api.acceptGroundedAnswer(expand({...data,facts:[data.facts[0],{...data.facts[1],quote}]}),read);
 assert.deepEqual(wrong.grounding.claims.map(c=>c.status),['delivered','withheld','withheld','withheld','delivered']);
 assert(!wrong.text.includes('两者缺少直接对比'));
});

test('verified quotations preserve statistical comparisons while markup remains inert',()=>{
 const q='Group A (P < 0.01), group B (P > 0.05), N>=12 and x<.5. <b>Reported</b>';
 const c={...fact,quotes:[{sourceId:'W1',text:q}]},record={...source,text:q};
 const result=accept([c],[record]);
 assert.ok(result.text.includes('Group A (P < 0.01), group B (P > 0.05), N>=12 and x<.5.'));
 assert.doesNotMatch(result.text,/<\/?b>/);
 assert.equal(result.grounding.claims[0].quotes[0].text,q);
 api.assertGroundingReceipt(result.validation,[record]);
});

test('month and year use only the matching short quote and do not salvage an unverified day',()=>{
 const q='Replaces the earlier guideline (October 2009).';
 const page={...source,text:q+' Updated November 2009.'};
 const claim={...fact,text:'原版于 2009 年 10 月发布。',quotes:[{sourceId:'W1',text:q}]};
 const run=c=>api.acceptGroundedAnswer(raw([c]),[page],t=>t.replace(/1[01]/g,'待核'));
 const out=run(claim);
 assert.ok(out.text.includes('原版于 October 2009发布。'));
 api.assertGroundingReceipt(out.validation,[page]);
 assert.match(run({...claim,text:'2009 年 11 月'}).text,/待核 月/);
 assert.match(run({...claim,text:'2009 年 10 月 12 日'}).text,/待核 月 12 日/);
 assert.match(run({...claim,kind:'ai_inference'}).text,/待核 月/);
});

test('paper sentence IDs bind to the exact source and the actual bounded transcript',()=>{
 const read=[{...source,kind:'public-research-record',text:'Paper title\nFirst group changed over time. The second test was inconclusive.'},
  {...source,kind:'public-research-record',id:'W2',url:'https://example.org/two',text:'Another title\nRecovery was recorded at discharge.'}];
 assert.deepEqual(api.paperSentences({...read[0],title:'Only a title is available.',text:'Only a title is available.'}),[]);
 const shown=read.map(s=>({id:s.id,choices:api.paperSentences(s)}));
 assert.deepEqual(shown[0].choices.map(c=>c.text),['First group changed over time.','The second test was inconclusive.']);
 const first={id:'W1',text:'证据尚不充分。',key:'W1.S2'};
 const second={id:'W2',text:'出院时测量。',key:'W2.S1'};
 const data={facts:[first,second],limits:{text:'时点不同。',refs:['W2']},gap:{text:'还需比较。',refs:['W1','W2']},proposal:{text:'可比较同一时点。',refs:['W1']}};
 const expand=(value=data,visible=shown)=>api.expandPaperSynthesis(JSON.stringify(value),read,visible);
 const rendered=api.acceptGroundedAnswer(expand(),read);
 assert.equal(rendered.grounding.claims[0].quotes[0].text,'The second test was inconclusive.');
 assert.deepEqual(rendered.grounding.claims[3].quotes,rendered.grounding.claims.slice(0,2).flatMap(c=>c.quotes));
 assert.equal(rendered.grounding.claims.filter(c=>c.status==='delivered').length,5);
 api.assertGroundingReceipt(rendered.validation,read);
 assert.throws(()=>api.assertGroundingReceipt(rendered.validation,[{...read[0],text:'Only a different measure was collected.'},read[1]]));
 for(const change of [{key:'W2.S1'},{key:'W1.S0'},{key:'W1.S20'},{key:['W1.S2']},{quote:'An invented quotation.'}]){
  assert.throws(()=>expand({...data,facts:[{...first,...change},second]}),/SMART_OUTPUT_INVALID/);
 }
 assert.throws(()=>expand(data,[{id:'W1',choices:shown[0].choices.slice(0,1)},shown[1]]),/SMART_OUTPUT_INVALID/);
 assert.throws(()=>expand(data,[{id:'W1',choices:[{key:first.key,text:'Another source entirely.'}]},shown[1]]),/SMART_OUTPUT_INVALID/);
 assert.deepEqual(api.paperSentences({...read[0],text:'Title\nAn incomplete excerpt\n[…]\ntruncated passage. Full passage follows here. No ending'}).map(c=>c.text),['Full passage follows here.']);
});

test('a preview hides estimates across populations and restores only a verified original sentence',()=>{
 const quote='In the primary population improvement was reported (ratio 0.47, 95% CI 0.30-0.73, P < 0.01).';
 const paper={...source,kind:'public-research-record',text:'Study title\n'+quote+' In another group the ratio was 0.79.'};
 const sentence=api.paperSentences(paper)[0];
 const display=api.paperPreview(sentence.text);
 assert(!/\d/.test(display));
 const proposal=JSON.stringify({facts:[{id:'W1',text:'目标人群报告改善。',key:sentence.key}],...Object.fromEntries(['limits','gap','proposal'].map(k=>[k,{text:'需按人群独立验证。',refs:['W1']}]))});
 const present=text=>api.expandPaperSynthesis(proposal,[paper],[{id:'W1',choices:[{key:sentence.key,text}]}]);
 assert.equal(JSON.parse(present(display)).claims[0].quotes[0].text,quote);
 assert.throws(()=>present('Different group.'),/SMART_OUTPUT_INVALID/);
 assert.equal(api.paperNarrative('定性描述','经安全检查的定性描述'),'经安全检查的定性描述');
 for(const text of ['模型换算为降低21%。','明显改善◇。','率比０.４７。','待核【待确定性 Skill 结果】周']){
  const out=api.paperNarrative(text,text);
  assert(!out.includes(text)&&out.includes('已省略'));
 }
});

test('selection isolates the only visible result per source, without joining neighboring populations',()=>{
 const visible=['W1','W2'].map(id=>({id,choices:[{key:id+'.S1',text:'Secondary comparison.'},{key:id+'.S2',text:'Research outcome.'}]}));
 const picks=visible.map(({id})=>({id,key:id+'.S2'}));
 const choose=picks=>api.pickPaperSentences(JSON.stringify({picks}),visible);
 assert(choose(picks).every(x=>x.choices.length===1&&x.choices[0].text==='Research outcome.'));
 for(const bad of [[],[picks[0],picks[0]],[{...picks[0],key:'W1.S9'},picks[1]],[{...picks[0],notes:'extra'},picks[1]]])assert.throws(()=>choose(bad),/SMART_OUTPUT_INVALID/);
 assert.equal(api.paperPreview('It improved (SMD = -0.4, 95% CI -0.6 to -0.2).'),'It improved.');
 assert.match(api.paperPreview('It improved (but not in patients after 12 weeks).'),/not in patients/);
});

test('compact synthesis binds each response slot to exactly one visible preselected sentence and its article',()=>{
 const sources=['W1','W2'].map((id,n)=>({id,kind:'public-research-record',coverage:'webpage-excerpt',url:'https://example.org/'+id,
  title:'Study',text:'Study\nEligibility was recorded. '+(n?'Activity increased in the control group.':'Mobility was measured at discharge.')}));
 const shown=sources.map(s=>({id:s.id,choices:[api.paperSentences(s)[1]]}));
 const flat={W1:'出院时测量活动能力。',W2:'对照组活动量增加。',limits:'测量指标不同。',gap:'出院后能否维持？',proposal:'比较两组出院后的活动水平。'};
 const convert=(answer,s=shown)=>JSON.parse(api.expandPaperSynthesis(JSON.stringify(answer),sources,s)).claims;
 const c=convert(flat,[shown[1],shown[0]]);
 assert.deepEqual(c.slice(0,2).map(x=>x.quotes[0].text),['Mobility was measured at discharge.','Activity increased in the control group.']);
 assert(c.slice(2).every(x=>x.quotes.length===2&&x.sourceIds.join(',')==='W1,W2'));
 for(const wrong of [{...flat,W1:undefined},{...flat,W3:'额外来源'},{...flat,W2:''},{...flat,limits:{}},{...flat,key:'W1.S1'},{...flat,W2:'[1] 交叉引用'}])assert.throws(()=>convert(wrong),/SMART_OUTPUT_INVALID/);
 for(const bad of [[],[shown[0],shown[0]],[shown[0],{id:'W2',choices:shown[0].choices}],
  [shown[1],{id:'W1',choices:api.paperSentences(sources[0])}],[shown[0],{id:'W2',choices:[{...shown[1].choices[0],text:'Altered.'}]}]])assert.throws(()=>convert(flat,bad));
 const {W2,...one}=flat;
 assert.equal(JSON.parse(api.expandPaperSynthesis(JSON.stringify(one),sources.slice(0,1),shown.slice(0,1))).claims.length,4);
});

test('qualitative synthesis rejects invented written durations, frequencies and amounts without swallowing relative time',()=>{
 for(const fragment of ['随访一年','随访半个月','持续三至六周','每周两次','每两周评估','为期十二个月','分配一百名受试者','改善三成','下降百分之五','每组二十例','随访两 年','半小时','共两百人','一年半后复测']){
  const claim='候选方向（待查新）　'+fragment+'，记录结局。';
  assert.match(api.paperNarrative(claim,claim),/^候选方向（待查新）　.*已省略/);
 }
 for(const t of ['保持同一人前后配对','干预结束和随访时比较两组','统一时间窗口，分组比较','同一天内采用一致标准','进一步核实症状','比较上一次和下一次随访']) {
  assert.equal(api.paperNarrative(t,t),t);
 }
});

test('hidden statistics remain present evidence, without exposing their values to the writer',()=>{
 const a='Symptoms improved in the ABC group (P < .05).';
 const b='XYZ ranked first (SMD = 1.11, 95% CI: 0.66-1.57).';
 assert.deepEqual(api.paperStatisticMarkers(a),['检验值']);
 assert.deepEqual(api.paperStatisticMarkers(b),['区间','效应估计']);
 assert.deepEqual(api.paperStatisticMarkers('No effect estimate was found in the follow-up visit.'),[]);
 for(const bad of ['原句未报告效应量或统计显著性。','缺少置信区间。','统计显著性未提供。']){
  const t='证据不足　'+bad;
  const out=api.paperNarrative(t,t,[{text:a},{text:b}]);
  assert.match(out,/原句含有统计信息/);
  assert(!out.includes(bad));
 }
 const supported='证据不足　未说明随访情况。';
 assert.equal(api.paperNarrative(supported,supported,[{text:a}]),supported);
 const missing='证据不足　未报告效应量。';
 assert.equal(api.paperNarrative(missing,missing,[{text:'A qualitative study.'}]),missing);
 assert.equal(api.paperNarrative(missing,missing,[{text:a}]),missing);
});

test('preserve complete observed sentences when index headings run together',()=>{
 const results='Participants reduced sitting during work hours compared with controls.';
 const conclusion='Benefit was observed through follow-up.';
 const application='Additional benefits remain uncertain.';
 const paper=text=>({kind:'public-research-record',coverage:'webpage-excerpt',id:'W1',text:'Sample\n'+text});
 for(const gap of ['',' ']){
  const raw='ObjectiveTo compare interventions.MethodsWe observed two groups.Results'+gap+results+gap+'Conclusions'+gap+conclusion+gap+'Application'+gap+application;
  const lines=api.paperSentences(paper(raw)).map(x=>x.text);
  assert(lines.some(x=>x.endsWith(results)));
  assert(lines.some(x=>x.endsWith(conclusion)));
  assert(lines.every(x=>raw.includes(x)&&!x.includes(application)));
 }
 const ordinary='The application improved adherence. Further research is warranted.';
 assert.equal(api.paperSentences(paper(ordinary)).length,2);
});

test('writer cannot guess abbreviations or transplant a treatment code from another paper',()=>{
 const input=['ABC was compared to XYZ and ABC improved.','ABC performed better than QRS.'].map((text,i)=>({id:'W'+(i+1),choices:[{text,key:'W'+(i+1)+'.S1'}]}));
 const bound=api.preparePaperWriter(input);
 const visible=bound.sources;
 assert(!/ABC|XYZ|QRS/.test(JSON.stringify(visible)));
 assert.equal(visible[0].choices[0].text,'代号甲 was compared to 代号乙 and 代号甲 improved.');
 assert.equal(visible[1].choices[0].text,'代号丙 performed better than 代号丁.');
 const draft={W1:'代号甲优于代号乙。',W2:'代号丙优于代号丁。',limits:'不能直接合并。',gap:'代号乙如何？',proposal:'比较代号甲和代号乙。'};
 const restore=v=>JSON.parse(bound.restore(JSON.stringify({...draft,...v})));
 assert.equal(restore({}).W1,'ABC优于XYZ。');
 assert.equal(restore({}).W2,'ABC优于QRS。');
 assert.equal(restore({}).proposal,'比较ABC和XYZ。');
 for(const patch of [{W1:'代号丙优于代号乙。'},{W1:'自行扩写两种疗法。'},{gap:'代号庚呢？'},{W2:'代号丙优于代号甲。'}])
  assert.throws(()=>restore(patch),/SMART_OUTPUT_INVALID/);
 assert.match(input[0].choices[0].text,/ABC/);
 const safe=api.preparePaperWriter([{id:'W1',choices:[{text:'A qualitative effect.'}]}]);
 assert.equal(safe.restore('{"plain":"text"}'),'{"plain":"text"}');
});
