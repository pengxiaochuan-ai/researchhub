import React,{useEffect,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import {getPlatformUser} from '../../src/platform-user.js';
import {createResearchProjectsClient} from '../../src/research-projects-session.js';
import {buildEnrollmentCheck,createEnrollmentCheckSession,emptyEnrollmentCheck} from '../../src/enrollment-check-session.js';
const names={screening:'筛选',research_consent:'研究参与同意',data_use_consent:'数据使用同意'};
const sections={screening:'screening',research_consent:'researchConsent',data_use_consent:'dataUse'};
const capabilities={screening:'canRecordScreening',research_consent:'canRecordResearchConsent',data_use_consent:'canRecordDataUseConsent'};
const decisions={passed:'合格',failed:'不合格',granted:'已同意',withdrawn:'已撤回',not_applicable:'不适用'};
export default function EnrollmentCheck({studyId,subjectId,identity,view,enabled,accessDenied=false,blocked=false,onState,onChanged,onAccessLost}){
 const [draft,setDraft]=useState(emptyEnrollmentCheck),[marker,setMarker]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [operation,setOperation]=useState('');
 const [staleKnown,setStaleKnown]=useState(false),[confirmedEnrollment,setConfirmedEnrollment]=useState(false),[selectedCenter,setSelectedCenter]=useState('');
 const latest=useRef(null),form=useRef(draft),edit=useRef(0),submitted=useRef(0),token=useRef(null),session=useRef(null),client=useRef(null),callbacks=useRef(null);
 latest.current={studyId,subjectId,identity,view,enabled,accessDenied,blocked};callbacks.current={onState,onChanged,onAccessLost};
 function currentScope(){const p=latest.current,u=getPlatformUser();if(p.accessDenied||!u.authenticated||u.id!==p.identity?.accountId||u.authVersion!==p.identity?.authVersion)return null;return {accountId:u.id,authVersion:u.authVersion,studyId:p.studyId,subjectId:p.subjectId,url:location.pathname+location.search};}
 function reset(){form.current=emptyEnrollmentCheck();setDraft(form.current);}
 if(!client.current)client.current=createResearchProjectsClient({onAccessLost:e=>{if(e.status===404)return;session.current?.setContext(null);token.current=null;setBusy(false);reset();callbacks.current.onAccessLost?.(e);}});
 if(!session.current)session.current=createEnrollmentCheckSession({request:(...args)=>client.current.request(...args),scope:currentScope,mayWrite:()=>latest.current.enabled&&!!currentScope()&&!latest.current.blocked&&edit.current===submitted.current,onChange:summary=>{setMarker(summary);if(summary?.expired&&edit.current===submitted.current)reset();if(summary?.storageUnavailable)setError('待发内容已清除，但浏览器无法保留恢复记录。请保持本页，先核对结果，暂勿再次操作。');}});
 const url=location.pathname+location.search,binding=JSON.stringify([identity?.accountId,identity?.authVersion,studyId,subjectId,url]);
 useEffect(()=>{token.current=null;setBusy(false);setStaleKnown(false);setConfirmedEnrollment(false);setSelectedCenter('');edit.current++;submitted.current=edit.current;reset();setError('');setNotice('');try{session.current.setContext(currentScope());}catch(e){setError(e.message);}setMarker(session.current.summary());return()=>{token.current=null;session.current.setContext(null);client.current.invalidate();};},[binding,accessDenied]);
 useEffect(()=>{if(!marker||marker.expired)return;const timer=setTimeout(()=>{try{session.current.expire();}catch(e){setError(e.message);}},Math.max(0,marker.createdAt+900000-Date.now()));return()=>clearTimeout(timer);},[marker?.createdAt,marker?.expired,binding]);
 const dirty=Object.values(draft.items).some(row=>Object.values(row).some(Boolean))||!!draft.date||!!draft.signer;
 useEffect(()=>{callbacks.current.onState?.({busy,inFlight:session.current.inFlight(),pending:!!marker?.pending,hasIntent:!!marker,dirty:dirty||!!marker&&(!marker.expired&&marker.index<marker.total||!!marker.pending)});},[busy,marker,dirty]);
 function update(kind,key,value){edit.current++;const next=kind?{...form.current,items:{...form.current.items,[kind]:{...form.current.items[kind],[key]:value}}}:{...form.current,[key]:value};form.current=next;setDraft(next);}
 function clearExisting(kind){edit.current++;const next={...form.current,items:{...form.current.items,[kind]:emptyEnrollmentCheck().items[kind]}};form.current=next;setDraft(next);}
 async function perform(action){if(token.current||!latest.current.enabled||!currentScope())return;const scope=currentScope(),mine=Symbol(),startEdit=edit.current;token.current=mine;setOperation(action);setBusy(true);setError('');setNotice('');if(['save','enroll'].includes(action))submitted.current=startEdit;
  let result;
  try{result=action==='save'?await session.current.startRecords(latest.current.view,buildEnrollmentCheck(latest.current.view,form.current)):action==='enroll'?await session.current.enroll(latest.current.view,selectedCenterId||undefined):action==='recover'?await session.current.recover():action==='retry'?await session.current.retryOriginal():action==='finish'?await session.current.finishKnown():await session.current.continueRecords();if(token.current!==mine||JSON.stringify(currentScope())!==JSON.stringify(scope))return;
   if(result?.found===false)setError('暂未查到原结果，请继续核对；尚不能认定未执行。');
   else if(result?.phase==='enrolled'){setConfirmedEnrollment(true);if(edit.current===startEdit)reset();}
   else if(result?.phase==='savedAll'){if(edit.current===startEdit)reset();setNotice(result.view?.eligibility?.ready?'核对记录已保存，请确认入组。':'核对记录已保存。');}
   else if(result?.phase==='needsInput'){if(edit.current===startEdit)reset();setNotice('已核对原记录；待发内容已过期，请重新填写仍缺的条目。');}
   else if(result?.phase==='released'){setStaleKnown(false);setNotice('已保存的记录保留；请核对当前事实，明确清除已记录项的待保存输入后再继续。');}
   else setNotice('本条记录已核定；请明确继续保存剩余记录。');
  }catch(e){if(token.current===mine&&e.code!=='ENROLLMENT_CHECK_STALE'){const point=session.current.summary();setStaleKnown(e.status===409&&!!point?.completed&&!point.pending);setError(e.message||'暂时无法完成，请先核对原结果。');}}
  finally{
   if(token.current===mine){
    token.current=null;setBusy(false);setMarker(session.current.summary());
    if(JSON.stringify(currentScope())===JSON.stringify(scope))callbacks.current.onChanged?.(result);
   }
  }
 }
 if(!enabled)return marker?<p>当前条件暂不可核对，请恢复当前账号权限后继续。</p>:null;
 const centerOptions=view?.centerOptions, centers=centerOptions?.items??[];
 const selectedCenterId=centerOptions?.required?(centers.length===1?centers[0].id:centers.some(center=>center.id===selectedCenter)?selectedCenter:''):'';
 const locked=busy||blocked||!!marker,missing=Object.keys(names).some(kind=>!view?.events?.some(e=>e.kind===kind));
 return <section className="enrollment-check" aria-label="入组核对">{error&&<p role="alert" className="ep-error">{error}</p>}{notice&&<p role="status">{notice}</p>}{busy&&<p role="status">{operation==='recover'||operation==='finish'?'正在核对原结果…':operation==='enroll'||marker?.pending?.action==='enroll'?'正在办理入组…':'正在保存核对记录…'}</p>}
 {!busy&&marker&&<div className="enrollment-check-progress"><p>{marker.pending?'上次'+(marker.pending.action==='enroll'?'入组':names[marker.pending.kind])+'结果待核对。':'已保存 '+marker.index+' / '+marker.total+' 项核对记录。'}{marker.kind==='records'&&marker.items?.length>0&&<>{marker.index>0&&' 已核实保存：'+marker.items.slice(0,marker.index).map(k=>names[k]).join('、')+'。'}{marker.items.length>marker.index+(marker.pending?1:0)&&' 尚未保存：'+marker.items.slice(marker.index+(marker.pending?1:0)).map(k=>names[k]).join('、')+'。'}</>}{marker.expired?'待发内容已过期，核定原结果后请重新填写剩余条目。':''}</p><div className="ep-actions">{marker.pending?<Button primary disabled={busy} onClick={()=>void perform('recover')}>{marker.pending.action==='enroll'?'核对上次入组结果':'核对上次记录结果'}</Button>:<Button primary disabled={busy||blocked} onClick={()=>void perform('continue')}>继续保存剩余记录</Button>}{staleKnown&&!marker.pending&&<Button disabled={busy} onClick={()=>void perform('finish')}>结束本次核对并查看现有记录</Button>}{marker.canRetry&&<Button disabled={busy||blocked} onClick={()=>void perform('retry')}>按原请求重试</Button>}</div></div>}{!view?.enrollment&&!confirmedEnrollment&&<><h3>入组核对</h3>{missing&&<fieldset disabled={locked}><legend>共同信息</legend><div className="enrollment-check-common"><label className="ep-label">共同决定日期<input aria-label="共同决定日期" type="date" value={draft.date} onChange={e=>update(null,'date',e.target.value)}/></label><label className="ep-label">共同签署主体<input aria-label="共同签署主体" value={draft.signer} onChange={e=>update(null,'signer',e.target.value)}/></label></div><p>日期和签署主体仅用于您明确选择的条目；依据须逐项填写。</p></fieldset>}<div className="enrollment-check-items">{Object.entries(names).map(([kind,name])=>{const existing=view?.events?.filter(e=>e.kind===kind).at(-1),section=view?.policy?.sections?.[sections[kind]],row=draft.items[kind];return <section key={kind} className="enrollment-check-item"><h4>{name}</h4>{existing?<><p>已记录：{decisions[existing.decision]||'请核对原记录'}。需要更正时使用原单项记录。</p>{!marker&&Object.values(row).some(Boolean)&&<><p>本项仍保留之前填写的内容，请先核对现有记录。</p><Button disabled={busy||!!marker} onClick={()=>clearExisting(kind)}>{'清除'+name+'的待保存输入'}</Button></>}</>:<>{kind==='screening'&&view?.capabilities?.canRecordScreening!==true&&<p>当前筛选方式暂不支持人工记录；请核对批准政策。</p>}<fieldset disabled={locked||view?.capabilities?.[capabilities[kind]]!==true}><label className="ep-label">决定<select aria-label={name+'决定'} value={row.decision} onChange={e=>update(kind,'decision',e.target.value)}><option value="">请选择</option>{section?.status==='not_applicable'?<option value="not_applicable">不适用</option>:kind==='screening'?<><option value="passed">合格</option><option value="failed">不合格</option></>:<option value="granted">已同意</option>}</select></label>{kind==='research_consent'&&<p>同意文本版本：{section?.rules?.textVersion||'尚不可用'}</p>}{kind==='data_use_consent'&&<p>数据用途范围：{section?.rules?.scope||'尚不可用'}</p>}<label className="ep-label">依据<textarea aria-label={name+'依据'} value={row.evidence} onChange={e=>update(kind,'evidence',e.target.value)}/></label>{['failed','not_applicable'].includes(row.decision)&&<label className="ep-label">原因<textarea aria-label={name+'原因'} value={row.reason} onChange={e=>update(kind,'reason',e.target.value)}/></label>}<details><summary>本项使用不同日期{kind!=='screening'?'或签署主体':''}</summary><label className="ep-label">本项决定日期<input aria-label={name+'单独日期'} type="date" value={row.date} onChange={e=>update(kind,'date',e.target.value)}/></label>{kind!=='screening'&&<label className="ep-label">本项签署主体<input aria-label={name+'单独签署主体'} value={row.signer} onChange={e=>update(kind,'signer',e.target.value)}/></label>}</details></fieldset></>}</section>;})}</div>
 {view?.eligibility?.ready&&view.capabilities?.canEnroll&&centerOptions?.required&&(
  centers.length===0?<p role="status">当前账号没有可选的入组中心，请联系课题负责人。</p>:
  centers.length===1?<p>入组中心：{centers[0].name}（{centers[0].code}）</p>:
  <label className="ep-label">入组中心
   <select aria-label="入组中心" value={selectedCenterId} disabled={locked} onChange={event=>setSelectedCenter(event.target.value)}>
    <option value="">请选择入组中心</option>
    {centers.map(center=><option key={center.id} value={center.id}>{center.name}（{center.code}）</option>)}
   </select>
  </label>
 )}
 <div className="ep-actions">{missing&&<Button primary={!view?.eligibility?.ready} disabled={locked} onClick={()=>void perform('save')}>保存核对记录</Button>}{view?.eligibility?.ready&&view.capabilities?.canEnroll&&<Button primary disabled={locked||dirty||centerOptions?.required&&!selectedCenterId} onClick={()=>void perform('enroll')}>确认入组</Button>}</div></>}</section>;
}
