import {editablePlanContent} from '../../scripts/research-plan-contract.mjs';
import {normalizePreparationConfig} from '../../scripts/research-execution-preparation-contract.mjs';
import {MAX_PREPARATION_VISITS} from '../../src/preparation-visits.js';

const short=(value,fallback)=>value.length<=120?value:fallback;
const visit=(key,name,order,targetDayOffset=null)=>({key,name,order,targetDayOffset,windowBeforeDays:null,windowAfterDays:null});

// Only read a single dedicated Markdown section. Distinguish an absent
// section from an ambiguous one so the researcher can check the original.
function section(body,names){
 const matches=[];
 let active=false,fence='';
 for(const line of body.split(/\r?\n/)){
  const marker=line.match(/^\s*(\x60{3,}|~{3,})/)?.[1];
  if(marker){
   if(!fence)fence=marker;
   else if(marker.startsWith(fence))fence='';
   continue;
  }
  if(fence)continue;
  const heading=line.match(/^#{1,6}[ \t]+(.+)$/);
  if(heading){
   active=names.includes(heading[1].trim());
   if(active)matches.push([]);
  }else if(active&&line.trim())matches.at(-1).push(line.trim());
 }
 return matches.length===0?null:matches.length===1?matches[0]:[];
}

function proposal(body,titles,fallback){
 const value=section(body,titles)?.join('\n');
 return value&&value.length<=1000?value:fallback;
}

const collectionTitles=['采集要求','数据采集要求','采集流程'];
const provisional=/待定|待确认|未确认|待核|不确定|未定|未知|待补|未提供|示例|例如|参考文献|文献报道|举例|可选|暂定|TODO|^>/i;
const mentionsEeg=value=>/脑电|EEG/i.test(value);

// Exact headings only. An absent or provisional version/method must remain a
// visible preparation issue, not a guessed clinical or analytical parameter.
function detail(body,titles,limit=1000){
 const lines=section(body,titles);
 if(!lines?.length||lines.some(line=>provisional.test(line)))return '';
 const text=lines.join('\n');
 return text.length<=limit?text:'';
}

// Only the outcome being mapped may narrow its visit list. Do not transfer an
// EEG schedule to a combined endpoint. Empty means manual selection (R03).
function eegVisitKeys(target,body,explicit){
 if(!mentionsEeg(target))return null;
 const outcome=target.replace(/[。.]$/,'');
 if(!explicit?.length||provisional.test(outcome)||/[a-z]EEG|EEG[a-z]/i.test(outcome)||
    /[、，,；;。+＋&/\n]|或|及|和|与|联合|多模态|舌|语音|量表|问卷|肌电|脉象|PHQ|HAMD|MRI|NIRS|MEG/i.test(outcome))return [];
 const lines=section(body,collectionTitles);
 if(!lines?.length||lines.join('\n').length>1000||lines.some(line=>provisional.test(line)))return [];
 const clauses=lines.flatMap(line=>line.split(/[。；;]/)).map(s=>s.trim().replace(/^[-*]\s*/,''));
 const eeg=clauses.filter(mentionsEeg);
 if(eeg.length!==1)return [];
 // A whole statement is required. In particular, a range, a negated visit,
 // conflicting schedules and a partial list cannot produce a positive match.
 const item=eeg[0].replace(/\s+/g,'').replace(/(?:静息态)?(?:脑电图?(?:[（(]EEG[）)])?|EEG(?:[（(]脑电图?[）)])?)/i,'EEG');
 const after=item.match(/^EEG(?:[（(]主模态[）)])?(?:采集时点|采集访视)?[:：]?(?:仅|只)?(?:在|于)?(V.+?)(?:各?采集(?:一次)?)?$/i);
 const before=item.match(/^(V.+?)(?:采集EEG|EEG采集)$/i);
 const list=(after??before)?.[1];
 if(!list||!/^V[1-9](?:(?:[、，,和及与/]|以及)V[1-9])*$/i.test(list))return [];
 const keys=list.toLowerCase().match(/v[1-9]/g);
 const selected=explicit.filter(v=>keys.includes(v.key)).map(v=>v.key);
 return selected.length===keys.length?selected:[];
}

// Only a complete, explicitly labelled schedule can supply target dates.
// Do not infer a visit from a trial duration, literature quote or an example.
export function visitCandidates(body){
 const lines=section(body,['访视计划','访视安排','访视表']);
 if(!lines)return null;
 if(!lines.length||lines.length>MAX_PREPARATION_VISITS)return [];
 const visits=[];
 for(const line of lines){
  const row=line.match(/^(?:[-*]\s*)?V([1-9])[\s:：、]+([^（）()]{1,68})[（(]第?(\d{1,4})\s*(天|日|周)[）)]$/i);
  if(!row||!row[2].trim()||/示例|例如|待定|文献|待确认/.test(row[2])||Number(row[1])!==visits.length+1)return [];
  const day=Number(row[3])*(row[4]==='周'?7:1);
  if(day>3650||day<visits.at(-1)?.targetDayOffset)return [];
  visits.push(visit('v'+row[1],row[2].trim(),Number(row[1]),day));
 }
 return visits;
}

// PICO notes may mention the instrument or timepoint inside the outcome.
// Only a top-level metadata clause ends the label. Keep parallel outcomes intact.
function outcomeTarget(value){
 let depth=0;
 for(const match of value.matchAll(/[（()）]|[，。；\n](?=测量工具|评估时点|待确认|具体|量表版本)/g)){
  const mark=match[0];
  if(mark==='（'||mark==='(')depth++;
  else if(mark==='）'||mark===')')depth=Math.max(0,depth-1);
  else if(depth===0)return value.slice(0,match.index).trim()||value;
 }
 return value.trim();
}

// An index test is not an intervention arm. The reference label is observed
// per subject. Discrimination and calibration can only be assessed on a cohort.
function referenceCandidate(body,pico,explicit){
 if(!/判别能力|辨识能力|鉴别能力|诊断效能|校准表现/.test(pico.o)||
    !/辨证|证型|证候/.test(pico.question+pico.o))return null;
 const rows=section(body,['参照判定'])??[];
 const names=['目标证候','其他证候','参照人群'];
 const labels=rows.map((line,i)=>line.startsWith(names[i]+'：')?line.slice(names[i].length+1).trim():'');
 const valid=(rows.length===2||rows.length===3)&&new Set(labels).size===labels.length&&
  labels.every(label=>/^[\p{L}\p{N}·-]{1,60}$/u.test(label)&&!provisional.test(label)&&!/不适用|不确定|无法判断|待判|未评|不纳入/.test(label));
 const field={key:'reference',label:'独立参照判定',type:valid?'select':'text',required:true};
 if(valid)field.options=labels.map((label,i)=>({value:['target','other','baseline_only'][i],label:i===2?label+'（仅参照）':label}));
 const time=detail(body,['参照判定访视']);
 const keys=/^V[1-9](?:、V[1-9])*$/.test(time)?time.toLowerCase().split('、'):[];
 const visitKeys=valid&&new Set(keys).size===keys.length&&keys.every(k=>explicit?.some(v=>v.key===k))?keys:[];
 return {field,visitKeys};
}

export function buildExecutionCandidates(plan){
 const {pico,confirmation,stage}=plan.block;
 if(stage!=='protocol_draft'||!confirmation?.hash||!['question','p','i','c','o'].every(k=>typeof pico?.[k]==='string'&&pico[k].trim()))return null;
 const body=editablePlanContent(plan.v.contentMd);
 if(!body.trim())return null;
 const explicit=visitCandidates(body);
 const change=/变化|改善|差值|前后|change from baseline/i.test(pico.o);
 const once=/横断面|单次测量/.test(pico.question)||/^(?:本研究(?:拟)?采用)?横断面/.test(section(body,['研究设计','候选研究设计'])?.[0]??'');
 const visits=explicit?.length?explicit:once?[visit('assessment','研究评估',1)]:
  [visit('baseline','基线评估',1),visit('followup','结局评估',2)];
 const reference=referenceCandidate(body,pico,explicit);
 const target=reference?'独立参照判定':outcomeTarget(pico.o);
 const label=short(target,'研究结局');
 const raw=short(label.replace(/(?:的)?(?:变化量?|差值)$/,'')||label,'结局');
 const eeg=reference?null:eegVisitKeys(target,body,explicit);
 const numeric=/评分|分数|得分|量表|变化量|血压|浓度|时长|症状的变化/.test(target)||
  !!eeg?.length&&/频带功率|功率谱密度/.test(target)&&!/分类|分级|类型/.test(target);
 const field=reference?.field??{key:'observation',label:short(raw+' · 本次观测值','本次结局观测值'),type:numeric?'number':'text',required:true};
 const fields=[
  {key:'group',label:'研究分组',type:'select',required:true,options:[{value:'intervention',label:shortOption(pico.i,'干预条件')},{value:'comparator',label:shortOption(pico.c,'对照条件')}]},
  {key:'assessed_on',label:'实际评估日期',type:'text',required:true},
  {key:'instrument',label:'评估工具或数据来源及版本',type:'text',required:true},
  field,
  {key:'deviation',label:'未测原因或方案偏离说明',type:'text',required:false}
 ];
 const grouped=!reference&&pico.i.trim()!==pico.c.trim()&&!/^(?:无(?:对照(?:组)?)?|不适用|单组|自身(?:前后)?对照)[。.]?$/.test(pico.c.trim());
 if(!grouped)fields.shift();
 const visitKeys=reference?.visitKeys??eeg??visits.map(v=>v.key);
 const unresolved=visitKeys.length===0;
 const repeated=visitKeys.length>1&&change;
 const times=eeg?' '+visitKeys.join('、').toUpperCase()+' 的测量值':'基线与结局评估';
 const definition=reference?detail(body,['参照判定定义']):unresolved?'':detail(body,['结局操作定义','结局定义']);
 const unit=reference||unresolved?'':detail(body,['结局单位'],40);
 const procedure=proposal(body,collectionTitles,'按研究编号和访视登记'+raw+'的原始观测值，记录实际日期和工具版本。'+(repeated?'各次使用一致的测量口径，保留原值供配对。':''));
 const warning='EEG 结局与适用访视待核对，请按方案分别确认各项测量的访视。';
 const comparison=reference?'按独立参照判定评价辨识结果，先确认分析集和验证方法。':repeated
  ?'拟按受试者配对'+times+'，核对变化方向'+(grouped?'后比较组间变化':'')+'。'+(visitKeys.length>2?'多次随访需指定主时点和重复测量处理方式。':'')
  :grouped?'拟比较不同研究条件下的结局分布。根据结局类型、分组与观测独立性确认方法。':'拟描述研究人群的结局分布，核对观测独立性。';
 const method=detail(body,['主要时点、方法与参数','主要时点与统计方法']);
 const strategy=proposal(body,['统计计划','统计分析计划'],'');
 // An explicit analysis timepoint outside the collection schedule is not a
 // reason to add a visit or carry forward an incompatible analysis method.
 const conflict=eeg&&[method,strategy].some(text=>(text.match(/V[0-9]+/gi)??[]).some(k=>!visitKeys.includes(k.toLowerCase())));
 const planText=strategy||comparison;
 const evaluation='拟评价：'+pico.o+'\n'+planText;
 const comparisonText=reference?(evaluation.length<=1000?evaluation:planText):
  unresolved||conflict?'请先核对结局与访视映射，再确认比较时点和分析方法。':planText;
 const config=normalizePreparationConfig({
  label:short(label+' · 执行准备','研究执行准备'),
  visits,outcomes:[{key:'outcome',label,definition,unit}],
  form:{key:'assessment',name:short(raw+'评估表','研究结局评估表'),schema:{schemaVersion:'form-schema.v1',fields}},
  mappings:[{outcomeKey:'outcome',fieldKey:field.key,visitKeys,unit}],
  missingStates:['missing','not_measured','not_applicable'],notes:'',
  collection:{
   population:pico.p,
   procedure:unresolved&&!reference?(warning.length+procedure.length<1000?warning+'\n'+procedure:warning):procedure,
   quality:'按受试者编号和访视核查重复记录、'+(grouped?'分组一致性、':'')+'单位和时间窗。区分漏填、未测量和不适用，记录原因，不以零代替。',
   instrument:unresolved?'':detail(body,['评估工具与版本','测量工具与版本','采集设备与版本'])
  },
  statistics:{
   objective:pico.question,
   population:proposal(body,['分析人群','统计分析集'],'拟纳入符合研究人群定义的受试者，按方案核对分析集、排除原因'+(grouped?'及分组依据':'')+'。'),
   summary:'按'+(grouped?'分组和':'')+'访视汇总有效记录与缺失情况。'+(numeric?'按观测值分布选择均值与标准差或中位数与四分位数。':'按确认后的数据类型选择分类频数或数值分布摘要。'),
   comparison:comparisonText,
   missing:proposal(body,['缺失处理','缺失数据处理'],'按'+(grouped?'组和':'')+'访视汇总缺失原因，评估缺失对比较的影响，另行确认处理方法与敏感性分析。'),
   method:unresolved||conflict?'':method
  }
 });
 return {config,visitOrigin:explicit===null?'suggested':explicit.length?'protocol':'verify',sourceVersion:plan.a.currentVersionNo};
}
function shortOption(text,fallback){return text.length<=120?text:fallback;}

export function missingPreparationDetails(plan,config){
 if(!config||config.collection||config.statistics)return null;
 const candidate=buildExecutionCandidates(plan);
 if(!candidate)return null;
 const {collection,statistics}=candidate.config;
 return {collection,statistics};
}
