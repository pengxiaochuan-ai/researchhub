import {canOfferDeletion,canSubmitDeletion,isAccountDeletion,checkDeletionResult} from './governance-account-delete.js';
import FeatureAccess from './FeatureAccess.jsx';
import AccountTokenQuota from './AccountTokenQuota.jsx';
import AdmissionReview from './AdmissionReview.jsx';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import {createGovernanceUsersClient} from '../../src/governance-users-session.js';
import {createAuthClient} from '../../src/auth-session.js';
import './governance-users.css';
import {recoverOperation,isCurrentRecovery} from '../../src/governance-users-recovery.js';
const roles={project_manager:'研究负责人',researcher:'科研人员',data_manager:'数据管理员'};
const reviewLabels={eligible:'角色条件已满足',inactive:'未加入或已停用',project:'需研究负责人角色',group:'研究组缺工作台或审阅权限',unavailable:'暂不可用'};
const states={active:'有效',disabled:'已停用',not_assigned:'尚未加入'};
export default function GovernanceUsers(){
 const api=useMemo(()=>createGovernanceUsersClient(),[]),auth=useMemo(()=>createAuthClient({tenantSlug:import.meta.env.VITE_AUTH_TENANT_SLUG}),[]);
 const[tab,setTab]=useState('admissions'),[user,setUser]=useState(null),[accounts,setAccounts]=useState(null),[studies,setStudies]=useState([]),[selection,setSelection]=useState(''),[members,setMembers]=useState(null),[q,setQ]=useState(''),[page,setPage]=useState(1),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[dialog,setDialog]=useState(null),[draft,setDraft]=useState(null),[pending,setPending]=useState(null);
 const checkedDelete=useRef(null),noticeFocus=useRef(null);
 const [quotaAccount,setQuotaAccount]=useState(null);
 const [retryAllowed,setRetryAllowed]=useState(false);const livePending=useRef(null);livePending.current=pending;
 const generation=useRef(0),inFlight=useRef(false),trigger=useRef(null),currentUser=useRef(null),currentVersion=useRef(null);
 const isAdmin=user?.role==='tenant_admin'&&user.isTenantAdmin===true;
 const scope=selection.split('|');
 async function initialize(){const n=++generation.current;setBusy(true);setError('');try{const identity=await auth.me();if(n!==generation.current)return;if(!identity){location.assign('/pages/p003/?returnTo=%2Fpages%2Fg03%2F');return;}if(currentUser.current&&currentUser.current!==identity.accountId){setAccounts(null);setMembers(null);setDialog(null);setPending(null);setSelection('');}currentUser.current=identity.accountId;currentVersion.current=identity.authVersion;const s=await api.studies();if(n!==generation.current)return;setStudies(s.items);setUser(identity);try{const saved=JSON.parse(sessionStorage.getItem('rh-governance-pending')??'null');if(saved?.actor===identity.accountId&&saved?.authVersion===identity.authVersion){
   setPending(saved.operation);
   if(isAccountDeletion(saved.operation))setTab('accounts');
  }else {
   sessionStorage.removeItem('rh-governance-pending');
   const params=new URLSearchParams(location.hash.slice(1));
   const selected=s.items.find(row=>row.studyGroupId===params.get('studyGroupId')&&row.researchProjectId===params.get('researchProjectId'));
   if(selected){setSelection(selected.studyGroupId+'|'+selected.researchProjectId);setTab('members');}
  }}catch{setError('无法恢复上次操作记录，请先核对操作结果。');}}catch(e){if(n===generation.current)setError(e.message);}finally{if(n===generation.current)setBusy(false);}}
 useEffect(()=>{initialize();const clear=event=>{
  const u=event.detail;
  if(event.type==='qiyan:user-change'&&u?.authenticated&&u.id&&u.id===currentUser.current&&
    Number.isSafeInteger(u.authVersion)&&u.authVersion===currentVersion.current)return;
  generation.current++;checkedDelete.current=null;setQ('');setPage(1);currentUser.current=null;currentVersion.current=null;setQuotaAccount(null);setAccounts(null);setMembers(null);setStudies([]);setSelection('');setDraft(null);setNotice('');setUser(null);setDialog(null);setPending(null);setRetryAllowed(false);void initialize();};window.addEventListener('qiyan:user-change',clear);window.addEventListener('qiyan:auth-changed',clear);return()=>{generation.current++;window.removeEventListener('qiyan:user-change',clear);window.removeEventListener('qiyan:auth-changed',clear);};},[]);
 async function load(){if(!user)return;const n=++generation.current;setError('');setBusy(true);try{if(tab==='accounts'){if(!isAdmin){setAccounts(null);return;}const result=await api.accounts({q,page});if(n===generation.current){
    const lastPage=Math.max(1,Math.ceil(result.total/20));
    if(page>lastPage){setAccounts(null);setPage(lastPage);}else setAccounts(result);
   }}else if(selection){const result=await api.members(...scope);if(n===generation.current)setMembers(result);}else setMembers(null);}catch(e){if(n===generation.current){setError(e.message);if(e.status===401||e.status===403){setAccounts(null);setMembers(null);setDialog(null);}}}finally{if(n===generation.current)setBusy(false);}}
 useEffect(()=>{if(!isAccountDeletion(pending))load();},[user?.accountId,tab,selection,page]);
 useEffect(()=>{
  if(!busy&&user&&isAccountDeletion(pending)&&checkedDelete.current!==pending.input.requestKey){
   checkedDelete.current=pending.input.requestKey;
   void recover(false);
  }
 },[pending,busy,user]);
 useEffect(()=>{if(notice==='账号已删除。')noticeFocus.current?.focus();},[notice]);
 async function open(event,item,kind){trigger.current=event.currentTarget;setError('');setNotice('');if(kind==='account'||kind==='delete'){const n=generation.current;setBusy(true);try{const latest=await api.detail(item.id);if(n===generation.current){
   if(kind==='delete'&&(latest.id!==item.id||!canOfferDeletion(user,latest))){setError('账号状态或权限已变化，请刷新列表后核对。');return;}
   setDialog({kind,item:latest,projectKey:''});
  }}catch(e){if(n===generation.current){
   setError(e.message);if(e.status===401||e.status===403){setAccounts(null);setMembers(null);setDialog(null);}
  }}finally{if(n===generation.current)setBusy(false);}return;}setDialog({kind,item});setDraft({roleKey:item.roleKey,status:'active',reason:''});}
 async function assignPosition(project){
  if(busy||pending||!project||!isAdmin||dialog?.kind!=='account')return;
  const n=generation.current;
  setBusy(true);setError('');
  try{
   const data=await api.members(project.studyGroupId,project.researchProjectId);
   if(n!==generation.current)return;
   const item=data.items.find(x=>x.accountId===dialog.item.id);
   if(!item||!data.canMaintain||data.project.id!==project.researchProjectId||data.group.id!==project.studyGroupId){
    setError('当前课题无法分派该账号，请重新核对课题组成员与管理权限。');return;
   }
   setDialog({kind:'member',item,project});
   setDraft({roleKey:item.roleKey,status:'active',reason:''});
  }catch(e){
   if(n===generation.current){setError(e.message);if([401,403].includes(e.status)){setDialog(null);setAccounts(null);}}
  }finally{if(n===generation.current)setBusy(false);}
 }
 async function completed(operation,notice){
  sessionStorage.removeItem('rh-governance-pending');
  setError('');setDialog(null);setPending(null);setRetryAllowed(false);
  if(isAccountDeletion(operation)){setAccounts(null);setMembers(null);setNotice('账号已删除。');}
  else setNotice(notice);
  await load();
 }
 async function submit(){
  if(inFlight.current||pending||!dialog||dialog.kind==='delete'&&!canSubmitDeletion(user,dialog.item))return;
  const n=generation.current,item=dialog.item;
  const version={expectedVersion:item.version,requestKey:crypto.randomUUID()};
  const operation=dialog.kind==='member'?{
   kind:'member',id:item.accountId,groupId:dialog.project?.studyGroupId??scope[0],projectId:dialog.project?.researchProjectId??scope[1],
   input:{...version,roleKey:draft.roleKey,status:draft.status,reason:draft.reason.trim()||'管理员调整研究成员配置'}
  }:{
   kind:'account',id:item.id,
   input:{...version,status:dialog.kind==='delete'?'deleted':item.status==='active'?'disabled':'active'}
  };
  try{
   sessionStorage.setItem('rh-governance-pending',JSON.stringify({actor:user.accountId,authVersion:user.authVersion,operation}));
  }catch{
   setError('无法保存本次操作的核对信息，请允许浏览器保存会话后重试。尚未提交。');return;
  }
  inFlight.current=true;setBusy(true);setError('');
  try{
   if(operation.kind==='account'){
    const result=await api.status(operation.id,operation.input);
    checkDeletionResult(operation,result);
   }else await api.changeMember(operation.groupId,operation.projectId,operation.id,operation.input);
   if(n===generation.current)await completed(operation,operation.kind==='member'?(operation.input.status==='disabled'?'已移出所选课题。':'已保存所选课题岗位。'):'操作已完成。');
  }catch(e){
   if(n!==generation.current)return;
   setError(e.message);
   if(e.unknown){setPending(operation);setRetryAllowed(false);}
   else{
    sessionStorage.removeItem('rh-governance-pending');
    if(isAccountDeletion(operation)&&[404,409].includes(e.status))setDialog(null);
   }
   if(e.status===401||e.status===403){setDialog(null);setAccounts(null);setMembers(null);}
  }finally{
   inFlight.current=false;
   if(n===generation.current)setBusy(false);
  }
 }
 async function recover(retry=false){
  if(!pending||inFlight.current||retry&&!retryAllowed)return;
  const operation=pending,start={generation:generation.current,actor:currentUser.current,requestKey:pending.input.requestKey};
  const valid=()=>isCurrentRecovery(start,{generation:generation.current,actor:currentUser.current,requestKey:livePending.current?.input.requestKey});
  if(retry&&isAccountDeletion(operation)&&(
   dialog?.kind!=='delete'||dialog.item.id!==operation.id||
   dialog.item.version!==operation.input.expectedVersion||!canSubmitDeletion(user,dialog.item)))return;
  inFlight.current=true;setBusy(true);setRetryAllowed(false);
  try{
   let fromReceipt=!retry;
   const recovered=await recoverOperation(api,operation,{retry}).catch(e=>{
    if(!retry||!isAccountDeletion(operation)||!e.unknown||!valid())throw e;
    fromReceipt=true;
    setError('正在核对删除结果，请勿重复提交。');
    return recoverOperation(api,operation);
   });
   if(!valid())return;
   if(recovered.unsubmitted){
    if(isAccountDeletion(operation)){
     const latest=await api.detail(operation.id).catch(e=>{if(e.status===404)return null;throw e;});
     if(!valid())return;
     if(latest?.id!==operation.id||latest.version!==operation.input.expectedVersion||!canSubmitDeletion(user,latest)){
      sessionStorage.removeItem('rh-governance-pending');setDialog(null);setPending(null);
      await load();
      if(start.actor===currentUser.current)setError('账号资料或权限已变化，未重试删除。请重新核对。');
      return;
     }
     setDialog({kind:'delete',item:latest});
    }
    setRetryAllowed(true);setError('暂未查到原操作结果。可再次核对，或明确重试原操作；不会自动重发。');return;
   }
   checkDeletionResult(operation,recovered.result,fromReceipt);
   await completed(operation,'已核对原操作结果。');
  }catch(e){
   if(valid()){
    if(isAccountDeletion(operation)&&retry&&[404,409].includes(e.status)){
     sessionStorage.removeItem('rh-governance-pending');setPending(null);setDialog(null);setRetryAllowed(false);
    }
    setError(e.message);
    if(e.status===401||e.status===403){setDialog(null);setAccounts(null);setMembers(null);}
   }
  }finally{inFlight.current=false;if(start.actor===currentUser.current&&start.generation===generation.current)setBusy(false);}
 }
 function closeDialog(){
  setDialog(null);
  if(isAccountDeletion(pending)&&retryAllowed){
   sessionStorage.removeItem('rh-governance-pending');
   setPending(null);setRetryAllowed(false);setError('');setNotice('已取消重试。');
   void load();
  }
 }
 const deleting=dialog?.kind==='delete';
 const account=dialog&&dialog.kind!=='member'?dialog.item:null,member=dialog?.kind==='member'?dialog.item:null;
 const assignable=account?.assignmentGroups?.length?studies.filter(s=>account.assignmentGroups.includes(s.studyGroupId)):[];
 const projectKey=s=>s.studyGroupId+'|'+s.researchProjectId;
 const selectedProject=assignable.length===1?assignable[0]:assignable.find(s=>projectKey(s)===dialog?.projectKey);
 return <main className="platform-main gu-page"><div className="gu-content">
  <div className="gu-tabs" role="tablist" aria-label="用户与权限"><button role="tab" disabled={busy||!!pending} aria-selected={tab==='admissions'} onClick={()=>{setTab('admissions');setError('');setNotice('');}}>加入审核</button><button role="tab" disabled={busy||!!pending} aria-selected={tab==='accounts'} onClick={()=>{if(!pending){setTab('accounts');setError('');setNotice('');}}}>账号</button><button role="tab" disabled={busy||!!pending} aria-selected={tab==='members'} onClick={()=>{if(!pending){setTab('members');setError('');setNotice('');}}}>Study成员</button></div>
  {notice&&<p role="status" tabIndex={-1} ref={noticeFocus}>{notice}</p>}{error&&!dialog&&<p role="alert">{error}</p>}
  {pending&&!dialog&&<div role="status"><p>上次操作结果待核对，请勿重复提交。</p><Button disabled={busy} onClick={()=>recover(false)}>核对上次操作</Button>{retryAllowed&&!isAccountDeletion(pending)&&<Button disabled={busy} onClick={()=>recover(true)}>重试上次操作</Button>}</div>}
  <section className="gu-card" aria-busy={busy}>
   {tab==='admissions'?<AdmissionReview key={user?.accountId+':'+user?.authVersion} user={user} onBlockedChange={setBusy}/>:tab==='accounts'?<div className="gu-accounts">{user&&!isAdmin?<><h2>账号</h2><p>当前账号没有租户账号管理权限。可在Study成员中查看有权管理的研究。</p></>:<><header className="gu-accounts-header"><h2>账号</h2><form className="gu-toolbar" onSubmit={e=>{e.preventDefault();if(page===1)void load();else setPage(1);}}><label>查找账号<input value={q} onChange={e=>setQ(e.target.value)} placeholder="姓名或邮箱" maxLength={200}/></label><Button type="submit" disabled={busy||!!pending}>查询</Button></form></header>{accounts&&<><div className="gu-table-scroll" role="region" aria-label="账号列表，可横向滚动" tabIndex={0}><table><thead><tr><th>姓名</th><th>邮箱</th><th>账号角色</th><th>科研身份</th><th>状态</th><th scope="col" className="gu-account-actions-cell">操作</th></tr></thead><tbody>{accounts.items.map(a=><tr key={a.id}><td>{a.displayName}</td><td>{a.email}</td><td>{a.isTenantAdmin?'租户管理员':'科研人员'}</td><td>{a.identityLevel==='L1'?'L1 · 本人已建立':a.identityLevel==='L0'?'L0 · 未建立':'待核对'}</td><td>{states[a.status]??a.status}</td><td className="gu-account-actions-cell"><div className="gu-account-actions">
    <Button disabled={busy||!!pending} onClick={e=>open(e,a,'account')}>查看</Button>
    {isAdmin&&a.status==='active'&&<Button disabled={busy||!!pending} onClick={e=>{trigger.current=e.currentTarget;setQuotaAccount(a);}}>Token 配额</Button>}
    {canOfferDeletion(user,a)&&<Button danger disabled={busy||!!pending} onClick={e=>open(e,a,'delete')}>删除</Button>}
   </div></td></tr>)}</tbody></table></div>{!accounts.items.length&&<p>没有符合条件的账号。</p>}<div className="gu-pagination"><span>共 {accounts.total} 个账号</span><Button disabled={busy||!!pending||page<=1} onClick={()=>setPage(p=>p-1)}>上一页</Button><span>第 {accounts.page} 页</span><Button disabled={busy||!!pending||accounts.page*20>=accounts.total} onClick={()=>setPage(p=>p+1)}>下一页</Button></div></>}</>}</div>:<><h2>Study成员</h2><div className="gu-toolbar"><label>研究<select aria-label="研究" value={selection} disabled={busy||!!pending} onChange={e=>{setSelection(e.target.value);setMembers(null);}}><option value="">请选择研究</option>{studies.map(s=><option key={s.researchProjectId} value={s.studyGroupId+'|'+s.researchProjectId}>{s.name}</option>)}</select></label>{selection&&<a href={'/pages/s11/?'+new URLSearchParams({members:'1',studyGroupId:scope[0],researchProjectId:scope[1]})}>邀请成员</a>}</div>{!studies.length&&user&&<p>暂无有权管理成员的研究。</p>}{members&&<><p>{members.group.name} · {members.project.name}</p>{isAdmin&&<FeatureAccess key={selection} studyGroupId={members.group.id} researchProjectId={members.project.id}/>}<div className="gu-table-scroll"><table><thead><tr><th>姓名</th><th>邮箱</th><th>研究角色</th><th>研究组角色</th><th title="实际审阅时还会核对独立性和记录状态">访视审阅条件</th><th>状态</th><th>操作</th></tr></thead><tbody>{members.items.map(m=><tr key={m.accountId}><td>{m.displayName}</td><td>{m.email}</td><td>{m.status==='not_assigned'?'—':roles[m.roleKey]||'其他角色'}</td><td>{m.groupRoleName||'待核对'}</td><td>{m.reviewCondition==='eligible'&&(m.status!=='active'||m.roleKey!=='project_manager')?'已满足（租户管理员）':reviewLabels[m.reviewCondition]||'待核对'}</td><td>{states[m.status]}</td><td className="gu-members-action"><Button disabled={busy||!!pending||!members.canMaintain} onClick={e=>open(e,m,'member')}>{m.status==='not_assigned'?'加入研究':'维护'}</Button></td></tr>)}</tbody></table></div>{!members.items.length&&<p>当前课题组暂无可维护的成员，可通过邀请添加。</p>}</>}</>}
   {busy&&tab!=='admissions'&&<p role="status">正在核对资料…</p>}{!dialog&&tab!=='admissions'&&<Button disabled={busy||!!pending} onClick={load}>刷新</Button>}
  </section>
  {quotaAccount&&<AccountTokenQuota account={quotaAccount} onClose={()=>setQuotaAccount(null)} returnFocus={trigger.current}/>}
  {dialog&&<ConfirmDialog
   title={deleting?'删除账号':account?'账号详情':'维护研究成员'}
   confirmLabel={deleting?(retryAllowed?'重试删除':'确认删除'):account?(account.canChangeStatus?(account.status==='active'?'停用账号':'恢复账号'):'仅查看'):'保存'}
   confirmDisabled={member&&member.status===draft.status&&member.roleKey===draft.roleKey|| (deleting?(!canSubmitDeletion(user,account)||!!pending&&!retryAllowed):!!pending||account?.canChangeStatus===false||account?.status==='active'&&!!account.disableBlockers?.length)}
   onConfirm={deleting&&pending?()=>recover(true):submit}
   onCancel={closeDialog} cancelLabel={deleting&&retryAllowed?'取消重试':'取消'}
   busy={busy} danger={deleting||!!account&&account.status==='active'} returnFocus={trigger.current}>
   <p>{(account??member).displayName} · {(account??member).email}</p>
   {account&&!deleting&&<>
    <p>账号角色 · {account.isTenantAdmin?'租户管理员':'科研人员'}</p>
    <p>科研身份 · {account.identityLevel==='L1'?'L1 本人已建立':account.identityLevel==='L0'?'L0 未建立':'待核对'}，由本人在个人资料中维护，不授予课题权限。</p>
    {account.id===user?.accountId&&<a href="/pages/p006/?section=research-identity">维护我的科研身份</a>}
    {isAdmin&&account.status==='active'&&!account.isTenantAdmin&&<fieldset className="gu-position">
     <legend>课题岗位</legend>
     {!assignable.length?<p>暂无可分派课题。请先核对该账号所属课题组。</p>:<>
      {assignable.length===1?<p>{selectedProject.groupName} · {selectedProject.name}</p>:<label>选择课题
       <select value={dialog.projectKey} disabled={busy||!!pending} onChange={e=>{setError('');setDialog({...dialog,projectKey:e.target.value});}}>
        <option value="">请选择课题</option>
        {assignable.map(s=><option key={projectKey(s)} value={projectKey(s)}>{s.groupName} · {s.name}</option>)}
       </select>
      </label>}
      <Button disabled={!selectedProject||busy||!!pending} onClick={()=>assignPosition(selectedProject)}>查看或分派岗位</Button>
     </>}
    </fieldset>}
   </>}
   {account?<><p>状态：{states[account.status]}</p>{(deleting||account.status==='active')&&account.disableBlockers?.length>0&&<div role="alert">{account.disableBlockers.map(message=><p key={message}>{message}</p>)}</div>}
    {deleting?<><p>删除后无法恢复。该账号将从账号列表移除，不能再登录，原邮箱不能重新注册。</p><p>历史科研数据与操作记录保留。{account.status==='active'&&'已有登录会话将失效，未使用额度按原规则退回。'}</p></>:account.canChangeStatus?<p>{account.status==='active'?'停用将使该账号无法登录，已有登录会话失效；未使用额度按原规则退回。':'恢复后需重新登录；不会恢复已撤销的成员关系或退回的额度。'}</p>:<p>当前账号不能在此停用。</p>}</>:<><p><strong>{dialog.project?.name??members?.project?.name}</strong> · {dialog.project?.groupName??members?.group?.name}</p>
    <p>当前岗位 · {member.status==='active'?roles[member.roleKey]:'未在岗'}。岗位仅在本课题有效，移出后失效。采集、分析和审核仍按已有权限核验。</p><label>研究角色<select aria-label="研究角色" value={draft.roleKey} disabled={busy||!!pending||draft.status==='disabled'} onChange={e=>setDraft(d=>({...d,roleKey:e.target.value}))}>{Object.entries(roles).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label><label>成员状态<select aria-label="成员状态" value={draft.status} disabled={busy||!!pending} onChange={e=>setDraft(d=>({...d,status:e.target.value,roleKey:e.target.value==='disabled'?member.roleKey:d.roleKey}))}><option value="active">有效</option><option value="disabled" disabled={member.status!=='active'}>移出当前研究</option></select></label><label>变更说明（选填）<input maxLength={500} value={draft.reason} disabled={busy||!!pending} onChange={e=>setDraft(d=>({...d,reason:e.target.value}))}/></label></>}
   {error&&<p role="alert">{error}</p>}{pending&&<><Button disabled={busy} onClick={()=>recover(false)}>核对上次操作</Button>{retryAllowed&&!deleting&&<Button disabled={busy} onClick={()=>recover(true)}>重试上次操作</Button>}</>}
  </ConfirmDialog>}
 </div></main>;
}
