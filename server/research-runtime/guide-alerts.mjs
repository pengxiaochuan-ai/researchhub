// Only verified aggregate facts. A missing permission or an incomplete check
// must not become a reassuring zero, or create a link to a restricted area.
export function guideChecks({links,stage,summary,visitAlerts,analysisAlerts,scales,visits,results,executing}){
 if(!executing){
  const first={...scales,steps:['尚无执行中的方案。先核对访视、量表和统计计划，审核并启用后再检查实际数据。']};
  return {alerts:first,overdue:first,missing:first,stats:first,warnings:[]};
 }
 const count=n=>links.visits&&summary&&Number.isSafeInteger(n)&&n>=0?n:null;
 const late=count(visitAlerts?.overdue),absent=count(visitAlerts?.missing);
 const started=count(visitAlerts?.started);
 const split=started>0&&started<=late?'其中 '+(late-started)+' 次标为「逾期」，'+started+' 次仍为「进行中」。':'';
 const overdueText=late===null?'暂时无法核实访视是否超窗。':late?'有 '+late+' 次未完成访视已超窗。'+split:'待完成的访视中没有超窗记录。';
 const missingText=absent===null?'暂时无法核实必采表单是否缺失。':absent?'到期访视有 '+absent+' 份必采表单尚未提交。':summary.due===0?'当前没有到期未完成的访视，无需补填量表。':'到期访视的必采表单没有漏交。';
 const checkVisit=(action,fact,step)=>!links.visits||!summary?visits:{
  ...visits,action,steps:[fact,step]
 };
 const overdue=checkVisit('核对访视时间窗',overdueText,
  (split?'请同时核对「进行中」的访视，继续原记录。':'')+'在「随访安排」中查找访视，核对实际日期与允许时间窗。超窗时请按方案记录偏离并联系负责人，不要倒填日期。');
 const missing=checkVisit('核对必采表单',missingText,
  '打开对应访视，核对必采量表和问卷。已邀请自填的先查回收状态，未提交的继续原记录，已提交的交独立审阅，不重复填写。');
 const message=analysisAlerts?.message||'暂时无法核实统计条件，请核对分析计划和放行状态。';
 const stats=links.analysis?{stage,href:links.analysis,topicId:'release-data',action:'核对统计条件',
  path:'研究概览 → 分析结果',steps:[message,'按目标计划核对分析数据，确认符合条件后再启动计算。结果由独立人员审核。']} :results;
 const blocked=links.analysis&&['blocked','review'].includes(analysisAlerts?.state);
 const visitWarnings=[late>0&&overdueText,absent>0&&missingText].filter(Boolean);
 const warnings=blocked?[...visitWarnings,message]:visitWarnings;
 const first=late>0?overdue:absent>0?missing:links.analysis?stats:visits;
 const alerts={...first,steps:[overdueText,missingText,links.analysis?message:'本人暂无分析权限，请联系管理员核对授权。',
  ...(first===stats?[]:first.steps.slice(first===visits?0:1))]};
 return {overdue,missing,stats,alerts,warnings,visitWarnings,urgent:late>0||absent>0?first:null};
}
