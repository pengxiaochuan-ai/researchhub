const kinds=['screening','research_consent','data_use_consent'];
const sectionOf={screening:'screening',research_consent:'researchConsent',data_use_consent:'dataUse'};
const capabilityOf={screening:'canRecordScreening',research_consent:'canRecordResearchConsent',data_use_consent:'canRecordDataUseConsent'};
const valid=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const TTL=900000;
// A receipt may serialize the same instant with a different UTC offset or
// fractional precision. Never accept a local time or a changed instant.
function matchesRecordedField(key,expected,actual){
 if(expected===actual)return true;
 if(key!=='effectiveAt')return false;
 const stamp=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
 const validStamp=value=>typeof value==='string'&&stamp.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value.slice(0,10)).toISOString().slice(0,10)===value.slice(0,10);
 return validStamp(expected)&&validStamp(actual)&&Date.parse(expected)===Date.parse(actual);
}
const fieldNames={kind:'条目类型',decision:'决定',effectiveAt:'决定时间',evidence:'依据',reason:'原因',method:'筛选方式',signer:'签署主体',textVersion:'同意版本',scope:'用途范围'};
const stale=()=>Object.assign(Error('当前账号或页面已变化，请重新核对。'),{code:'ENROLLMENT_CHECK_STALE'});
const changed=()=>Object.assign(Error('参与记录、研究政策或当前条件已变化；请核对原记录，输入已保留。'),{code:'ENROLLMENT_CHECK_CHANGED',status:409});
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
export async function enrollmentRequestHash(value){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(canonical(value))));return [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');}
export const emptyEnrollmentCheck=()=>({date:'',signer:'',items:Object.fromEntries(kinds.map(k=>[k,{decision:'',date:'',signer:'',evidence:'',reason:''}]))});
// Date-only decisions share the study calendar, regardless of the operator's device zone.
export function enrollmentDecisionDate(day){
 if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return null;
 const calendar=new Date(day+'T00:00:00Z');
 if(!Number.isFinite(calendar.getTime())||calendar.toISOString().slice(0,10)!==day)return null;
 return new Date(day+'T00:00:00+08:00');
}
export function buildEnrollmentCheck(view,draft,now=Date.now()){
 const events=[];
 for(const kind of kinds){
  const row=draft.items[kind],touched=Object.values(row).some(value=>typeof value==='string'&&value.trim());
  if(!row.decision){if(touched)throw Error('请为已填写的条目选择决定。');continue;}
  if(view.events.some(e=>e.kind===kind))throw Error('该项已有记录，请从原单项路径核对或更正。');
  const section=view.policy?.sections?.[sectionOf[kind]],decision=row.decision,date=row.date||draft.date,signer=(row.signer||draft.signer).trim();
  if(!view.capabilities?.[capabilityOf[kind]]||!section||!(section.status==='not_applicable'?decision==='not_applicable':kind==='screening'?['passed','failed'].includes(decision):decision==='granted'))throw changed();
  const value=enrollmentDecisionDate(date);
  if(!value||value.getTime()>now||!row.evidence.trim()||row.evidence.length>5000)throw Error('请逐项填写有效决定日期和依据。');
  if(['failed','not_applicable'].includes(decision)&&(!row.reason.trim()||row.reason.length>5000))throw Error('请逐项填写原因。');
  if(decision==='granted'&&(!signer||signer.length>5000))throw Error('请填写同意条目的签署主体。');
  if(decision==='granted'&&!(kind==='research_consent'?section.rules?.textVersion:section.rules?.scope))throw changed();
  events.push({kind,decision,effectiveAt:value.toISOString(),evidence:row.evidence.trim(),...(row.reason.trim()?{reason:row.reason.trim()}:{}),...(kind==='screening'&&decision!=='not_applicable'?{method:'manual'}:{}),...(decision==='granted'?{signer,...(kind==='research_consent'?{textVersion:section.rules.textVersion}:{scope:section.rules.scope})}:{})});
 }
 if(!events.length)throw Error('请先选择并填写需要保存的核对条目。');return events;
}
export function createEnrollmentCheckSession({request,storage=globalThis.sessionStorage,key=()=>crypto.randomUUID(),hash=enrollmentRequestHash,now=Date.now,onChange=()=>{},scope,mayWrite=()=>true}){
 let context=null,binding=null,record=null,epoch=0,running=null,writing=null,checkedMissing=false,blockedRecovery=false,storageUnavailable=false;
 const expiries=new Map();
 const storageKey=c=>'researchhub:enrollment-check:v1:'+encodeURIComponent(JSON.stringify([c.accountId,c.authVersion,c.studyId,c.subjectId,c.url]));
 const root=()=>'/research-studies/'+encodeURIComponent(context.studyId)+'/subjects/'+encodeURIComponent(context.subjectId)+'/participation';
 const summary=()=>record?{kind:record.kind,createdAt:record.createdAt,expired:now()-record.createdAt>=TTL,storageUnavailable,index:record.index,total:record.items.length,items:record.items.map(i=>i.kind),pending:record.pending?{action:record.pending.action,requestKey:record.pending.requestKey,requestHash:record.pending.requestHash,kind:record.pending.kind}:null,completed:record.completed?{...record.completed}:null,canRetry:checkedMissing&&!!record.pending?.body}:null;
 const notify=()=>onChange(summary());
 function redact(value){let removed=false;for(const item of value.items){if(item.event){for(const name of Object.keys(item.event))delete item.event[name];delete item.event;removed=true;}}if(value.pending?.body){for(const name of Object.keys(value.pending.body))delete value.pending.body[name];delete value.pending.body;removed=true;}return removed;}
 function stopExpiry(name){const job=expiries.get(name);if(!job)return;clearTimeout(job.timer);for(const value of job.refs)redact(value);expiries.delete(name);}
 function expireJob(job){expiries.delete(job.name);clearTimeout(job.timer);for(const value of job.refs)redact(value);const active=binding===job.binding&&record?.createdAt===job.createdAt;if(active){redact(record);checkedMissing=false;}let saved;try{saved=JSON.parse(storage.getItem(job.name)??'null');if(saved?.createdAt===job.createdAt)storage.setItem(job.name,JSON.stringify(opaqueRecovery(saved)));}catch{try{storage.removeItem(job.name);}catch{}if(active)storageUnavailable=true;throw Error('待发内容已清除，但浏览器暂时无法保留恢复记录，请保持本页并先核对结果。');}finally{if(active)notify();}}
 function watchExpiry(value){const name=storageKey(context),existing=expiries.get(name);if(existing?.createdAt===value.createdAt){existing.refs.add(value);return;}if(existing)stopExpiry(name);const job={name,binding,createdAt:value.createdAt,refs:new Set([value]),timer:null};job.timer=setTimeout(()=>{try{expireJob(job);}catch{}},Math.max(0,value.createdAt+TTL-now()));job.timer?.unref?.();expiries.set(name,job);}
 function persist(){try{const name=storageKey(context);if(record){storage.setItem(name,JSON.stringify(record));storageUnavailable=false;watchExpiry(record);}else{storage.removeItem(name);stopExpiry(name);}}catch{if(record)throw Error('无法保留本次核对记录，请检查浏览器存储后重试。');}}
 function expire(){for(const job of [...expiries.values()])if(now()-job.createdAt>=TTL)expireJob(job);return summary();}
 function guard(){if(!context||!valid(context.accountId)||!Number.isSafeInteger(context.authVersion)||context.authVersion<0||!valid(context.studyId)||!valid(context.subjectId)||typeof context.url!=='string')throw stale();if(scope){const actual=scope();if(!actual||['accountId','authVersion','studyId','subjectId','url'].some(k=>actual[k]!==context[k]))throw stale();}}
 const keys=(value,allowed)=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>allowed.includes(k));
 function validEvent(event,kind){
  if(!keys(event,['kind','decision','effectiveAt','evidence','reason','method','signer','textVersion','scope'])||event.kind!==kind||!Object.values(event).every(v=>typeof v==='string'&&v.length<=5000)||!event.evidence?.trim()||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(event.effectiveAt)||!Number.isFinite(new Date(event.effectiveAt).getTime())||new Date(event.effectiveAt).toISOString()!==event.effectiveAt)return false;
  if(!(kind==='screening'?['passed','failed','not_applicable']:['granted','not_applicable']).includes(event.decision)||['failed','not_applicable'].includes(event.decision)&&!event.reason?.trim())return false;
  return kind==='screening'?event.decision==='not_applicable'||event.method==='manual':event.decision==='not_applicable'||!!event.signer?.trim()&&!!(kind==='research_consent'?event.textVersion?.trim():event.scope?.trim());
 }
 const stepValid=(p,body=false)=>keys(p,['action','requestKey','requestHash','kind',...(body?['body']:[])])&&['record','enroll'].includes(p.action)&&valid(p.requestKey)&&p.requestKey.length>=8&&digest(p.requestHash)&&(p.action==='enroll'?!Object.hasOwn(p,'kind'):kinds.includes(p.kind));
 function validRecord(r){
  if(!keys(r,['schema','kind','actorId','authVersion','studyId','subjectId','protocolId','policyId','policyHash','createdAt','items','index','lastEventId','pending','completed'])||r.schema!==1||r.actorId!==context.accountId||r.authVersion!==context.authVersion||r.studyId!==context.studyId||r.subjectId!==context.subjectId||!['records','enroll'].includes(r.kind)||!valid(r.protocolId)||!valid(r.policyId)||!digest(r.policyHash)||!Number.isFinite(r.createdAt)||r.createdAt>now()||!Number.isSafeInteger(r.index)||r.index<0||!Array.isArray(r.items)||r.items.length>3||r.index>r.items.length||(r.lastEventId!==null&&!valid(r.lastEventId))||(!r.pending&&!r.completed))return false;
  if(r.items.some((item,i)=>!keys(item,['kind','event'])||!kinds.includes(item.kind)||i&&kinds.indexOf(r.items[i-1].kind)>=kinds.indexOf(item.kind)||Object.hasOwn(item,'event')&&(i<r.index||!validEvent(item.event,item.kind))))return false;
  if(r.completed&&(!stepValid(r.completed)||r.completed.action!=='record'||r.index<1||r.completed.kind!==r.items[r.index-1]?.kind||!valid(r.lastEventId)))return false;
  if(r.kind==='enroll'&&(r.items.length||r.index||r.completed||r.pending?.action!=='enroll')||r.kind==='records'&&(!r.items.length||r.index>0&&!r.completed||r.index===0&&r.completed))return false;
  if(r.pending){const p=r.pending,b=p.body;if(!stepValid(p,true)||r.kind==='records'&&(p.action!=='record'||r.index>=r.items.length||p.kind!==r.items[r.index].kind)||p.requestKey===r.completed?.requestKey)return false;
   if(Object.hasOwn(p,'body')&&(!keys(b,['requestKey','expectedPolicyVersionId','expectedPolicyHash','expectedLastEventId',...(p.action==='record'?['event']:['centerId'])])||b.requestKey!==p.requestKey||b.expectedPolicyVersionId!==r.policyId||b.expectedPolicyHash!==r.policyHash||!Object.hasOwn(b,'expectedLastEventId')||b.expectedLastEventId!==r.lastEventId||p.action==='enroll'&&Object.hasOwn(b,'centerId')&&!valid(b.centerId)||p.action==='record'&&(!validEvent(b.event,p.kind)||JSON.stringify(canonical(b.event))!==JSON.stringify(canonical(r.items[r.index].event)))))return false;
  }
  return true;
 }
 function opaqueRecovery(r){
  const value={schema:Number.isSafeInteger(r?.schema)?r.schema:0,kind:['records','enroll'].includes(r?.kind)?r.kind:null};
  for(const name of ['actorId','studyId','subjectId','protocolId','policyId'])value[name]=valid(r?.[name])?r[name]:null;
  value.authVersion=Number.isSafeInteger(r?.authVersion)&&r.authVersion>=0?r.authVersion:null;value.policyHash=digest(r?.policyHash)?r.policyHash:null;value.createdAt=Number.isFinite(r?.createdAt)?r.createdAt:0;value.index=Number.isSafeInteger(r?.index)?r.index:0;value.lastEventId=valid(r?.lastEventId)?r.lastEventId:null;
  value.items=Array.isArray(r?.items)?r.items.slice(0,3).map(i=>({kind:kinds.includes(i?.kind)?i.kind:null})):[];
  for(const name of ['pending','completed']){const p=r?.[name];value[name]=p?{action:['record','enroll'].includes(p.action)?p.action:null,requestKey:valid(p.requestKey)?p.requestKey:null,requestHash:digest(p.requestHash)?p.requestHash:null,...(p.action==='record'?{kind:kinds.includes(p.kind)?p.kind:null}:{})}:null;}
  return value;
 }
 async function run(fn){guard();if(running)throw Error('本次核对正在进行，请稍候。');const token=Symbol(),version=epoch,bound=binding;running=token;const check=()=>{if(epoch!==version||bound!==binding||running!==token)throw stale();guard();};try{return await fn(check,token);}finally{if(running===token)running=null;if(writing===token)writing=null;}}
 function matches(view,r){return view?.subject?.id===r.subjectId&&view.protocol?.id===r.protocolId&&view.policy?.id===r.policyId&&view.policy.contentHash===r.policyHash&&Array.isArray(view.events)&&((view.events.at(-1)?.id??null)===r.lastEventId);}
 function verify(result,r,p){
  const proof=result?.receipt;
  if(proof?.proofVersion!==1||!valid(proof.id)||proof.requestKey!==p.requestKey||proof.requestHash!==p.requestHash||proof.actorId!==r.actorId||proof.authVersion!==r.authVersion||proof.studyId!==r.studyId||proof.subjectId!==r.subjectId||proof.targetId!==r.subjectId||proof.action!=='participation.'+p.action||proof.protocolId!==r.protocolId||proof.policyVersionId!==r.policyId||proof.policyHash!==r.policyHash||result.studyId!==r.studyId||result.subject?.id!==r.subjectId||result.protocol?.id!==r.protocolId||result.policy?.id!==r.policyId||result.policy.contentHash!==r.policyHash)throw Object.assign(Error('原操作证据尚不能核定，请继续核对。'),{unknown:true});
  if(p.action==='record'){
   const native=result.event,facts=result.events?.filter(e=>e.id===proof.eventId)??[];
   if(!valid(proof.eventId)||!Number.isSafeInteger(proof.eventSequence)||proof.eventSequence<1||proof.eventKind!==p.kind||native?.id!==proof.eventId||native.sequence!==proof.eventSequence||native.protocolVersionId!==r.protocolId||native.policyVersionId!==r.policyId||native.policyHash!==r.policyHash||facts.length!==1||facts[0].kind!==p.kind||facts[0].sequence!==proof.eventSequence||facts[0].recordedBy!==r.actorId)throw Object.assign(Error('原记录的修订或记录人暂时无法核对，请核对上次记录结果，勿重复提交。'),{unknown:true});
   if(p.body?.event){
    const mismatch=Object.entries(p.body.event).find(([key,value])=>!matchesRecordedField(key,value,facts[0][key]));
    if(mismatch)throw Object.assign(Error('回执中的'+(fieldNames[mismatch[0]]||'字段')+'与原提交不一致。请核对上次记录结果，勿重复提交。'),{unknown:true});
   }
  }else if(!valid(result.enrollment?.id)||result.enrollment.subjectId!==r.subjectId||result.enrollment.protocolVersionId!==r.protocolId||result.enrollment.status!=='enrolled')throw Object.assign(Error('原入组事实尚不能核定，请继续核对。'),{unknown:true});
 }
 function accept(value,r,p){verify(value,r,p);checkedMissing=false;if(p.action==='enroll'){record=null;persist();notify();return {phase:'enrolled',result:value};}const item=r.items[r.index];if(item?.event){for(const name of Object.keys(item.event))delete item.event[name];delete item.event;}record={...r,index:r.index+1,lastEventId:value.receipt.eventId,pending:null,completed:{action:p.action,kind:p.kind,requestKey:p.requestKey,requestHash:p.requestHash}};persist();notify();return {phase:'saved',result:value};}
 async function prepare(action,check,centerId){expire();if(action==='record'&&!record.items[record.index]?.event)throw Error('本次待发内容已过期，请核对原结果后重新填写剩余条目。');const p={action,requestKey:key(),...(action==='record'?{kind:record.items[record.index].kind}:{})},body={requestKey:p.requestKey,expectedPolicyVersionId:record.policyId,expectedPolicyHash:record.policyHash,expectedLastEventId:record.lastEventId,...(action==='record'?{event:record.items[record.index].event}:centerId?{centerId}:{})};p.requestHash=await hash(body);check();if(now()-record.createdAt>=TTL){expire();throw Error('本次待发正文已过期，请重新填写。');}p.body=body;const old=record;record={...record,pending:p};try{persist();}catch(e){record=old;throw e;}checkedMissing=false;notify();}
 async function dispatch(check,token,priorUnknown=false){expire();const r=record,p=r.pending;if(!validRecord(r))throw Error('原恢复记录无法核对，请保留原结果并联系管理员。');if(!p?.body)throw Error('原请求正文已过期，只能核对原结果，不能重试提交。');const body=p.body,requestKey=p.requestKey,requestHash=p.requestHash,serialized=JSON.stringify(canonical(body)),actualHash=await hash(body);
  const recheck=()=>{check();expire();check();if(now()-r.createdAt>=TTL||!p.body)throw Error('原请求正文已过期，只能核对原结果，不能重试提交。');if(record!==r||r.pending!==p||p.body!==body||p.requestKey!==requestKey||p.requestHash!==requestHash||body.requestKey!==requestKey||actualHash!==requestHash||JSON.stringify(canonical(body))!==serialized||!validRecord(r))throw stale();};
  recheck();if(!mayWrite()){if(!priorUnknown){record=r.completed?{...r,pending:null}:null;persist();notify();}throw Error('请先处理当前修改，再继续核对记录。');}writing=token;notify();recheck();let positive=false;
  try{const result=await request(root()+(p.action==='record'?'/events':'/enroll'),{method:'POST',body});check();verify(result,r,p);positive=true;return accept(result,r,p);}catch(e){check();if(positive)throw e;if(priorUnknown||e.unknown){checkedMissing=false;notify();throw Object.assign(Error(e.message||'原结果尚未确认，请先核对。'),{status:e.status,code:e.code,unknown:true,cause:e});}record=r.completed?{...r,pending:null}:null;persist();notify();throw e;}finally{if(writing===token)writing=null;}}
 async function proofRead(check,p){expire();if(p.body&&await hash(p.body)!==p.requestHash)throw stale();check();try{const value=await request(root()+'/receipts/'+encodeURIComponent(p.requestKey)+'?'+new URLSearchParams({action:p.action,requestHash:p.requestHash}));check();verify(value,record,p);return {found:true,result:value};}catch(e){check();if(e.status===404){checkedMissing=!!record.pending?.body;notify();return {found:false};}throw Object.assign(Error(e.message||'原结果尚未确认，请继续核对。'),{status:e.status,unknown:true});}}
 async function next(check,token,prove=true){if(!record||record.pending||!record.completed)throw Error('请先核定上一步结果。');if(prove){const original=await proofRead(check,record.completed);if(!original.found)return original;if(original.result.receipt.eventId!==record.lastEventId)throw changed();persist();}let result;
  while(record){expire();const r=record,latest=await request(root());check();if(!matches(latest,r)||latest.enrollment||latest.protocol.status!=='executing')throw changed();if(r.index===r.items.length){record=null;persist();notify();return {phase:'savedAll',view:latest,result};}if(!r.items[r.index].event){record=null;persist();notify();return {phase:'needsInput',view:latest};}const item=r.items[r.index];if(latest.events.some(e=>e.kind===item.kind)||latest.capabilities?.[capabilityOf[item.kind]]!==true)throw changed();if(!mayWrite())return {phase:'paused',view:latest};await prepare('record',check);result=(await dispatch(check,token)).result;check();}
 }
 function begin(view,kind,events){if(blockedRecovery)throw Error('原恢复记录无法核对，请联系管理员，暂勿重新提交。');if(record)throw Error('请先核对上次结果或继续剩余记录。');if(view?.subject?.id!==context.subjectId||view.enrollment||view.protocol?.status!=='executing'||!valid(view.protocol.id)||!valid(view.policy?.id)||!digest(view.policy.contentHash))throw changed();if(!mayWrite())throw Error('请先处理当前修改。');if(kind==='records'&&(!Array.isArray(events)||!events.length||events.length>3||events.some((e,i)=>!kinds.includes(e.kind)||!validEvent(e,e.kind)||i>0&&kinds.indexOf(events[i-1].kind)>=kinds.indexOf(e.kind)||events.slice(0,i).some(p=>p.kind===e.kind)||view.events.some(p=>p.kind===e.kind)||view.capabilities?.[capabilityOf[e.kind]]!==true)))throw Error('已有记录或当前条件已变化，请核对后使用原单项路径。');if(kind==='enroll'&&(!view.eligibility?.ready||view.capabilities?.canEnroll!==true))throw changed();record={schema:1,kind,actorId:context.accountId,authVersion:context.authVersion,studyId:context.studyId,subjectId:context.subjectId,protocolId:view.protocol.id,policyId:view.policy.id,policyHash:view.policy.contentHash,createdAt:now(),items:(events??[]).map(event=>({kind:event.kind,event})),index:0,lastEventId:view.events.at(-1)?.id??null,pending:null,completed:null};}
 return {
  setContext(value){const next=value?JSON.stringify([value.accountId,value.authVersion,value.studyId,value.subjectId,value.url]):null;if(next===binding)return;epoch++;running=null;writing=null;record=null;checkedMissing=false;blockedRecovery=false;context=value?{...value}:null;binding=next;if(!context)return;guard();let saved,raw;try{raw=storage.getItem(storageKey(context));saved=JSON.parse(raw??'null');}catch{if(raw){blockedRecovery=true;try{storage.setItem(storageKey(context),JSON.stringify({schema:0}));}catch{try{storage.removeItem(storageKey(context));}catch{}}}}if(saved){if(!validRecord(saved)){const opaque=opaqueRecovery(saved);record=validRecord(opaque)?opaque:null;blockedRecovery=!record;try{storage.setItem(storageKey(context),JSON.stringify(opaque));}catch{try{storage.removeItem(storageKey(context));}catch{}blockedRecovery=true;}if(record)watchExpiry(record);notify();throw Error('原恢复内容无法核对，已清除待发正文；请先核对原结果，暂勿重新提交。');}record=saved;watchExpiry(record);expire();}if(blockedRecovery)throw Error('原恢复记录无法核对，请联系管理员。');notify();},
  invalidate(){epoch++;running=null;writing=null;},expire,summary,checkpoint:()=>{expire();return record?structuredClone(record):null;},inFlight:()=>!!writing,
  startRecords:(view,events)=>run(async(check,token)=>{begin(view,'records',events);try{await prepare('record',check);}catch(e){record=null;notify();throw e;}await dispatch(check,token);check();return next(check,token,false);}),
  enroll:(view,centerId)=>run(async(check,token)=>{
   const options=view?.centerOptions;
   if((options?.required||centerId!==undefined)&&(!valid(centerId)||!options?.items?.some(item=>item.id===centerId)))throw Error('请选择可办理入组的研究中心。');
   begin(view,'enroll');try{await prepare('enroll',check,centerId);}catch(e){record=null;notify();throw e;}return dispatch(check,token);}),
  recover:()=>run(async check=>{if(!record)return null;const r=record,p=r.pending??r.completed,value=await proofRead(check,p);if(!value.found)return value;return r.pending?accept(value.result,r,p):{phase:'saved',result:value.result};}),
  continueRecords:()=>run((check,token)=>next(check,token,true)),
  finishKnown:()=>run(async check=>{if(!record?.completed||record.pending)throw Error('请先核定原操作结果。');const value=await proofRead(check,record.completed);if(!value.found)return value;if(value.result.receipt.eventId!==record.lastEventId)throw changed();record=null;persist();notify();return {phase:'released'};}),
  retryOriginal:()=>run(async(check,token)=>{expire();if(!record?.pending?.body)throw Error('原请求正文已过期，只能核对原结果。');if(!checkedMissing)throw Error('请先核对上次结果，再明确按原请求重试。');checkedMissing=false;const result=await dispatch(check,token,true);check();return result;}),
 };
}
