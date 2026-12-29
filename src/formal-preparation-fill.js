import {assignedAt,visitRequirement} from './visit-instruments.js';

const text=value=>typeof value==='string'?value.trim():'';

export function missingText(draft,source){
 if(!draft||draft.id||source?.status!=='executing')return {};
 return Object.fromEntries(['title','purpose','methodsSummary','populationSummary','statisticsSummary']
  .filter(key=>!text(draft[key])&&text(source[key])).map(key=>[key,source[key]]));
}

// The baseline and offsets are explicit user input. Never infer an allowed window.
export function weekSchedule(value,before='',after=''){
 const weeks=value.trim().split(/[、，,\s]+/u);
 if(weeks[0]!=='0'||weeks.length>200||weeks.some((w,i)=>!/^\d+$/.test(w)||Number(w)*7>100000||i>0&&Number(w)<=Number(weeks[i-1])))
  return {error:'从入组当周 0 开始，按先后顺序输入不重复的整数周次，例如 0、2、4、8。'};
 if([before,after].some(s=>s!==''&&(!/^\d+$/.test(s)||Number(s)>100000)))
  return {error:'允许提前和延后天数请填非负整数，待确认时留空。'};
 return {visits:weeks.map((week,i)=>({
  name:i?'V'+(i+1)+' 第'+Number(week)+'周复评':'V1 入组基线',code:i?'V'+(i+1):'BASELINE',
  sequence:i+1,anchor:'enrollment',anchorEventKey:null,targetDayOffset:Number(week)*7,
  windowBeforeDays:before===''?null:Number(before),windowAfterDays:after===''?null:Number(after),
  required:true,allowRepeat:false,requirements:[]
 }))};
}

export function availableRequirement(kind,item,visit,forms){
 if(!item?.id||!['form_response','scale'].includes(kind)||visit.requirements.length>=200)return null;
 if(kind==='scale'?item.status!=='published':!['published','locked','candidate'].includes(item.status))return null;
 const req=visitRequirement(kind,item);
 if(!req?.code||visit.requirements.some(r=>r.kind===kind&&r.code===req.code))return null;
 if(kind==='form_response'){
  if(!item.allowedCaptureModes?.includes('researcher')||assignedAt(item,visit.requirements,forms))return null;
 }else if(visit.requirements.some(r=>r.kind===kind&&r.config.scaleVersionId===item.id))return null;
 return req;
}

function describeEndpoint(ref,data,visits){
 const fixed=ref.outcomeDefinitionId&&data.outcomes?.find(o=>o.id===ref.outcomeDefinitionId&&o.versionNumber===ref.versionNumber);
 if(ref.outcomeDefinitionId&&(!fixed||fixed.status!=='published'))return '';
 const time=fixed?.timepointCode??ref.timepointCode;
 const matches=visits.filter(v=>v.code===time);
 if(time&&(matches.length!==1||!text(matches[0].name)))return '';
 const visit=matches[0];
 const label=visit?visit.name+' · ':'';
 if(fixed&&fixed.sourceType!=='form_score')return text(fixed.name)?label+fixed.name:'';
 const formId=fixed?.scoreFormId??ref.formVersionId;
 const form=data.forms?.find(f=>f.id===formId);
 const score=fixed?.scoreKey??ref.scoreKey;
 if(!visit||visit.allowRepeat||!visit.required||!form?.scoreField?.label||form.scoreField.key!==score||form.simulationOnly||
  !['published','locked','candidate'].includes(form.status)||
  !visit.requirements.some(r=>r.kind==='form_response'&&r.required&&r.config.formVersionId===formId))return '';
 return label+form.scoreField.label;
}

export function statisticsOutline(draft,data){
 if(text(draft.statisticsSummary)||!draft.primaryOutcomes.length)return '';
 const lines=[];
 if(text(draft.populationSummary))lines.push('研究人群：'+draft.populationSummary.trim());
 for(const group of ['primaryOutcomes','secondaryOutcomes']){
  const labels=draft[group].map(ref=>describeEndpoint(ref,data,draft.visitPlans));
  if(labels.some(v=>!v))return '';
  if(labels.length)lines.push((group==='primaryOutcomes'?'主要结局：':'次要结局：')+labels.join('、'));
 }
 const result=lines.join('\n');
 return result.length<=20000?result:'';
}

// A new visit has a usable local identity. Neither its baseline role nor clinical
// timing can be inferred from its position. Do not reattach an orphaned outcome.
export function manualVisit(draft,outcomes=[]){
 const visits=draft.visitPlans;
 const refs=[...draft.primaryOutcomes,...draft.secondaryOutcomes];
 const reserved=new Set([
  ...visits.map(v=>v.code),
  ...refs.map(r=>r.timepointCode),
  ...outcomes.filter(o=>refs.some(r=>r.outcomeDefinitionId===o.id)).map(o=>o.timepointCode)
 ].map(c=>text(c).toUpperCase()));
 const last=Math.max(0,...visits.map(v=>v.sequence).filter(n=>Number.isInteger(n)&&n>0&&n<=10000));
 let sequence=last+1;
 if(sequence>10000){
  sequence=1;
  while(visits.some(v=>v.sequence===sequence))sequence++;
 }
 let number=sequence;
 while(reserved.has('V'+number)||visits.some(v=>text(v.name)==='访视 '+number))number++;
 return {code:'V'+number,name:'访视 '+number,sequence,anchor:null,anchorEventKey:null,targetDayOffset:null,
  windowBeforeDays:null,windowAfterDays:null,required:true,allowRepeat:false,requirements:[]};
}

export function missingVisitField(visits){
 for(const [i,v] of visits.entries()){
  if(!v.anchor)return {i,key:'anchor',label:'起始事件'};
  for(const [key,label] of [['targetDayOffset','相对起始日'],['windowBeforeDays','允许提前天数'],['windowAfterDays','允许延后天数']]){
   if(v[key]==null)return {i,key,label};
  }
 }
 return null;
}

export function windowSource(visits){
 const valid=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000;
 if(!visits.some(v=>v.windowBeforeDays==null||v.windowAfterDays==null))return -1;
 return visits.findIndex(v=>valid(v.windowBeforeDays)&&valid(v.windowAfterDays));
}

export function fillMissingWindows(visits,index){
 if(index<0||index!==windowSource(visits))return;
 const source=visits[index];
 for(const v of visits){
  v.windowBeforeDays??=source.windowBeforeDays;
  v.windowAfterDays??=source.windowAfterDays;
 }
}
