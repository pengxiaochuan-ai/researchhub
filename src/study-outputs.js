import {analysisUrl} from './formal-analysis-session.js';
import {methodsUrl,methodStatus} from './formal-methods-session.js';
import {reportsUrl,reportStatus} from './formal-reports-session.js';
import {assertCatalogList,readCatalogListLocation} from './research-assets-catalog-session.js';

const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x);
function check(value){if(!value)throw Error('暂时无法核对本研究的成果。');}
function recent(value,studyId,key){
 check(id(studyId)&&value?.studyId===studyId&&value.limit===5&&Array.isArray(value.items)&&value.items.length<=5);
 const ids=value.items.map(row=>row?.[key]);
 check(ids.every(id)&&new Set(ids).size===ids.length);
 return value.items;
}
function summary(items,matched,unit,verb,fallback){
 const blocked=items.filter(r=>r.analysisState==='blocked').length;
 const label=matched.length?matched.length+' '+unit+verb:fallback;
 return (items.length===5?'最近 5 '+unit+'中，':'')+[label,blocked?blocked+' '+unit+'来源待核对':''].filter(Boolean).join(' · ');
}
const current=row=>row.analysisState==='current';
const validState=row=>current(row)||row.analysisState==='blocked';
export function analysisOutput(value,studyId){
 if(value?.items?.[0]?.runGroupId){
  const groups=recent(value,studyId,'runGroupId');
  return {text:'查看整研究分析',href:analysisUrl(studyId,groups.length===1?{runGroupId:groups[0].runGroupId}:{})};
 }
 const items=recent(value,studyId,'id');
 if(!items.length)return null;
 check(items.every(r=>validState(r)&&Object.hasOwn(methodStatus,r.status)&&['pending_review','confirmed','returned','needs_input'].includes(r.reviewStatus)));
 const confirmed=items.filter(r=>current(r)&&r.status==='completed'&&r.reviewStatus==='confirmed');
 const first=items.find(current);
 const fallback=first?(first.status==='completed'?'结果待核对':methodStatus[first.status]):'';
 const direct=items.length===1&&first;
 return {text:summary(items,confirmed,'项','已确认',fallback),href:methodsUrl(studyId,direct?{runId:first.id}:{})};
}
export function planOutput(value,studyId){
 check(id(studyId)&&value?.studyId===studyId&&Array.isArray(value.items)&&value.items.length<=2&&value.items.every(r=>id(r?.planId)&&[null,'approved','revoked'].includes(r.decision)));
 const single=value.items.length===1&&value.nextCursor===null?value.items[0]:null;
 const text=!value.items.length?'暂无分析结果':single?.decision==='approved'?'计划已批准 · 暂无结果':'查看分析计划';
 return {text,href:analysisUrl(studyId,single?{planId:single.planId}:{})};
}
export function reportOutput(value,studyId){
 const items=recent(value,studyId,'artifactId');
 check(items.every(r=>r.artifactId.startsWith('rh-formal-report-')&&r.versionNo===1&&validState(r)&&Object.hasOwn(reportStatus,r.status)));
 const published=items.filter(r=>current(r)&&r.status==='released');
 const first=items.find(current);
 const direct=items.length===1&&first;
 const text=summary(items,published,'份','已发布',first?reportStatus[first.status]:items.length?'':'暂无报告');
 return {text,href:reportsUrl(studyId,direct?{artifactId:first.artifactId}:{})};
}
const states={draft:'草稿',in_review:'待审核',changes_requested:'待修订',approved:'已审核',released:'已发布',withdrawn:'已撤回',expired:'已到期'};
export function assetOutput(value,scope){
 check(id(scope?.studyGroupId)&&id(scope?.researchProjectId));
 const href='/pages/a01/?'+new URLSearchParams({studyGroupId:scope.studyGroupId,researchProjectId:scope.researchProjectId});
 const route=readCatalogListLocation(href.slice(href.indexOf('?'))+'&pageSize=5');
 const {total,items}=assertCatalogList(value,route);
 return assetSummary({total,state:items[0]?.state??null},scope);
}

export function assetSummary({total,state},scope){
 check(id(scope?.studyGroupId)&&id(scope?.researchProjectId));
 check(Number.isSafeInteger(total)&&total>=0&&(total===0?state===null:Object.hasOwn(states,state)));
 const href='/pages/a01/?'+new URLSearchParams({studyGroupId:scope.studyGroupId,researchProjectId:scope.researchProjectId});
 const status=states[state];
 return {href,text:total?total+' 项可见 · '+(total>1?'最近一项':'')+status:'暂无可见资产'};
}

export function verifyStage(value,studyId,scope,actor,authVersion){
 check(value?.studyId===studyId&&value.viewer?.accountId===actor&&value.viewer.authVersion===authVersion&&
  value.scope?.studyGroupId===scope.studyGroupId&&value.scope.researchProjectId===scope.researchProjectId);
 return value;
}
