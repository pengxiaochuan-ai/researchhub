const labels={account:'账号登录',email:'账号邮件',parser:'文档解析',vector:'向量检索',ai:'科研 AI'};
const fail=(status,code,message)=>Object.assign(Error(message),{status,code});
export function projectServiceStates(state,now=new Date()){
 return Object.entries(labels).map(([key,label])=>{
  const source=state?.[key],configuration=source?.configured===true?'configured':source?.configured===false?'missing':'unknown';
  const at=typeof source?.check?.checkedAt==='string'?new Date(source.check.checkedAt):null;
  const check={status:'unknown',checkedAt:null};
  if(at&&Number.isFinite(at.getTime())&&at<=now&&
     (configuration==='configured'&&['passed','failed','unknown'].includes(source.check.status)
       ||configuration==='missing'&&source.check.status==='unknown')){
   check.checkedAt=at.toISOString();
   if(now-at>120000)check.reason='stale';
   else{
    check.status=source.check.status;
    if(['timeout','connection','denied','invalid','unavailable','unhealthy','mismatch','disabled','capture'].includes(source.check.reason))check.reason=source.check.reason;
   }
  }
  return {key,label,configuration,check};
 });
}
export function createGovernanceSystem({tenantId,transact,readState,now=()=>new Date()}){
 async function current(tx,p){
  if(!p||p.tenantId!==tenantId||typeof p.accountId!=='string'||!Number.isInteger(p.authVersion)||p.role!=='tenant_admin')throw fail(403,'HUB_SYSTEM_FORBIDDEN','当前账号无权查看系统配置。');
  const a=await tx.account.findFirst({where:{id:p.accountId,tenantId,status:'active',tenant:{status:'active'}},select:{id:true,role:true,isTenantAdmin:true,authVersion:true,status:true,tenant:{select:{status:true}}}});
  if(!a||a.id!==p.accountId||a.role!=='tenant_admin'||!a.isTenantAdmin||a.authVersion!==p.authVersion||a.status!=='active'||a.tenant?.status!=='active')throw fail(403,'HUB_SYSTEM_FORBIDDEN','当前账号无权查看系统配置。');
 }
 return{async status(p,query={}){
  if(!query||typeof query!=='object'||Array.isArray(query)||Object.keys(query).some(k=>k!=='refresh'||query[k]!=='1'))throw fail(400,'HUB_SYSTEM_QUERY_INVALID','查询条件无效。');
  // The probes may use remote services. Release the read transaction before waiting,
  // then recheck both account and tenant from a new snapshot before returning.
  await transact(tx=>current(tx,p));
  let state,failed=false;
  try{state=await readState({refresh:query.refresh==='1'});}catch{failed=true;}
  await transact(tx=>current(tx,p));
  if(failed)throw fail(503,'HUB_SYSTEM_UNAVAILABLE','服务状态暂时无法读取，请重试。');
  const at=now(),observedAt=at.toISOString();
  const services=projectServiceStates(state,at);
  // Both the session guard and live account lookup succeeded for this request.
  // Do not extend this check to password login or registration.
  if(state?.account?.configured===true&&!state.account.check){
   services.find(s=>s.key==='account').check={status:'passed',checkedAt:observedAt};
  }
  const retryAfterMs=Number.isInteger(state?.retryAfterMs)&&state.retryAfterMs>=0&&state.retryAfterMs<=15000?state.retryAfterMs:0;
  return {schema:'hub-system-status.v1',observedAt,services,retryAfterMs};
 }};
}
