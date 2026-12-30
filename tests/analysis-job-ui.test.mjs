import {displayField} from '../src/analysis-form-options.js';
import {studyDataHref} from '../src/study-data-navigation.js';
import * as jobSession from '../src/analysis-job-session.js';
import * as methods from '../src/formal-methods-session.js';
import * as full from '../src/full-study-ui-session.js';
import {actualJobPath,actualJobRoutes} from './analysis-job-controller-contract.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {transformWithEsbuild} from 'vite';
import {analysisUrl} from '../src/formal-analysis-session.js';
import {analysisJobResultURL,analysisSnapshotKind} from '../src/analysis-job-session.js';
const all=(tree,p)=>!tree||typeof tree!=='object'?[]:[...(p(tree)?[tree]:[]),...React.Children.toArray(tree.props?.children).flatMap(c=>all(c,p))];
const text=tree=>tree==null?'':typeof tree!=='object'?String(tree):React.Children.toArray(tree.props?.children).map(text).join('');
const job=()=>({id:'job',studyId:'study',branch:'ordinary',status:'running',progress:{total:3,published:1,unfinished:2,failed:0,cancelled:0,needsInput:0},result:{runId:'native',runGroupId:null},capabilities:{canRequestCancellation:true},serviceAvailable:true,issue:null});
const source=readFileSync(new URL('../pages/shared/AnalysisJobControl.jsx',import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
const {code}=await transformWithEsbuild(source,'AnalysisJobControl.jsx',{loader:'jsx',jsx:'transform'});
function mount(){const slots=[],effects=[],calls=[];let cursor=0;const Button=()=>{},ConfirmDialog=()=>{},useState=v=>{const i=cursor++;if(!(i in slots))slots[i]=v;return[slots[i],v=>slots[i]=typeof v==='function'?v(slots[i]):v];},useRef=v=>{const i=cursor++;return slots[i]??(slots[i]={current:v});};
 const Control=new Function('React','useState','useRef','useEffect','Button','ConfirmDialog','analysisUrl','analysisJobResultURL','analysisSnapshotKind','canRequestJobCancellation','document',code.replace('export default function','return function'))(React,useState,useRef,fn=>effects.push(fn),Button,ConfirmDialog,analysisUrl,analysisJobResultURL,analysisSnapshotKind,jobSession.canRequestJobCancellation,{activeElement:{id:'trigger'}});
 const start={transport:'jobs',ready:true,dirty:false,busy:false,reading:false,confirming:false,checkpoint:null,job:null,phase:'',snapshotId:'snap',core:{prepareReleased:async id=>{calls.push(['fixed',id]);start.confirming=true;},confirm:async()=>{calls.push(['confirm']);start.confirming=false;start.busy=true;},cancel:()=>{calls.push(['cancel']);start.confirming=false;},recover:async()=>calls.push(['GET']),continue:async()=>calls.push(['continue']),poll:async()=>calls.push(['poll GET']),requestCancellation:async()=>calls.push(['cancel POST']),recoverCancellation:async()=>calls.push(['cancel GET']),continueCancellation:async()=>calls.push(['explicit cancel'])}};
 const props={start,session:{blocked:false,view:{}},branch:'ordinary',studyId:'study',onComplete:()=>calls.push(['clear submitted reason']),onDirty:v=>calls.push(['dirty',v])};
 const render=()=>{cursor=0;effects.length=0;return Control(props);};return{start,props,calls,render,flush:()=>effects.splice(0).forEach(fn=>fn()),buttons:t=>all(t,n=>n.type===Button),dialog:t=>all(t,n=>n.type===ConfirmDialog)[0]};}
const tick=()=>new Promise(r=>setImmediate(r));
test('actual Job control keeps one busy confirmation, closes after exact acceptance and restores stable focus',async()=>{const h=mount(),host={isConnected:true,focus(){}};let tree=h.render();tree.ref.current=host;h.buttons(tree)[0].props.onClick();await tick();let dialog=h.dialog(h.render());assert.equal(dialog.props.fallbackFocus,host);dialog.props.onConfirm();dialog=h.dialog(h.render());assert.equal(dialog.props.busy,true);dialog.props.onConfirm();assert.equal(h.calls.filter(c=>c[0]==='confirm').length,1);h.start.busy=false;h.start.accepted=true;h.start.job=job();h.start.checkpoint={createKey:'original'};h.render();h.flush();tree=h.render();assert.equal(h.dialog(tree),undefined);assert.equal(h.calls.filter(c=>c[0]==='clear submitted reason').length,1);assert.match(text(tree),/已生成 1 项/);assert(all(tree,n=>n.type==='a'&&n.props.href===analysisUrl('study',{jobId:'job'})).length);assert(all(tree,n=>n.type==='a'&&n.props.href.includes('runId=native')).length);});
test('unknown stays open, only GET recovery until explicit continuation, and cannot clear input',async()=>{const h=mount();h.buttons(h.render())[0].props.onClick();await tick();h.start.confirming=false;h.start.dirty=true;h.start.requiresProof=true;h.start.checkpoint={pending:'create'};let d=h.dialog(h.render());d.props.onConfirm();assert.equal(h.calls.at(-1)[0],'GET');h.start.retryable=true;d=h.dialog(h.render());d.props.onConfirm();assert.equal(h.calls.at(-1)[0],'continue');h.render();h.flush();assert(h.dialog(h.render()));assert(!h.calls.some(c=>c[0]==='clear submitted reason'));});
test('progress is read-only, stopping has its own explicit dialog, and blocked unfinished is not labelled computing',async()=>{const h=mount();h.start.job={...job(),status:'blocked',serviceAvailable:false,issue:{code:'ANALYSIS_BLOCKED',message:'当前来源需重新核对。'}};let tree=h.render();h.flush();assert(h.calls.some(c=>c[0]==='dirty'&&c[1]===false));assert.match(text(tree),/未生成 2 项/);assert(!text(tree).includes('正在分析'));assert(!text(tree).includes('停止尚未完成的分析'));h.start.job=job();tree=h.render();h.buttons(tree).find(n=>n.props.children==='停止尚未完成的分析').props.onClick();h.dialog(h.render()).props.onCancel();assert(!h.calls.some(c=>c[0]==='cancel POST'));tree=h.render();h.buttons(tree).find(n=>n.props.children==='停止尚未完成的分析').props.onClick();h.dialog(h.render()).props.onConfirm();assert(h.calls.some(c=>c[0]==='cancel POST'));});
test('full child renders no standalone confirmation and links to original full Study analysis',()=>{const h=mount();h.props.session.view.source={basis:{rootSnapshotId:'root'},manifest:{schemaVersion:'full-study-simulation-slice-v2'}};const tree=h.render();assert.equal(h.buttons(tree).length,0);assert(all(tree,n=>n.type==='a'&&n.props.href===analysisUrl('study')).length);});

function adapter(options={}){const slots=[],queued=[],owners=[],captures=[],timers=[],listeners=new Map(),lock={current:true};let cursor=0,user={id:'actor',authenticated:true,authVersion:0},route=options.route??{studyId:'study',jobId:'job'},httpStatus=202;
 const location={href:'https://qa.invalid'+analysisUrl('study',Object.fromEntries(Object.entries(route).filter(([k])=>k!=='studyId')))},session={verified:true,capabilities:options.branch==='full'?{canCreateRun:true}:undefined,busy:false,pending:null,view:options.view??{},preview:options.preview??(()=>{throw Error('Job deep link must not preview');})};
 const useRef=v=>{const i=cursor++;return slots[i]??(slots[i]={current:v});},useState=v=>{const i=cursor++;if(!(i in slots))slots[i]=v;return[slots[i],v=>slots[i]=typeof v==='function'?v(slots[i]):v];},useEffect=(fn,deps)=>{const i=cursor++,old=slots[i];if(!old||deps.some((v,n)=>v!==old.deps[n]))queued.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()};});};
 const factory=o=>{let last={};const owner={o,polls:0,actions:[],emit:v=>{last=v;o.onChange(v);}},engine={prepare:async value=>owner.actions.push({kind:'release',value}),prepareReleased:async snapshotId=>owner.actions.push({kind:'fixed',snapshotId}),state:()=>last,restore:async()=>owner.emit({transport:'jobs',restored:true,checkpoint:null,dirty:false}),dispose:()=>{},expireReason:()=>{},poll:async()=>{owner.polls++;}};owner.engine=engine;owners.push(owner);return engine;};
 const window={addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:k=>listeners.delete(k)},source=readFileSync(new URL('../pages/shared/useAnalysisStart.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export default function','return function');
 const hook=new Function('useState','useRef','useEffect','createAnalysisStart','createCaptureClient','getPlatformUser','location','window','sessionStorage','setInterval','clearInterval','fetch',source)(useState,useRef,useEffect,factory,o=>{captures.push(o);return{request:async()=>{},invalidate:()=>{}};},()=>user,location,window,{},(fn,ms)=>{timers.push({fn,ms});return timers.length;},()=>{},async()=>({ok:true,status:httpStatus}));
 const render=(effects=true)=>{cursor=0;const value=hook({branch:options.branch??'ordinary',route,session,lock});if(effects)while(queued.length)queued.shift()();return value;};return{render,session,lock,owners,captures,timers,location,setStatus:v=>httpStatus=v,identity:u=>{user=u;listeners.get('qiyan:user-change')?.();},select:id=>{route={studyId:'study',jobId:id};location.href='https://qa.invalid'+analysisUrl('study',{jobId:id});}};
}
test('actual hook accepts progress without write-lock/dirty and synchronously hides old Job on actor/version/URL changes',()=>{const h=adapter();h.render();h.render();const old=h.owners[0];old.o.onChange({transport:'jobs',restored:true,dirty:false,confirming:false,job:job(),checkpoint:null});assert.equal(h.render().job.id,'job');assert.equal(h.lock.current,false);h.identity({id:'reader',authenticated:true,authVersion:0});assert.equal(h.render(false).job,undefined);old.o.onChange({transport:'jobs',restored:true,dirty:false,confirming:false,job:job()});assert.equal(h.render().job,undefined);h.render();const reader=h.owners.at(-1);reader.o.onChange({transport:'jobs',restored:true,dirty:false,confirming:false,job:job()});h.select('other');assert.equal(h.render(false).job,undefined);reader.o.onChange({transport:'jobs',restored:true,dirty:false,confirming:false,job:job()});assert.equal(h.render().job,undefined);});
test('owned request adapter enforces actual Controller Job202 and cancellation200 without changing shared capture transport',async()=>{const h=adapter();h.render();const f=h.captures[0].fetchImpl;assert.equal(actualJobRoutes.create.status,202);assert.equal(actualJobRoutes.cancellation.status,200);h.setStatus(200);await assert.rejects(()=>f('/api/research-studies/study/analysis/jobs',{method:'POST'}));await f('/api'+actualJobPath('cancellation',{id:'study',jobId:'job'}),{method:'POST'});h.setStatus(202);await f('/api/research-studies/study/analysis/jobs',{method:'POST'});await assert.rejects(()=>f('/api'+actualJobPath('cancellation',{id:'study',jobId:'job'}),{method:'POST'}));await f('/api/research-studies/study/analysis/jobs/job',{method:'GET'});});

test('a Job deep link never offers a new start and original cancellation recovery remains reachable after403',()=>{const h=mount();h.start.selectedJobId='job';h.start.job=null;h.start.cancelCheckpoint={requestKey:'original',jobId:'job'};h.start.dirty=true;const t=h.render();assert(!h.buttons(t).some(b=>['开始分析','确认数据并开始分析'].includes(b.props.children)));assert(h.buttons(t).some(b=>b.props.children==='核对上次停止结果'));});

test('recovering renders its own truthful status and only the current cancellation capability',()=>{for(const allowed of [true,false]){const h=mount();h.start.job={...job(),status:'recovering',capabilities:{canRequestCancellation:allowed}};const t=h.render();assert.match(text(t),/正在恢复分析/);assert.equal(h.buttons(t).some(b=>b.props.children==='停止尚未完成的分析'),allowed);assert(!text(t).includes('等待计算'));}});
test('recovering keeps the actual adapter pure GET poll alive without dirty or legacy write lock',async()=>{const h=adapter();h.render();h.render();const owner=h.owners[0];owner.emit({transport:'jobs',restored:true,dirty:false,confirming:false,busy:false,reading:false,job:{...job(),status:'recovering'}});h.render();await h.timers.find(t=>t.ms===5000).fn();assert.equal(owner.polls,1);assert.equal(h.lock.current,false);assert.equal(h.render().dirty,false);});

async function originalWorkspace(kind,resource){const Button=()=>{},Card=()=>{},ConfirmDialog=()=>{},placeholder=()=>{},location={search:kind==='methods'?'?formalMethods=1&studyId=study&runId=native':'?formalAnalysis=1&studyId=study&runGroupId=group',href:'https://qa.invalid/pages/'+(kind==='methods'?'s06/':'s05/')+'?studyId=study'},session={actor:'actor',revision:0,verified:true,blocked:false,busy:false,pending:null,error:'',notice:'',recent:{status:'ready',items:[]},view:kind==='methods'?{run:resource,source:null,sourceCurrent:false,resultValid:false,capabilities:{capabilities:{canReview:false,canCancel:false}}}:{group:resource,runs:{items:[]},plans:{items:[]}},load:()=>{},request:async()=>{throw Error('link rendering must not request');}},start={scope:'actor:0:study',dirty:false,busy:false,checkpoint:null,job:null,confirming:false,core:{}};
 const source=readFileSync(new URL('../pages/shared/'+(kind==='methods'?'FormalMethodsWorkspace.jsx':'FullStudyAnalysisWorkspace.jsx'),import.meta.url),'utf8').replace(/^import .*;\n/gm,''),{code}=await transformWithEsbuild(source,'original-workspace.jsx',{loader:'jsx',jsx:'transform'});
 const deps={React,useState:v=>[typeof v==='function'?v():v,()=>{}],useRef:v=>({current:v}),useEffect:()=>{},Button,Card,ConfirmDialog,useFormalMethods:()=>session,useFullStudyAnalysis:()=>session,useAnalysisStart:()=>start,AnalysisStartControl:placeholder,FullStudySourceRecovery:placeholder,FullStudyReviewProgress:placeholder,FullStudySlices:placeholder,status:{needs_review:'待核对'},...methods,...full,studyDataHref,analysisUrl,displayField,reportsUrl:()=>'',nativeAnalysisJobURL:jobSession.nativeAnalysisJobURL,fullAnalysisJobURL:jobSession.fullAnalysisJobURL,location,document:{},window:{}};
 const Component=new Function(...Object.keys(deps),code.replace('export default function','return function'))(...Object.values(deps)),root=kind==='methods'?Component():Component({route:{studyId:'study',runGroupId:'group'},configuration:{capabilities:{}}});
 // An explicit run opens the ordinary child directly, without the archive selector.
 if(kind==='methods'){
  assert.equal(root.type.name,'OrdinaryMethods');
  return {tree:root.type(root.props),Button};
 }
 return {tree:root,Button};}
test('actual Methods page exposes only a validated original Job progress link, never stop authority from a marker',async()=>{const marker={version:1,jobId:'job',targetId:'ordinary',bindingHash:'a'.repeat(64)},run={id:'native',studyId:'study',status:'needs_review',reviewStatus:'pending_review',environment:{researchAnalysisJob:marker}};for(const [value,expected]of [[run,1],[{...run,studyId:'foreign'},0],[{...run,environment:{researchAnalysisJob:{...marker,version:2}}},0],[{...run,environment:{researchAnalysisJob:{...marker,jobId:'../bad'}}},0],[{...run,environment:{researchAnalysisJob:{...marker,bindingHash:'wrong'}}},0]]){const h=await originalWorkspace('methods',value),links=all(h.tree,n=>n.type==='a'&&n.props.children==='查看后台分析进度');assert.equal(links.length,expected);if(expected)assert.equal(links[0].props.href,analysisUrl('study',{jobId:'job'}));assert(!all(h.tree,n=>n.type===h.Button&&n.props.children==='停止尚未完成的分析').length);}});
test('actual Full page uses nullable current group.jobId for its original progress link',async()=>{const group={id:'group',runGroupId:'group',studyId:'study',jobId:'job',status:'needs_review',reviewStatus:'pending_review',remaining:0,slices:[],capabilities:{canReview:false,canCancel:false,canProcessRun:false}};for(const [value,expected]of [[group,1],[{...group,jobId:null},0],[{...group,jobId:'../bad'},0],[{...group,studyId:'foreign'},0]]){const h=await originalWorkspace('full',value),links=all(h.tree,n=>n.type==='a'&&n.props.children==='查看后台分析进度');assert.equal(links.length,expected);if(expected)assert.equal(links[0].props.href,analysisUrl('study',{jobId:'job'}));assert(!all(h.tree,n=>n.type===h.Button&&n.props.children==='停止尚未完成的分析').length);}});


test('actual full plan-only hook and Control merge-release despite preload and preview retaining an old snapshot',async()=>{const H='a'.repeat(64),plan={planId:'plan',contentHash:H,review:{reviewId:'review',decision:'approved'},capabilities:{canReleaseSnapshot:true}},old={basis:{snapshotId:'old-root'},manifest:{schemaVersion:'full-study-simulation-root-v2'}},view={plan,snapshot:old,snapshotId:'old-root'},preview={manifestHash:H,evaluation:{status:'review_required',blockingCount:0}};let previews=0;const h=adapter({branch:'full',route:{studyId:'study',planId:'plan'},view,preview:()=>{previews++;view.preview=preview;}});h.render();const start=h.render();assert.equal(previews,1);assert.equal(view.snapshot,old);assert.equal(h.render().snapshotId,null);assert.equal(h.owners[0].o.current().snapshotId,null);const ui=mount();ui.props.start=h.render();ui.props.session=h.session;ui.props.branch='full';ui.props.start.core.confirm=async()=>{};const t=ui.render(),button=ui.buttons(t).find(n=>n.props.children==='开始分析');assert(button);assert.equal(button.props.disabled,false);button.props.onClick();await tick();assert.equal(h.owners[0].actions.length,0);enterReason(ui);await ui.dialog(ui.render()).props.onConfirm();assert.equal(h.owners[0].actions[0].kind,'release');assert.equal(h.owners[0].actions[0].value.preview,preview);assert(!h.owners[0].actions.some(x=>x.kind==='fixed'));});
test('actual hook preserves explicit full snapshot/group compute-only, Job read-only and ordinary fixed source',async()=>{for(const testCase of [{branch:'full',route:{studyId:'study',planId:'plan',snapshotId:'selected-root'},view:{snapshotId:'preloaded-root'},expected:'selected-root'},{branch:'full',route:{studyId:'study',runGroupId:'group'},view:{snapshotId:'group-root'},expected:'group-root'},{branch:'full',route:{studyId:'study',jobId:'job'},view:{snapshotId:'preloaded-root'},expected:null},{branch:'ordinary',route:{studyId:'study',planId:'plan'},view:{source:{basis:{snapshotId:'ordinary-fixed'}}},expected:'ordinary-fixed'}]){const h=adapter(testCase);h.render();const start=h.render();assert.equal(start.snapshotId,testCase.expected);assert.equal(h.owners[0].o.current().snapshotId,testCase.expected);const ui=mount();ui.props.start=start;ui.props.session=h.session;ui.props.branch=testCase.branch;const t=ui.render(),button=ui.buttons(t).find(n=>n.props.children==='开始分析');if(testCase.route.jobId){assert.equal(button,undefined);continue;}assert(button);button.props.onClick();await tick();assert.deepEqual(h.owners[0].actions,[{kind:'fixed',snapshotId:testCase.expected}]);}});

test('stopping before dispatch shows an unstarted item, not a zero stopped count or queued status',()=>{
 const h=mount();h.start.job={...job(),status:'cancelled',progress:{total:1,published:0,unfinished:1,failed:0,cancelled:0,needsInput:0},capabilities:{canRequestCancellation:false}};
 const label=text(h.render());assert.match(label,/已停止/);assert.match(label,/未执行 1 项/);assert.doesNotMatch(label,/已停止 0 项|未生成 1 项|正在分析|停止尚未完成的分析/);
});
test('a stopped batch distinguishes retained results, failures, cancelled runs and items never started',()=>{
 const h=mount();h.start.job={...job(),branch:'full',status:'cancelled',progress:{total:6,published:2,unfinished:2,failed:1,cancelled:1,needsInput:1},capabilities:{canRequestCancellation:false}};
 const label=text(h.render());for(const value of ['已生成 2 项','未执行 2 项','失败 1 项','已停止 1 项','1 项需补充资料'])assert.ok(label.includes(value),value);
});
test('P12: completed results never offer to stop again, an unverified receipt still allows a read-only check',()=>{
 const h=mount();h.start.cancelCheckpoint={requestKey:'stale',jobId:'job'};h.start.cancelRetryable=true;h.start.job={...job(),status:'completed'};
 const tree=h.render();assert.doesNotMatch(text(tree),/继续本次停止请求|停止尚未完成的分析/);assert.match(text(tree),/核对上次停止结果/);
 h.start.job=job();assert.match(text(h.render()),/继续本次停止请求/);h.start.cancelRetryable=false;assert.doesNotMatch(text(h.render()),/继续本次停止请求/);
});

for(const branch of ['ordinary','full'])test(branch+' combined release uses standalone guard before starting any job',async()=>{
 const h=mount();
 h.props.branch=branch;
 if(branch==='full')h.props.session.capabilities={canCreateRun:true};
 h.start.snapshotId=null;h.start.core.prepare=async()=>{h.start.confirming=true;};
 h.props.session.view={plan:{definition:{variables:[{valueType:'number'}]},review:{decision:'approved'},capabilities:{canReleaseSnapshot:true}},preview:{evaluation:{status:'review_required',blockingCount:0}}};
 let guards=0;
 h.props.session.releaseSync={guard:async()=>{guards++;return false;}};
 h.buttons(h.render())[0].props.onClick();await tick();
 enterReason(h);await h.dialog(h.render()).props.onConfirm();await tick();
 assert.equal(guards,1);assert(!h.calls.some(c=>c[0]==='confirm'));
});

function enterReason(h,value='合成研究基线核对'){
 const fields=all(h.dialog(h.render()),n=>n.type==='textarea');
 assert.equal(fields.length,1);
 fields[0].props.onChange({target:{value}});
}
function atPreview(){
 const h=mount();h.start.snapshotId=null;
 h.props.session.view={
  plan:{planId:'p',definition:{variables:[{valueType:'number'}]},review:{decision:'approved'},capabilities:{canReleaseSnapshot:true}},
  preview:{manifestHash:'one',manifest:{subjectCount:3,rowCount:3},evaluation:{status:'review_required',blockingCount:0,warningCount:1}}
 };
 h.start.core.prepare=async x=>{h.calls.push(['prepare',x.reason]);h.start.confirming=true;};
 h.props.session.releaseSync={guard:fn=>fn()};
 return h;
}
test('one dialog binds a human release reason and prevents duplicate confirmation',async()=>{
 const h=atPreview();
 h.buttons(h.render())[0].props.onClick();await tick();
 assert.match(text(h.dialog(h.render())),/3 名受试者.*3 条观察.*1 项告警/);
 enterReason(h,'   ');assert(h.dialog(h.render()).props.confirmDisabled);
 await h.dialog(h.render()).props.onConfirm();assert.deepEqual(h.calls,[]);
 enterReason(h);h.dialog(h.render()).props.onCancel();assert.deepEqual(h.calls,[]);
 h.buttons(h.render())[0].props.onClick();await tick();
 assert(h.dialog(h.render()).props.confirmDisabled);
 enterReason(h,'  已核对本批来源  ');
 const dialog=h.dialog(h.render());
 await Promise.all([dialog.props.onConfirm(),dialog.props.onConfirm()]);
 assert.deepEqual(h.calls,[['prepare','已核对本批来源'],['confirm']]);
});
test('an existing matching release uses a single compute confirmation; no second release',async()=>{
 const h=atPreview();
 const match={snapshot:{basis:{snapshotId:'original'}}};
 h.props.session.releaseSync.existingSnapshot=async()=>match;
 const prepare=h.start.core.prepareReleased;
 h.start.core.prepareReleased=(id,checked)=>{assert.equal(checked,match);return prepare(id);};
 h.buttons(h.render())[0].props.onClick();await tick();
 const dialog=h.dialog(h.render());
 assert.equal(dialog.props.confirmLabel,'确认开始分析');
 assert.equal(all(dialog,n=>n.type==='textarea').length,0);
 await dialog.props.onConfirm();
 assert.deepEqual(h.calls,[['fixed','original'],['confirm']]);
});
test('never start on changed sources, unavailable raw labels, missing rights or unresolved quality',async()=>{
 const h=atPreview(),v=h.props.session.view;
 h.buttons(h.render())[0].props.onClick();await tick();enterReason(h);
 v.preview.manifestHash='changed';
 const d=h.dialog(h.render());assert(d.props.confirmDisabled);await d.props.onConfirm();assert.deepEqual(h.calls,[]);
 d.props.onCancel();
 for(const change of [x=>x.releaseBlocked=true,x=>x.session.view.plan.capabilities.canReleaseSnapshot=false,
  x=>x.session.view.preview.evaluation.blockingFingerprints=['issue'],x=>x.session.view.preview.evaluation.blockingCount=1,
  x=>x.session.view.plan.review.decision='revoked',x=>{x.branch='full';},x=>{x.branch='full';x.session.capabilities={canCreateRun:false};}]){
  const scoped=atPreview();change(scoped.props);assert.equal(scoped.buttons(scoped.render()).length,0);
 }
});
test('pending calculation shows the confirmed release and avoids a second launch',()=>{
 const h=mount();
 Object.assign(h.start,{dirty:true,requiresProof:true,retryable:true,checkpoint:{pending:'create',snapshotId:'snap'}});
 const t=h.render();
 assert.match(text(t),/数据已放行.*暂未查到计算任务/);
 assert(!h.buttons(t).some(b=>b.props.children==='开始分析'));
});

test('S06 pending result does not suggest that its calculation has not started',()=>{
 const h=mount();
 h.props.session.view.run={id:'first',status:'needs_review',reviewStatus:'pending_review'};
 const action=h.buttons(h.render())[0];
 assert.equal(text(action),'重新计算');
 assert.equal(action.props.primary,false);
 assert.deepEqual(h.calls,[]);
 delete h.props.session.view.run;
 assert.equal(text(h.buttons(h.render())[0]),'开始分析');
});
