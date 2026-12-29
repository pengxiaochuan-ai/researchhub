import {analysisOptions,displayField} from '../src/analysis-form-options.js';
import {studyDataHref} from '../src/study-data-navigation.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformWithEsbuild} from 'vite';
import React from 'react';
import {analysisUrl} from '../src/formal-analysis-session.js';
import {methodsUrl} from '../src/formal-methods-session.js';
import * as analysis from '../src/formal-analysis-session.js';
import {captureUrl} from '../src/formal-capture-session.js';

// Execute the actual control and its handlers with deterministic hooks, no browser or server.
const source=readFileSync(new URL('../pages/shared/AnalysisStartControl.jsx',import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
const {code}=await transformWithEsbuild(source,'AnalysisStartControl.jsx',{loader:'jsx',jsx:'transform'});
function mount(){let cursor=0;const slots=[],effects=[],calls=[],Button=()=>{},ConfirmDialog=()=>{},useState=v=>{const i=cursor++;if(!(i in slots))slots[i]=v;return[slots[i],v=>slots[i]=v];},useRef=v=>{const i=cursor++;return slots[i]??(slots[i]={current:v});};
 const Control=new Function('React','useState','useRef','useEffect','Button','ConfirmDialog','methodsUrl','analysisUrl','document',code.replace('export default function','return function'))(React,useState,useRef,fn=>effects.push(fn),Button,ConfirmDialog,methodsUrl,analysisUrl,{activeElement:{id:'original-trigger'}});
 const start={ready:true,busy:false,confirming:false,checkpoint:null,phase:'确认当前来源',core:{prepare:async()=>{start.confirming=true;calls.push('prepare');},confirm:async()=>calls.push('confirm'),cancel:()=>calls.push('cancel'),recover:async()=>calls.push('GET'),continue:async()=>calls.push('continue')}};
 const props={start,branch:'ordinary',studyId:'study',reason:'合成放行理由',session:{blocked:false,view:{plan:{review:{decision:'approved'},definition:{variables:[{valueType:'number'}]},capabilities:{canReleaseSnapshot:true}},preview:{evaluation:{status:'review_required',blockingCount:0}}}}};
 const render=()=>{cursor=0;effects.length=0;const result=Control(props);return result;};
 const all=(tree,predicate)=>{if(!tree||typeof tree!=='object')return[];return[...(predicate(tree)?[tree]:[]),...React.Children.toArray(tree.props?.children).flatMap(child=>all(child,predicate))];};
 return{start,props,calls,render,flushEffects:()=>effects.splice(0).forEach(fn=>fn()),buttons:tree=>all(tree,x=>x.type===Button),dialog:tree=>all(tree,x=>x.type===ConfirmDialog)[0],links:tree=>all(tree,x=>x.type==='a')};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('one confirm remains mounted and busy through native release/create; duplicate callback cannot send',async()=>{const h=mount();h.buttons(h.render())[0].props.onClick();await tick();let modal=h.dialog(h.render());assert(modal);modal.props.onConfirm();assert.deepEqual(h.calls,['prepare','confirm']);h.start.busy=true;h.start.confirming=false;h.start.checkpoint={stage:'prepared',pending:'release'};h.start.phase='正在放行数据';modal=h.dialog(h.render());assert.equal(modal.props.busy,true);assert.equal(modal.props.confirmLabel,'正在放行数据');modal.props.onConfirm();modal.props.onCancel();assert.deepEqual(h.calls,['prepare','confirm']);assert(h.dialog(h.render()));});
test('unknown modal only checks GET; successful checkpoint offers explicit continue, never a second release',async()=>{const h=mount();h.buttons(h.render())[0].props.onClick();await tick();h.start.confirming=false;h.start.checkpoint={stage:'released',pending:'create',snapshotId:'snap'};let modal=h.dialog(h.render());assert.equal(modal.props.confirmLabel,'核对原结果');modal.props.onConfirm();assert.equal(h.calls.at(-1),'GET');h.start.checkpoint.pending=null;modal=h.dialog(h.render());assert.equal(modal.props.confirmLabel,'继续分析');modal.props.onConfirm();assert.equal(h.calls.at(-1),'continue');});
test('cancel before send leaves no POST; completed result is the exact native run and cannot confirm again',async()=>{const h=mount();h.buttons(h.render())[0].props.onClick();await tick();h.dialog(h.render()).props.onCancel();assert.equal(h.calls.at(-1),'cancel');assert(!h.dialog(h.render()));h.start.confirming=false;h.start.checkpoint={stage:'completed',pending:null,runId:'original-run',snapshotId:'snap'};const links=h.links(h.render());assert.equal(links[0].props.href,methodsUrl('study',{runId:'original-run'}));assert(!h.buttons(h.render()).some(b=>b.props.children==='继续分析'));});
test('blocked data, unsupported fields, missing rights and restore storage failure keep primary disabled',()=>{for(const change of [h=>h.props.session.view.preview.evaluation.blockingCount=1,h=>h.props.session.view.plan.definition.variables[0].valueType='text',h=>h.props.session.view.plan.capabilities.canReleaseSnapshot=false,h=>h.start.ready=false]){const h=mount();change(h);assert.equal(h.buttons(h.render())[0].props.disabled,true);}});
test('unproven restored stage cannot show a result or continue before native receipt proof',async()=>{const h=mount();h.start.checkpoint={stage:'completed',pending:null,runId:'unproved',snapshotId:'unproved'};h.start.requiresProof=true;const tree=h.render();assert.equal(h.links(tree).length,0);assert(h.buttons(tree).some(b=>b.props.children==='核对上次分析结果'));assert(!h.buttons(tree).some(b=>b.props.children==='继续分析'));h.buttons(tree)[0].props.onClick();await tick();assert.equal(h.calls.at(-1),'GET');});

function mountAdapter(branch='full',routeContext={studyId:'study',planId:'plan'}){
 const slots=[],queued=[],calls=[],owners=[],listeners=new Map(),lock={current:true};let cursor=0,user={id:'actor',authenticated:true,authVersion:0};
 const useRef=v=>{const i=cursor++;return slots[i]??(slots[i]={current:v});},useState=v=>{const i=cursor++;if(!(i in slots))slots[i]=v;return[slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},useEffect=(fn,deps)=>{const i=cursor++,old=slots[i];if(!old||deps.some((v,n)=>v!==old.deps[n]))queued.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()};});};
 const session={verified:true,busy:false,blocked:false,pending:null,view:{plan:{planId:'plan',contentHash:'hash',review:{reviewId:'review',decision:'approved'}},preview:null},preview:()=>calls.push('preview GET'),acceptStarted:()=>calls.push('adopt')};
 const text=readFileSync(new URL('../pages/shared/useAnalysisStart.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export default function','return function');
 const factory=o=>{let last;const identity={...user};const emit=v=>{v={...v,checkpoint:v.checkpoint?{actor:identity.id,authVersion:identity.authVersion,studyId:'study',...v.checkpoint}:null};last=v;o.onChange(v);},engine={state:()=>last,restore:async()=>{emit({restored:true,busy:false,checkpoint:null,result:null,confirming:false,error:'',phase:''});},followResult:()=>calls.push('save own URL'),expireReason:()=>{},clearReason:()=>{},dispose:()=>calls.push('dispose')};owners.push({engine,options:o,emit});return engine;};
 const window={addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:k=>listeners.delete(k)};
 const hook=new Function('useRef','useState','useEffect','createAnalysisStart','createCaptureClient','getPlatformUser','sessionStorage','location','setInterval','clearInterval','window',text)(useRef,useState,useEffect,factory,()=>({invalidate:()=>calls.push('invalidate'),request:()=>{throw Error('no network in adapter test');}}),()=>user,{}, {href:'https://qa.invalid/pages/s05/?formalAnalysis=1&studyId=study&planId=plan'},()=>1,()=>{},window);
 const render=()=>{cursor=0;const result=hook({branch,route:routeContext,session,lock});while(queued.length)queued.shift()();return result;};
 return{render,session,lock,calls,owners,emit:value=>owners.at(-1).emit(value),scope:()=>owners.at(-1).options.current(),setUser:v=>user=v,identity:v=>{user=v;listeners.get('qiyan:user-change')?.({detail:v});}};
}
test('actual adapter performs one read-only automatic preview and locks legacy writes for restored unknown',()=>{const h=mountAdapter();h.render();h.render();h.render();assert.deepEqual(h.calls,['preview GET']);assert.equal(h.scope().authVersion,0);h.emit({restored:true,requiresProof:true,busy:false,checkpoint:{stage:'completed',planId:'plan',pending:null},result:{id:'group'}});h.render();assert.equal(h.lock.current,true);assert(!h.calls.includes('adopt'));h.emit({restored:true,requiresProof:false,busy:false,checkpoint:{stage:'completed',planId:'plan',pending:null},result:{id:'group'}});h.render();assert.deepEqual(h.calls.slice(-2),['save own URL','adopt']);assert.equal(h.lock.current,false);});
test('actual adapter re-reads current identity and URL for delayed confirmation rather than closing over the old actor',()=>{const h=mountAdapter('ordinary');h.render();h.render();assert.equal(h.scope().actor,'actor');h.setUser({id:'next',authenticated:true,authVersion:1});assert.equal(h.scope().actor,'next');assert.equal(h.scope().authVersion,1);h.emit({restored:true,busy:true,confirming:true,checkpoint:null});const next=h.render();assert.equal(next.busy,false);assert.equal(h.lock.current,false);});
test('V2 actual adapter hides the old exposed checkpoint/result on actor change and rejects late old emits',()=>{const h=mountAdapter('ordinary');h.render();h.render();h.emit({restored:true,requiresProof:false,busy:false,checkpoint:{actor:'actor',authVersion:0,stage:'created',runId:'old-run',planId:'plan'},result:{id:'old-run'}});assert.equal(h.render().result.id,'old-run');const old=h.owners[0];h.identity({id:'next',authenticated:true,authVersion:1});let next=h.render();assert.equal(next.checkpoint,null);assert.equal(next.result,null);h.render();old.emit({restored:true,busy:false,checkpoint:{actor:'actor',authVersion:0,stage:'completed',runId:'old-run'},result:{id:'old-run'}});next=h.render();assert.equal(next.checkpoint,null);assert.equal(next.result,null);assert.equal(h.owners.length,2);assert(h.calls.includes('dispose'));const ui=mount();ui.props.start=next;assert.equal(ui.links(ui.render()).length,0);});
test('V2 same actor new authVersion uses an isolated owner and never republishes previous-version data',()=>{const h=mountAdapter();h.render();h.render();const old=h.owners[0];h.emit({restored:true,busy:false,checkpoint:{actor:'actor',authVersion:0,stage:'prepared',pending:'create'},result:null});h.identity({id:'actor',authenticated:true,authVersion:1});assert.equal(h.render().checkpoint,null);h.render();old.emit({restored:true,busy:false,checkpoint:{actor:'actor',authVersion:0,stage:'created'},result:{id:'old-version-run'}});assert.equal(h.render().result,null);assert.equal(h.owners.length,2);});
test('V2 full read-only recovery from another plan does not adopt a group into that unrelated plan',()=>{const h=mountAdapter();h.render();h.render();h.session.view.plan={...h.session.view.plan,planId:'other-plan'};h.emit({restored:true,busy:false,requiresProof:false,checkpoint:{actor:'actor',authVersion:0,planId:'plan',stage:'completed',runId:'group',pending:null},result:{id:'group'}});assert.equal(h.render().result.id,'group');assert(!h.calls.includes('adopt'));assert(!h.calls.includes('save own URL'));});
test('V2 known successful modal closes automatically and its removed trigger has a stable host focus fallback',async()=>{const h=mount(),host={isConnected:true,focus(){}};let tree=h.render();assert(tree.ref);tree.ref.current=host;h.buttons(tree)[0].props.onClick();await tick();tree=h.render();assert.equal(h.dialog(tree).props.fallbackFocus,host);h.start.confirming=false;h.start.busy=false;h.start.requiresProof=false;h.start.checkpoint={stage:'completed',pending:null,runId:'run',createKey:'key'};h.start.result={id:'run',status:'needs_review'};let completed=0;h.props.onComplete=()=>completed++;h.render();h.flushEffects();tree=h.render();assert.equal(h.dialog(tree),undefined);assert.equal(h.links(tree).length,1);assert.equal(completed,1);});
test('V2 unknown or merely stored completed modal stays open and cannot clear the current reason',async()=>{const h=mount();h.buttons(h.render())[0].props.onClick();await tick();h.start.confirming=false;h.start.checkpoint={stage:'completed',pending:null,runId:'unproved',createKey:'key'};h.start.requiresProof=true;h.start.result={id:'unproved',status:'needs_review'};let completed=0;h.props.onComplete=()=>completed++;h.render();h.flushEffects();assert(h.dialog(h.render()));assert.equal(completed,0);});
test('V2 actual ordinary plan keeps its recovery Control without preview and its completed adapter opens the plan directory in place',async()=>{
 const h=mountAdapter('ordinary');h.render();h.render();h.emit({restored:true,busy:false,requiresProof:false,checkpoint:{actor:'actor',authVersion:0,studyId:'study',planId:'plan',stage:'completed',pending:null,runId:'run'},result:{id:'run',status:'needs_review'}});const start=h.render();assert.equal(start.result.id,'run');assert.equal(h.lock.current,false);assert(!h.calls.includes('save own URL'));
 const text=readFileSync(new URL('../pages/shared/FormalAnalysisWorkspace.jsx',import.meta.url),'utf8').replace(/^import .*;\n/gm,''),{code}=await transformWithEsbuild(text,'FormalAnalysisWorkspace.jsx',{loader:'jsx',jsx:'transform'});
 const Control=()=>{},plan={studyId:'study',planId:'plan',definition:{protocolVersionId:'protocol',subjectIds:[],variables:[],reason:'synthetic'},contentHash:'a'.repeat(64),review:{decision:'approved',sequence:1},capabilities:{canReviewPlan:false,canReleaseSnapshot:true},snapshots:[]},session={actor:'actor',revision:0,view:{plan,configuration:{forms:[],protocols:[]}},busy:false,blocked:false,verified:true,pending:null};
 const deps={SubjectNavigation:()=>null,FeaturePairs:()=>null,studyDataHref,React,useEffect:()=>{},useState:v=>[v,()=>{}],useRef:v=>({current:v}),useCallback:fn=>fn,Button:()=>{},Card:()=>{},ConfirmDialog:()=>{},FullStudyModeGate:()=>{},FullStudyAnalysisWorkspace:()=>{},AnalysisStartControl:Control,useFormalAnalysis:()=>session,useAnalysisStart:()=>start,...analysis,methodsUrl,captureUrl,analysisOptions,displayField,visitStatus:{},location:{search:'?formalAnalysis=1&studyId=study&planId=plan'},document:{},window:{}};
 const {LegacyFormalAnalysisWorkspace,PlanDetail}=new Function(...Object.keys(deps),code.replace('export default function','function')+'\nreturn {LegacyFormalAnalysisWorkspace,PlanDetail};')(...Object.values(deps)),all=(tree,predicate)=>!tree||typeof tree!=='object'?[]:[...(predicate(tree)?[tree]:[]),...React.Children.toArray(tree.props?.children).flatMap(c=>all(c,predicate))];
 const detail=PlanDetail({route:{studyId:'study'},session,onDirty:()=>{},start});assert.equal(all(detail,n=>n.type===Control).length,1);assert.equal(all(detail,n=>n.type===Control)[0].props.start.result.id,'run');
 const receipt={...start,releaseConfirmed:true,requiresProof:false,checkpoint:{...start.checkpoint,snapshotId:'fixed',contentHash:plan.contentHash,reviewSequence:1,reviewId:'review'}};
 plan.review.reviewId='review';
 const links=start=>all(PlanDetail({route:{studyId:'study'},session,onDirty:()=>{},start}),n=>n.type==='a'&&n.props.children==='查看本次放行的固定快照');
 assert.match(links(receipt)[0].props.href,/snapshotId=fixed/);
 assert.equal(links({...receipt,requiresProof:true}).length,0);
 assert.equal(links({...receipt,checkpoint:{...receipt.checkpoint,reviewSequence:2}}).length,0);
 let opened=0;
 session.openDirectory=()=>{opened++};
 const workspace=LegacyFormalAnalysisWorkspace(),switcher=all(workspace,n=>n.props.className==='fa-switch')[0];
 assert.equal(switcher.type,'details');
 switcher.props.onToggle({currentTarget:{open:true}});
 assert.equal(opened,1);
 assert.equal(all(workspace,n=>n.type==='a'&&n.props.children==='研究概览')[0].props.href,'/pages/s01/?researchStudy=1&studyId=study');
 const next=mountAdapter('ordinary');next.render();assert.equal(next.render().checkpoint,null);
});

test('existing Methods run does not request a new analysis preview',()=>{const h=mountAdapter('ordinary',{studyId:'study',runId:'run'});delete h.session.preview;assert.doesNotThrow(()=>{h.render();h.render();h.render();});assert(!h.calls.includes('preview GET'));});
test('a read adapter without preview capability never invents an automatic preview',()=>{const h=mountAdapter('ordinary');delete h.session.preview;assert.doesNotThrow(()=>{h.render();h.render();h.render();});assert(!h.calls.includes('preview GET'));});

test('a fixed Table 5 with no numeric answer offers a paired score, marks the matching visit and sends no answers',async()=>{
 const text=readFileSync(new URL('../pages/shared/FormalAnalysisWorkspace.jsx',import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
 const {code}=await transformWithEsbuild(text,'FormalAnalysisWorkspace.jsx',{loader:'jsx',jsx:'transform'});
 const slots=[],effects=[],calls=[];
 let at=0;
 const useState=value=>{
  const i=at++;if(!(i in slots))slots[i]=value;
  return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];
 };
 const useRef=value=>slots[at++]??={current:value};
 const useEffect=(fn,deps)=>{
  const i=at++;if(!slots[i]||deps.some((x,n)=>slots[i][n]!==x))effects.push(fn);
  slots[i]=deps;
 };
 const Button=()=>{},ConfirmDialog=()=>{};
 const deps={React,useState,useRef,useEffect,Button,ConfirmDialog,analysisOptions,displayField,...analysis,rawMetrics:[],document:{activeElement:{}}};
 const NewPlan=new Function(...Object.keys(deps),code.replace('export default function','function')+'\nreturn NewPlan;')(...Object.values(deps));
 const form={id:'form',name:'表5',versionNumber:1,schema:{fields:[{key:'item',label:'症状',type:'select',options:['有','无']}]},
  scoreField:{key:'fang_total',label:'表5 肝郁气滞证总分',type:'number',unit:'分'}};
 const requirements=[{kind:'form_response',config:{formVersionId:'form'}}];
 const visitPlans=[{id:'v1',name:'入组',code:'BASELINE',sequence:1,requirements},{id:'v4',name:'复查',code:'V4',sequence:4,requirements}];
 const outcome={id:'outcome',versionNumber:1,role:'primary',sourceType:'form_score',scoreFormId:'form',scoreKey:'fang_total',timepointCode:'V4'};
 const protocol={id:'protocol',status:'executing',versionNumber:1,visitPlans,primaryOutcomes:[{outcomeDefinitionId:'outcome',versionNumber:1}]};
 const items=['s1','s2','s3'].map(id=>({id,subjectId:id}));
 const session={view:{configuration:{forms:[form],outcomes:[outcome],protocols:[protocol]}},
  request:async path=>path.includes('?')?{items}:{subject:items.find(s=>path.endsWith('/'+s.id)),enrollment:{protocolVersionId:'protocol'},
   visits:visitPlans.map(p=>({visitPlanId:p.id,protocolVersionId:'protocol',status:'completed',scheduleState:'scheduled'}))},
  send:(...args)=>calls.push(args)};
 const props={session,route:{studyId:'study'},onDirty:()=>{}};
 const flatten=x=>!x||typeof x!=='object'?[]:[x,...React.Children.toArray(x.props?.children).flatMap(flatten)];
 const render=()=>{at=0;const tree=NewPlan(props);if(effects.length){effects.splice(0).forEach(fn=>fn());return render();}return flatten(tree);};
 const input=name=>render().find(x=>x.props['aria-label']===name).props;
 const button=name=>render().find(x=>x.type===Button&&x.props.children===name).props;
 const score=()=>render().find(x=>x.type==='input'&&x.props.type==='checkbox'&&!x.props['aria-label']).props;
 assert.equal(score().checked,false);
 input('分析时点').onChange({target:{value:'v4'}});
 assert.equal(score().checked,true);
 assert(render().some(x=>x.type==='strong'&&x.props.children?.includes('复查 · 主要结局')));
 button('搜索受试者').onClick();await tick();
 for(const _ of items){button('选择受试者').onClick();await tick();}
 input('分析计划理由').onChange({target:{value:'合成数据核对'}});
 input('确认合成分析范围').onChange({target:{checked:true}});
 assert.equal(button('提交分析计划').disabled,false);
 button('提交分析计划').onClick();
 assert.equal(calls.length,0);
 render().find(x=>x.type===ConfirmDialog).props.onConfirm();
 assert.equal(calls.length,1);
 const [action,{definition}]=calls[0];
 assert.equal(action,'submit');assert.equal(definition.pairedVisitCode,'V4');
 assert.deepEqual(definition.subjectIds,['s1','s2','s3']);
 assert.deepEqual(definition.variables,[{key:'v1',source:'score_total',formVersionId:'form',fieldKey:'fang_total',valueType:'number',unit:'分'}]);
});
