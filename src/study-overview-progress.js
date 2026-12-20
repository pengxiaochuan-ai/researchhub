// These are protocol facts only. Report/analysis access and subject counts
// cannot establish that a phase has been completed.
export function overviewProgress(item){
 const {preparation:p,workflowCapabilities:access,counts}=item;
 const canVisit=access?.canReadVisits===true;
 const hint=(detail,active='prepare')=>({detail,active});
 switch(p?.status){
  case 'protocol_executing':
   if(!canVisit)return hint('需要访视权限才能查看采集安排。',null);
   return hint(counts?.subjects===0?'请先核对受试者登记与入组条件。':'请按访视安排核对采集条件。','visits');
  case 'execution_needs_check':return hint('先核对执行方案的访视时间和窗口，再安排采集。');
  case 'protocol_approved':return hint('核对启动条件后，由有权限的研究人员启用方案。');
  case 'protocol_required':
   if(p.protocols?.[0]?.status==='pending_review')return hint('方案已提交，请查看审核进度。');
   return hint('完善研究方案、访视和问卷，核对伦理材料后提交审核。');
  default:return hint(p?.message||'请核对研究方案和当前状态。',null);
 }
}
