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
 const target=pico.o.split(/[，。；\n](?=测量工具|评估时点|待确认|具体|量表版本)/)[0].trim()||pico.o;
 const label=short(target,'研究结局');
 const raw=short(label.replace(/(?:的)?(?:变化量?|差值)$/,'')||label,'结局');
 const numeric=/评分|分数|得分|量表|变化量|血压|浓度|时长|症状的变化/.test(target);
 const field={key:'observation',label:short(raw+' · 本次观测值','本次结局观测值'),type:numeric?'number':'text',required:true};
 const fields=[
  {key:'group',label:'研究分组',type:'select',required:true,options:[{value:'intervention',label:shortOption(pico.i,'干预条件')},{value:'comparator',label:shortOption(pico.c,'对照条件')}]},
  {key:'assessed_on',label:'实际评估日期',type:'text',required:true},
  {key:'instrument',label:'评估工具或数据来源及版本',type:'text',required:true},
  field,
  {key:'deviation',label:'未测原因或方案偏离说明',type:'text',required:false}
 ];
 const grouped=pico.i.trim()!==pico.c.trim()&&!/^(?:无(?:对照(?:组)?)?|不适用|单组|自身(?:前后)?对照)[。.]?$/.test(pico.c.trim());
 if(!grouped)fields.shift();
 const repeated=visits.length>1&&change;
 const config=normalizePreparationConfig({
  label:short(label+' · 执行准备','研究执行准备'),
  visits,outcomes:[{key:'outcome',label,definition:'',unit:''}],
  form:{key:'assessment',name:short(raw+'评估表','研究结局评估表'),schema:{schemaVersion:'form-schema.v1',fields}},
  mappings:[{outcomeKey:'outcome',fieldKey:field.key,visitKeys:visits.map(v=>v.key),unit:''}],
  missingStates:['missing','not_measured','not_applicable'],notes:'',
  collection:{
   population:pico.p,
   procedure:proposal(body,['采集要求','数据采集要求','采集流程'],'按研究编号和访视登记'+raw+'的原始观测值，记录实际日期和工具版本。'+(repeated?'各次使用一致的测量口径，保留原值供配对。':'')),
   quality:'按受试者编号和访视核查重复记录、'+(grouped?'分组一致性、':'')+'单位和时间窗。区分漏填、未测量和不适用，记录原因，不以零代替。',
   instrument:''
  },
  statistics:{
   objective:pico.question,
   population:proposal(body,['分析人群','统计分析集'],'拟纳入符合研究人群定义的受试者，按方案核对分析集、排除原因'+(grouped?'及分组依据':'')+'。'),
   summary:'按'+(grouped?'分组和':'')+'访视汇总有效记录与缺失情况。'+(numeric?'按观测值分布选择均值与标准差或中位数与四分位数。':'按确认后的数据类型选择分类频数或数值分布摘要。'),
   comparison:proposal(body,['统计计划','统计分析计划'],repeated
    ?'拟按受试者配对基线与结局评估，核对变化方向'+(grouped?'后比较组间变化':'')+'。'+(visits.length>2?'多次随访需指定主时点和重复测量处理方式。':'')
    :grouped?'拟比较不同研究条件下的结局分布。根据结局类型、分组与观测独立性确认方法。':'拟描述研究人群的结局分布，核对观测独立性。'),
   missing:'按'+(grouped?'组和':'')+'访视汇总缺失原因，评估缺失对比较的影响，另行确认处理方法与敏感性分析。',
   method:''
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
