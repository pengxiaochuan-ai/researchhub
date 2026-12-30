import {measurement} from './asset-report-reading.js';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v),hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v),count=v=>Number.isSafeInteger(v)&&v>=0;
const statuses=['queued','validating','running','needs_review','completed','needs_input','failed','cancelled'],reviews=['pending_review','confirmed','returned','needs_input'];
export const methodStatus={queued:'排队中',validating:'正在核对输入',running:'计算中',needs_review:'待人工核对',completed:'已确认',needs_input:'需补充或重新分析',failed:'运行失败',cancelled:'已取消'};
export const methodReviewStatus={pending_review:'待审核',confirmed:'已确认',returned:'退回',needs_input:'需补充'};
export const isMethodsRoute=(page,search='')=>page==='s06'&&new URLSearchParams(search).has('formalMethods');
export function readMethodsRoute(search=''){
 const p=new URLSearchParams(search),assignment=p.get('reviewAssignment');
 const allowed=assignment===null?['formalMethods','studyId','planId','snapshotId','runId']:['formalMethods','studyId','runId','reviewAssignment'];
 if(p.get('formalMethods')!=='1'||[...p.keys()].some(k=>!allowed.includes(k)||p.getAll(k).length!==1)||!id(p.get('studyId'))||
   ['planId','snapshotId','runId'].some(k=>p.has(k)&&!id(p.get(k)))||p.has('planId')!==p.has('snapshotId')||
   assignment!==null&&(!p.has('runId')||!/^ra-[a-f0-9]{64}$/.test(assignment)))throw Error('分析运行链接无效，请从已放行快照或运行列表重新进入。');
 return {studyId:p.get('studyId'),planId:p.get('planId'),snapshotId:p.get('snapshotId'),runId:p.get('runId'),...(assignment?{reviewAssignment:assignment}:{})};
}
export function methodsUrl(studyId,context={}){const p=new URLSearchParams({formalMethods:'1',studyId,...Object.fromEntries(Object.entries(context).filter(([,v])=>v!=null))});readMethodsRoute(p.toString());return '/pages/s06/?'+p;}
export function methodsHeader(config,page,search){if(!isMethodsRoute(page,search))return config;let r;try{r=readMethodsRoute(search);}catch{}return {...config,title:r?.reviewAssignment?'独立审核':'研究分析结果',description:'',meta:'',actions:[],nav:undefined,crumbs:[['我的工作台','p01'],...(r?[['研究概览','s01',{researchStudy:'1',studyId:r.studyId}]]:[]),['研究分析']]};}
export function validMethodsMarker(p,scope){const keys=['actor','authVersion','studyId','action','runId','snapshotId','requestKey'];return !!p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===keys.length&&Object.keys(p).every(k=>keys.includes(k))&&p.actor===scope.actor&&p.authVersion===scope.authVersion&&p.studyId===scope.studyId&&id(p.actor)&&count(p.authVersion)&&id(p.studyId)&&id(p.requestKey)&&['create','review','cancel'].includes(p.action)&&(p.action==='create'?p.runId===null&&id(p.snapshotId):id(p.runId)&&p.snapshotId===null);}
export const methodsBase=studyId=>'/research-studies/'+studyId+'/analysis';
export const methodsCommandPath=p=>methodsBase(p.studyId)+'/runs'+(p.action==='create'?'':'/'+p.runId+(p.action==='review'?'/reviews':'/cancel'));
export const methodsReceiptPath=p=>methodsBase(p.studyId)+(p.action==='create'?'/run-receipts/'+p.requestKey:'/runs/'+p.runId+(p.action==='review'?'/review-receipts/'+p.requestKey:'/capabilities'));
export const validMethodsCapabilities=(v,studyId,runId)=>v?.studyId===studyId&&v.runId===runId&&statuses.includes(v.status)&&reviews.includes(v.reviewStatus)&&typeof v.capabilities?.canReview==='boolean'&&typeof v.capabilities?.canCancel==='boolean';
export function validMethodsResult(v,p){if(v?.studyId!==p.studyId)return false;if(p.action==='cancel')return validMethodsCapabilities(v,p.studyId,p.runId)&&v.status==='cancelled';if(v.receipt?.requestKey!==p.requestKey||v.receipt.action!==(p.action==='create'?'analysis.run.create':'analysis.run.review')||v.receipt.targetId!==(p.action==='create'?p.studyId:p.runId))return false;return p.action==='create'?id(v.id)&&v.receipt.runId===v.id&&statuses.includes(v.status)&&v.skillKey==='descriptive-statistics'&&v.inputSummary?.studyId===p.studyId&&v.inputSummary.snapshotId===p.snapshotId:v.runId===p.runId&&id(v.reviewId)&&Number.isSafeInteger(v.reviewVersion)&&v.reviewVersion>0&&['confirmed','returned','needs_input'].includes(v.conclusion);}
export function validMethodsRun(v,studyId,runId){return v?.studyId===studyId&&v.id===runId&&v.skillKey==='descriptive-statistics'&&statuses.includes(v.status)&&reviews.includes(v.reviewStatus)&&v.inputSummary?.studyId===studyId&&id(v.inputSummary.snapshotId)&&v.dataSources?.analysisBasis?.studyId===studyId&&v.dataSources.analysisBasis.snapshotId===v.inputSummary.snapshotId&&id(v.dataSources.analysisBasis.planId)&&hash(v.dataSources.analysisBasis.manifestHash);}
export function validMethodsList(v,studyId,latest=false){return v?.studyId===studyId&&v.limit===(latest?1:50)&&Array.isArray(v.items)&&v.items.length<=v.limit&&new Set(v.items.map(r=>r.id)).size===v.items.length&&v.items.every(r=>id(r.id)&&r.skillKey==='descriptive-statistics'&&statuses.includes(r.status)&&reviews.includes(r.reviewStatus)&&typeof r.createdAt==='string'&&Number.isFinite(Date.parse(r.createdAt))&&(r.analysisState!=='blocked'||['numericEvidence','artifactRefs','dataSources','environment','inputSummary'].every(k=>!Object.hasOwn(r,k))&&(!r.outputs||Object.keys(r.outputs).length===0)));}
export function validDescriptiveOutputs(r,source){
 const b=source?.basis,m=source?.manifest,o=r?.outputs;if(!b||!m||!validMethodsRun(r,b.studyId,r?.id)||Object.entries(b).some(([k,v])=>r.dataSources.analysisBasis[k]!==v)||r.inputSummary.snapshotId!==b.snapshotId||r.executorName!=='descriptive-summary'||r.executorVersion!=='descriptive-v1'||!Number.isSafeInteger(r.skillVersion)||r.skillVersion<1||!hash(r.inputHash)||r.environment?.llm!==false||r.environment.workerVersion!=='t19-1'||o?.manifestHash!==b.manifestHash||o.rowCount!==m.rowCount||o.statisticalUnit!=='subject'||m.statisticalUnit!=='subject'||m.rowCount!==m.subjectCount||!o.columns||typeof o.columns!=='object'||Array.isArray(o.columns)||!Array.isArray(m.variables)||!m.variables.length||m.variables.length>30||Object.keys(o.columns).length!==m.variables.length||!Array.isArray(r.numericEvidence))return false;
 const metrics=new Map([['rowCount',o.rowCount]]);
 for(const v of m.variables){const c=o.columns[v.key],type=v.valueType==='boolean'?'boolean':['number','integer'].includes(v.valueType)?'number':null,stats=type==='number'?['min','max','mean','median','sampleStdDev']:['trueCount','falseCount'],keys=['type','total','observed','missing','status',...stats];if(!type||!c||Object.keys(c).length!==keys.length||Object.keys(c).some(k=>!keys.includes(k))||c.type!==type||c.total!==m.rowCount||!['total','observed','missing'].every(k=>count(c[k]))||c.observed+c.missing!==c.total||c.status!==(c.observed===0?'all_missing':type==='number'&&c.observed===1?'single_observation':'available'))return false;
  for(const key of ['total','observed','missing',...stats]){const n=c[key];if(n===null&&type==='number'&&stats.includes(key))continue;if(typeof n!=='number'||!Number.isFinite(n)||type==='boolean'&&(!count(n)))return false;metrics.set('columns.'+v.key+'.'+key,n);}
  if(type==='boolean'&&c.trueCount+c.falseCount!==c.observed||type==='number'&&(c.observed===0&&stats.some(k=>c[k]!==null)||c.observed>0&&['min','max','mean','median'].some(k=>c[k]===null)||c.observed<2&&c.sampleStdDev!==null||c.observed>=2&&(c.sampleStdDev===null||c.sampleStdDev<0)))return false;
 }
 const seen=new Set();for(const e of r.numericEvidence){if(!e||seen.has(e.name)||!metrics.has(e.name)||metrics.get(e.name)!==e.value||e.operator!=='descriptive-summary'||e.operatorVersion!=='descriptive-v1'||!Array.isArray(e.assumptions)||!e.assumptions.includes('manifestHash:'+b.manifestHash))return false;seen.add(e.name);}return seen.size===metrics.size;
}
export const canReviewMethods=(caps,run,sourceCurrent)=>caps?.capabilities?.canReview===true&&sourceCurrent===true&&caps.status==='needs_review'&&run?.status==='needs_review'&&run.reviewStatus===caps.reviewStatus&&run.analysisState!=='blocked';
export const canCancelMethods=caps=>caps?.capabilities?.canCancel===true&&['queued','running','needs_review','needs_input'].includes(caps.status);
const measures=new Set(['min','max','mean','median','sampleStdDev']);
export function displayPairedMean(value){
 const text=Number.isInteger(value)?String(value):measurement(String(value));
 return value>0?'+'+text:text;
}
export const displayMethodNumber=(v,key)=>v===null?'未定义':measures.has(key)?measurement(String(v)):String(v);

export function pendingReviewMessage(run,caps,actor){
 if(!run?.id||caps?.runId!==run.id||run.analysisState==='blocked'||
    run.status!=='needs_review'||run.reviewStatus!=='pending_review'||
    caps.status!==run.status||caps.reviewStatus!==run.reviewStatus)return '';
 if(actor&&actor===run.accountId)return '等待独立审核。你是本次计算的发起人，请由另一位有审核权限的成员核对。';
 return caps.capabilities?.canReview===true?'待你审核。请核对原值和统计结果，再填写核对意见。':'等待独立审核。请由有审核权限的其他成员核对。';
}
