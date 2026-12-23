import {isDeepStrictEqual} from 'node:util';

// Staff transcribe item responses from the authorized paper version. The form contains
// item identifiers, not a reproduction of the interview script or the translated scale.
const sourceSha256='55ae9ab112df20afeaba4965e66208d34c34636da812f79bc74c6722fc5921cf';
const hamdNames=['抑郁情绪','有罪感','自杀','入睡困难','睡眠不深','早醒','工作和活动','迟滞','激越','精神性焦虑','躯体性焦虑','胃肠道症状','全身症状','性症状','疑病','体重减轻','自知力'];
const hamaNames=['焦虑心境','紧张','害怕','失眠','认知功能','抑郁心境','肌肉症状','感觉症状','心血管症状','呼吸症状','胃肠道症状','生殖泌尿症状','自主神经症状','会谈时行为表现'];
const hamdMax=[4,4,4,2,2,2,4,4,4,4,4,2,2,2,4,3,2];
const cesdChoices=['没有或几乎没有','少有','常有','几乎一直有'];
const reverse=new Set([4,8,12,16]);

function sheet(code,indexId,title,reference,instruction,items){
 const key=code+'-items-v1',name=title+' · 逐项录入计分';
 const fields=items.map((item,i)=>{
  const max=code==='hamd17'?hamdMax[i]:code==='cesd'?3:4;
  const choices=Array.from({length:max+1},(_,value)=>({
   value,label:code==='cesd'?cesdChoices[value]:code==='hamd17'&&i===15&&value===3?'未评估':value+' 分'
  }));
  return {key:code+'_raw_'+(i+1),label:item?i+1+'. '+item:'原表第 '+(i+1)+' 项',
   type:'integer',min:0,max,required:true,score:true,choices};
 });
 return {key,indexId,name,category:'原表逐项录入',keywords:title+(code==='cesd'?' 自评原表':' 他评')+' 录入 计分',
  allowedCaptureModes:['researcher'],source:{title:'量表合集',section:reference,sha256:sourceSha256},
  schema:{schemaVersion:'form-schema.v1',fields,presentation:{title:name,instruction,attribution:reference+' · 仅记录分值，不作诊断。'}},
  scoring:{algorithm:key,sourceSha256}};
}

export const ratingSheets=[
 sheet('hamd17','T003','HAMD-17 汉密尔顿抑郁量表','《抑郁症中西医结合诊疗指南》2023 年，第 66–69 页',
  '由评定人员对照 17 项版原表录入。第 16 项选择未评估时保留该状态，不出总分。',hamdNames),
 sheet('hama14','T017','HAMA-14 汉密尔顿焦虑量表','《抑郁症中西医结合诊疗指南》2023 年，第 70–71 页',
  '由评定人员按 14 项原表逐项登记，每项 0–4 分。',hamaNames),
 sheet('cesd','T010','CES-D 流调中心抑郁量表（20 项）','《精神科评定量表手册》第 2 版，表 2-2',
  '对照过去一周的原始答卷，按原选项顺序登记。系统换算反向题，请勿自行反转。',Array(20).fill(null))
];

const rules=new Map(ratingSheets.map(form=>[form.key,form]));
export const isStaffRating=key=>rules.has(key);

export function scoreRatingSheet(schema,scoring,answers,legacy){
 const spec=rules.get(scoring.algorithm);
 if(!spec||scoring.sourceSha256!==sourceSha256||!isDeepStrictEqual(schema.fields,spec.schema.fields))
  throw new Error('FORM_SCORING_SOURCE_MISMATCH');
 const values={...answers};
 const unassessed=scoring.algorithm==='hamd17-items-v1'&&values.hamd17_raw_16===3;
 if(scoring.algorithm==='cesd-items-v1'){
  for(const n of reverse){
   const key='cesd_raw_'+n;
   if(typeof values[key]==='number')values[key]=3-values[key];
  }
 }
 // The published sum checks missing items. Do not count the unassessed code as a number.
 if(unassessed)values.hamd17_raw_16=null;
 const sum=legacy.scorePublishedFormResponse(schema,{algorithm:'numeric-sum-v1'},values);
 if(unassessed){
  sum.missingRequired--;
  sum.missingCount--;
  sum.complete=sum.missingRequired===0;
  sum.total=null;
 }
 return {...sum,algorithm:scoring.algorithm,scoreComplete:sum.total!==null,
  processingStatus:unassessed?'not_assessed':sum.complete?'scored':'incomplete_data'};
}
