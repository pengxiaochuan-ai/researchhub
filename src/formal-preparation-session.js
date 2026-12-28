import {createResearchProjectsClient} from './research-projects-session.js';
const valid=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
const fail=()=>{throw Error('研究方案链接无效，请从研究概览重新进入。');};
export const isFormalRoute=(page,search='')=>['s02','s07','s11'].includes(page)&&new URLSearchParams(search).has('formalPreparation');
export function readFormalRoute(page,search=''){
 const p=new URLSearchParams(search),allowed=new Set(['formalPreparation','studyId','protocolId',...(page==='s07'?['governanceModule','governancePage','reviewTab']:[])]);
 if(!isFormalRoute(page,search)||p.get('formalPreparation')!=='1'||[...p.keys()].some(k=>!allowed.has(k)||p.getAll(k).length!==1)||!valid(p.get('studyId'))||(p.has('protocolId')&&!valid(p.get('protocolId')))||(page==='s07'&&!p.has('protocolId')))fail();
 const hasReturn=p.has('governanceModule')||p.has('governancePage');
 if(hasReturn&&(!['all','ethics','data','quality','access','centers','audit','system'].includes(p.get('governanceModule'))||!/^[1-9]\d{0,3}$/.test(p.get('governancePage')??'')))fail();
 if(p.has('reviewTab')&&(hasReturn||!['pending','processed'].includes(p.get('reviewTab'))))fail();
 return {studyId:p.get('studyId'),protocolId:p.get('protocolId'),...(hasReturn?{governance:{module:p.get('governanceModule'),page:Number(p.get('governancePage'))}}:{}),...(p.has('reviewTab')?{reviewList:{tab:p.get('reviewTab')}}:{})};
}
export function formalUrl(page,studyId,protocolId){if(!['s02','s07','s11'].includes(page)||!valid(studyId)||(protocolId!=null&&!valid(protocolId))||(page==='s07'&&!protocolId))fail();return '/pages/'+page+'/?'+new URLSearchParams({formalPreparation:'1',studyId,...(protocolId?{protocolId}:{})});}
export function formalBackHref(route){return route.reviewList?'/pages/g01/?'+new URLSearchParams({reviewTab:route.reviewList.tab}):route.governance?'/pages/g02/?'+new URLSearchParams({governanceModule:route.governance.module,governancePage:String(route.governance.page)}):'/pages/s01/?'+new URLSearchParams({researchStudy:'1',studyId:route.studyId});}
export function formalHeader(config,page,search){
 if(!isFormalRoute(page,search))return config;let route;
 try{route=readFormalRoute(page,search);}catch{return {...config,title:'研究方案',description:'',meta:'',actions:[],nav:undefined,crumbs:[['我的工作台','p01'],['研究方案']]};}
 const title=page==='s11'?'研究执行准备':page==='s02'?'研究方案':'方案详情';
 const crumbs=route.reviewList?[['管理与治理','g01',{reviewTab:route.reviewList.tab}],[title]]:route.governance?[['管理与治理','g02',{governanceModule:route.governance.module,governancePage:String(route.governance.page)}],[title]]:[['我的工作台','p01'],['我的课题','q02',{researchProjects:'1'}],['研究概览','s01',{researchStudy:'1',studyId:route.studyId}],[title]];
 return {...config,title,description:'查看并准备当前研究的方案与采集配置。',meta:'',actions:[],nav:undefined,crumbs};
}
export const createFormalClient=options=>createResearchProjectsClient(options);
export function nullableInteger(value){if(value==='')return null;const n=Number(value);if(!Number.isSafeInteger(n))throw Error('请输入整数。');return n;}
export function makeFormalMutation(request,key=()=>crypto.randomUUID(),onPending=()=>{}){
 let pending=null;
 async function execute(){const current=pending;try{const value=await request(current.path,{method:current.method,body:current.body});if(pending===current){pending=null;onPending(null);}return value;}catch(error){if(!error.unknown&&pending===current){pending=null;onPending(null);}throw error;}}
 return {pending:()=>pending,clear:()=>{pending=null;onPending(null);},restore(value){if(pending||!value||!['POST','PUT'].includes(value.method)||typeof value.path!=='string'||typeof value.body?.requestKey!=='string')throw Error('无法恢复保存请求。');pending=structuredClone(value);},submit(path,method,body){if(pending)throw Error('请先核对上次保存结果。');pending={path,method,body:{...structuredClone(body),requestKey:key()}};try{onPending(pending);}catch(error){pending=null;throw error;}return execute();},retry(){if(!pending)throw Error('没有待核对的保存。');return execute();}};
}
export function newProtocolDraft(configuration,route){
 const draft={title:'',purpose:'',primaryOutcomes:[],secondaryOutcomes:[],methodsSummary:'',populationSummary:'',statisticsSummary:'',visitPlans:[]};
 if(!valid(route?.studyId)||route.protocolId||configuration?.study?.id!==route.studyId||
    configuration.capabilities?.canConfigure!==true||configuration.protocols?.length!==0)return draft;
 const defaults=configuration.projectDefaults;
 for(const key of ['title','purpose','methodsSummary','populationSummary']){
  if(typeof defaults?.[key]==='string')draft[key]=defaults[key];
 }
 return draft;
}
export function protocolLengthIssue(draft){
 for(const [key,label,limit] of [['title','方案名称',200],['purpose','研究目的',20000],['methodsSummary','研究方法',20000],['populationSummary','研究人群',20000],['statisticsSummary','统计计划',20000]]){
  if(draft?.[key]?.length>limit)return label+'超过 '+limit+' 字，请精简后保存。';
 }
 return '';
}
const priority=['draft','executing','pending_review','approved'];
export function selectFormalProtocol(protocols=[],protocolId,{pinnedId,newDraft=false}={}){
 const id=protocolId||pinnedId;
 if(id){
  const protocol=protocols.find(p=>p.id===id)??null;
  return {protocol,missing:!protocol};
 }
 if(newDraft)return {protocol:null,missing:false};
 const rank=p=>priority.indexOf(p.status)<0?priority.length:priority.indexOf(p.status);
 const protocol=protocols.reduce((best,p)=>{
  if(!best||rank(p)<rank(best)||rank(p)===rank(best)&&p.versionNumber>best.versionNumber)return p;
  return best;
 },null);
 return {protocol,missing:false};
}
export function formalStatusHint(protocol,canConfigure=true){
 if(!canConfigure&&(!protocol||protocol.status==='draft'))return protocol?'当前草稿仅供查阅。':'当前没有可查看的研究方案。';
 if(!protocol)return '新建草稿。保存后可继续配置访视和采集要求。';
 const hint={
  draft:'保存后可继续完善，批准与启动另行办理。',
  executing:'当前版本正在执行，配置只读。调整安排请另建草稿并重新审核。',
  pending_review:'当前版本待审核，配置只读。请在下方核对审核进度。',
  approved:'当前版本已批准，配置只读。请在下方核对启用条件。',
  superseded:'当前版本已被替代，仅供查阅。',
  archived:'当前版本已归档，仅供查阅。'
 };
 return '方案 v'+protocol.versionNumber+' · '+(hint[protocol.status]??'当前版本仅供查阅。');
}
export function formalPendingTarget(value,route,protocols){
 if(!value||!route)return null;
 if(value.method==='POST'&&validFormalPending(value,route.studyId,null,route.protocolId))
  return {newDraft:true};
 const target=protocols.find(p=>(!route.protocolId||route.protocolId===p.id)&&validFormalPending(value,route.studyId,p.id,route.protocolId));
 return target?{pinnedId:target.id}:null;
}
export function formalExpectedRevision(draft,protocol){return draft?.id===protocol?.id?draft?.revision:undefined;}
export function validFormalPending(value,studyId,protocolId,routeProtocolId=null){
 if(!valid(studyId)||!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['path','method','body'].includes(k)))return false;
 const root='/research-studies/'+encodeURIComponent(studyId)+'/protocols',isCreate=!routeProtocolId&&value.method==='POST'&&value.path===root,isUpdate=valid(protocolId)&&(!routeProtocolId||routeProtocolId===protocolId)&&value.method==='PUT'&&value.path===root+'/'+encodeURIComponent(protocolId)+'/configuration';if(!isCreate&&!isUpdate)return false;
 const b=value.body,allowed=['requestKey','title','purpose','primaryOutcomes','secondaryOutcomes','methodsSummary','populationSummary','statisticsSummary','visitPlans',...(isUpdate?['expectedRevision']:[])];
 if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!allowed.includes(k))||!valid(b.requestKey)||typeof b.title!=='string'||typeof b.purpose!=='string'||!['methodsSummary','populationSummary','statisticsSummary'].every(k=>b[k]===null||typeof b[k]==='string')||isUpdate&&(typeof b.expectedRevision!=='string'||!b.expectedRevision)||!['primaryOutcomes','secondaryOutcomes','visitPlans'].every(k=>Array.isArray(b[k])))return false;
 if(![...b.primaryOutcomes,...b.secondaryOutcomes].every(x=>x&&typeof x==='object'&&(x.formVersionId!==undefined?Object.keys(x).length===3&&valid(x.formVersionId)&&valid(x.scoreKey)&&typeof x.timepointCode==='string'&&x.timepointCode.length>0&&x.timepointCode.length<=200:Object.keys(x).every(k=>['outcomeDefinitionId','versionNumber'].includes(k))&&valid(x.outcomeDefinitionId)&&Number.isSafeInteger(x.versionNumber))))return false;
 return b.visitPlans.every(v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>['id','code','name','sequence','anchor','anchorEventKey','targetDayOffset','windowBeforeDays','windowAfterDays','required','allowRepeat','requirements'].includes(k))&&(!v.id||isUpdate&&valid(v.id))&&typeof v.code==='string'&&typeof v.name==='string'&&Array.isArray(v.requirements)&&v.requirements.every(r=>r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).every(k=>['id','kind','code','name','required','config'].includes(k))&&(!r.id||isUpdate&&valid(r.id))&&typeof r.kind==='string'&&typeof r.code==='string'&&typeof r.name==='string'&&r.config&&typeof r.config==='object'&&!Array.isArray(r.config)));
}
export function describeOutcomeMapping(outcome,forms=[],scales=[],visits=[]){
 const sourceKey=outcome?.dataFieldKey||outcome?.scoreKey||null,visitKey=outcome?.timepointCode||null;
 const matchingVisits=visitKey?visits.filter(v=>v.code===visitKey):visits;
 const visit=visitKey?(matchingVisits.length===1&&matchingVisits[0].name&&matchingVisits[0].name!==visitKey?matchingVisits[0].name:'访视已指定'):null;
 const ids=new Set(matchingVisits.flatMap(v=>(v.requirements??[]).filter(r=>r.kind==='form_response').map(r=>r.config?.formVersionId)));
 const candidates=outcome?.scoreKey?scales.filter(s=>s.id===outcome.scaleVersionId):forms.filter(f=>ids.has(f.id));
 const labels=new Set(candidates.flatMap(x=>Array.isArray(x.schema?.fields)?x.schema.fields:[]).filter(f=>f.key===sourceKey&&typeof f.label==='string'&&f.label.trim()&&f.label!==sourceKey).map(f=>f.label.trim()));
 const source=!sourceKey?'来源待确认':labels.size===1?[...labels][0]:'采集字段已指定';
 return {source,visit,sourceKey,visitKey};
}
