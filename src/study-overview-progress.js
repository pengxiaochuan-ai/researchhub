// The overview shows protocol guidance. Only a specific workflow page can
// identify its current step, independently of the protocol's execution state.
export function overviewProgress(item){
 const {preparation:p,workflowCapabilities:access,counts}=item;
 const prepare=detail=>({preparing:true,detail});
 switch(p?.status){
  case 'protocol_executing':
   if(access?.canReadVisits!==true)return {preparing:false,detail:'需要访视权限才能查看采集安排。'};
   return {preparing:false,detail:counts?.subjects===0?'请先核对受试者登记与入组条件。':null};
  case 'execution_needs_check':return prepare('先核对执行方案的访视时间和窗口，再安排采集。');
  case 'protocol_approved':return prepare('核对启动条件后，由有权限的研究人员启用方案。');
  case 'protocol_required':
   if(p.protocols?.[0]?.status==='pending_review')return prepare('方案已提交，请查看审核进度。');
   return prepare('完善研究方案、访视和问卷，核对伦理材料后提交审核。');
  default:return {preparing:false,detail:p?.message||'请核对研究方案和当前状态。'};
 }
}
