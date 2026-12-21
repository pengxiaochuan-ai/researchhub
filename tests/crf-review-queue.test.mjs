import test from 'node:test';
import assert from 'node:assert/strict';
import {compile,render} from './fixtures/media-component-runtime.mjs';

const bundle=await compile('CrfReviewQueue.jsx',{
 'Components.jsx':"export const Button='button';",
 'ConfirmDialog.jsx':"export default 'confirm-dialog';",
 'research-projects-session.js':'export const createResearchProjectsClient=()=>globalThis.__crfTestClient;'
});
const snapshot={
 form:{name:'合成表',schema:{fields:[
  {key:'score',type:'integer',label:'观测值',required:true,min:0,max:12},
  {key:'group',type:'select',label:'组别',options:[{value:'a',label:'甲组'},'其他']}
 ]}},
 visits:[{key:'v1',name:'基线'},{key:'v2',name:'复查'}],
 outcome:{label:'观察指标',definition:'该次观测值',fieldKey:'score',unit:'分',visitKey:'v2'}
};
const pending={id:'case1',studyId:'study',studyTitle:'研究甲',authorName:'研究者',submittedAt:'2026-12-21T00:00:00Z',fingerprint:'a'.repeat(64),revisionNo:2,status:'pending',canReview:true,snapshot};
const published={...pending,canReview:false,status:'published',published:{versionNumber:1,formVersionId:'ver',outcomeId:'out'}};
const path='/research-studies/study/crf-reviews/case1';
const page=(...items)=>({items,nextCursor:null});
const findDialog=h=>h.nodes.find(n=>n.type==='confirm-dialog')?.props;
async function mount(t,request,tab='pending'){
 const calls=[];
 globalThis.__crfTestClient={request:(url,options={})=>{calls.push([url,options]);return request(url,options);},invalidate:()=>{}};
 const h=render(bundle,'default',{tab,revision:0});
 t.after(()=>{h.dispose();delete globalThis.__crfTestClient;});
 await h.flush();return Object.assign(h,{calls});
}

test('one expanded snapshot shows visits, measured field, zero bound and option labels',async t=>{
 const h=await mount(t,()=>page(pending,{...pending,id:'case2',canReview:false}));
 assert.equal(h.calls[0][0],'/research-crf-reviews?status=pending');
 h.click(/^核对表单$/);
 for(const pattern of [/基线、复查/,/观测值 · 复查 · 分/,/最小值 0 · 最大值 12/,/甲组、其他/])assert.match(h.text,pattern);
 h.click(/^查看表单$/);
 assert.doesNotMatch(h.text,/批准并发布|退回修改/);
 assert.equal(h.text.split('操作定义').length,2);
 assert.equal(h.calls.length,1);
});
test('published decisions require one explicit confirmation and only the reviewed fingerprint',async t=>{
 const h=await mount(t,url=>url===path+'/decision'?{item:published}:page(pending));
 h.click(/^核对表单$/);h.click(/^批准并发布$/);
 findDialog(h).onCancel();await h.flush();assert.equal(h.calls.length,1);
 h.click(/^批准并发布$/);
 const decision=findDialog(h);decision.onConfirm();decision.onConfirm();
 await h.flush();
 assert.deepEqual(h.calls.slice(1),[[path+'/decision',{method:'POST',body:{action:'publish',fingerprint:pending.fingerprint,reason:''}}]]);
 assert.match(h.text,/已发布/);assert.doesNotMatch(h.text,/批准并发布/);
});
test('returns require a nonblank explanation, visible again in the read-only history',async t=>{
 const h=await mount(t,(url,{body})=>body?{item:{...pending,status:'returned',reason:body.reason,canReview:false}}:page(pending));
 h.click(/^核对表单$/);h.click(/^退回修改$/);
 assert.equal(findDialog(h).confirmDisabled,true);findDialog(h).onConfirm();await h.flush();
 assert.equal(h.calls.length,1);
 h.nodes.find(n=>n.type==='textarea').props.onChange({target:{value:'  请修订单位  '}});await h.flush();
 findDialog(h).onConfirm();await h.flush();
 assert.deepEqual(h.calls[1][1].body,{action:'return',fingerprint:pending.fingerprint,reason:'请修订单位'});
 assert.match(h.text,/已退回/);
});
test('processed history exposes the reviewed form and reason but no actions',async t=>{
 const h=await mount(t,()=>page({...pending,status:'returned',reason:'请修订单位',canReview:false}),'processed');
 assert.equal(h.calls[0][0],'/research-crf-reviews?status=processed');
 h.click(/^查看表单$/);
 assert.match(h.text,/请修订单位/);assert.doesNotMatch(h.text,/批准并发布|退回修改/);
});
test('lost decision cannot auto-retry and checks only the original study and fingerprint',async t=>{
 let match=false;
 const h=await mount(t,(url,opts)=>{
  if(opts.method==='POST')throw Object.assign(Error('interrupted'),{unknown:true});
  if(url===path)return {item:match?published:{...published,studyId:'different'}};
  return page(pending);
 });
 h.click(/^核对表单$/);h.click(/^批准并发布$/);findDialog(h).onConfirm();await h.flush();
 assert.match(h.text,/尚未核实/);
 h.click(/^核对审核结果$/);await h.flush();assert.doesNotMatch(h.text,/已发布/);
 match=true;h.click(/^核对审核结果$/);await h.flush();
 assert.match(h.text,/已发布/);
 assert.deepEqual(h.calls.slice(1).map(([url])=>url),[path+'/decision',path,path]);
});
test('invalid lists are not an empty success, stale and withdrawn access cannot be approved',async t=>{
 let phase=0;
 const h=await mount(t,()=>{
  if(phase===0)return page({...pending,snapshot:{...snapshot,outcome:{...snapshot.outcome,visitKey:'invalid'}}});
  if(phase===1)return page({...pending,status:'stale',canReview:false});
  throw Object.assign(Error('无权继续'),{status:403});
 });
 assert.match(h.text,/暂时无法核对/);assert.doesNotMatch(h.text,/当前没有/);
 phase=1;h.click(/^重新读取表单$/);await h.flush();h.click(/^查看表单$/);
 assert.match(h.text,/重新送审/);assert.doesNotMatch(h.text,/批准并发布/);
 phase=2;h.update({revision:1});await h.flush();assert.match(h.text,/无权继续/);assert.doesNotMatch(h.text,/观测值|合成表/);
});
test('a missing return receipt checks the original item and keeps the reason without replaying',async t=>{
 const h=await mount(t,(url,opts)=>{
  if(opts.method==='POST')throw Object.assign(Error('lost response'),{unknown:true});
  return url===path?{item:pending}:page(pending);
 });
 h.click(/^核对表单$/);h.click(/^退回修改$/);
 h.nodes.find(n=>n.type==='textarea').props.onChange({target:{value:'请修改定义'}});await h.flush();
 findDialog(h).onConfirm();await h.flush();
 h.click(/^核对审核结果$/);await h.flush();
 assert.match(h.text,/退回原因已保留/);
 assert.equal(h.nodes.find(n=>n.type==='textarea').props.value,'请修改定义');
 assert.equal(h.calls.filter(([,opts])=>opts.method==='POST').length,1);
});
test('a conflict reports the actual source change and a stale read disables both actions',async t=>{
 const h=await mount(t,(url,opts)=>{
  if(opts.method==='POST')throw Object.assign(Error('草稿已更新，请作者重新送审。'),{status:409});
  return url===path?{item:{...pending,canReview:false,status:'stale'}}:page(pending);
 });
 h.click(/^核对表单$/);h.click(/^批准并发布$/);findDialog(h).onConfirm();await h.flush();
 assert.match(h.text,/草稿已更新/);
 h.click(/^核对审核结果$/);await h.flush();
 assert.match(h.text,/已失效/);
 assert.doesNotMatch(h.text,/批准并发布|退回修改|查看已处理记录/);
});
test('continuation rechecks access to previous pages and rejects repeated cursors',async t=>{
 let i=0;
 const h=await mount(t,()=>++i<3?{items:i===1?[pending]:[],nextCursor:'p2'}:{items:[pending],nextCursor:'p2'});
 h.click(/^查看更多表单$/);await h.flush();
 assert.match(h.text,/暂时无法核对/);
 assert.doesNotMatch(h.text,/合成表/);
 assert.equal(h.calls[2][0],'/research-crf-reviews?status=pending&cursor=p2');
});
