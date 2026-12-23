// The study CRF records scores obtained elsewhere. It does not supply the instruments' anchors.
const source={
 title:'CRF表 V1.0（2026-11-27）',section:'访视评估记录',
 sha256:'0854b70e17af3dcf700cf8e7facc4a07d3cd7dfb610e4b8711dbc3154588b39c'
};
const field=(key,label,type,props={})=>({key,label,type,required:false,score:false,...props});

// Field order and labels from the V1.0 CRF. Ordinary item domains checked against
// CRF表-抑郁症, tables 10–11. No simulation algorithm or clinical cutoffs.
const itemNames=['抑郁情绪','有罪感','自杀','入睡困难','睡眠不深','早醒','工作和活动','迟缓','激越','精神性焦虑','躯体性焦虑','胃肠道症状','全身症状','性症状','疑病','体重减轻','自知力'];
const itemMax=[4,4,4,2,2,2,4,4,4,4,4,2,2,2,4,2,2];
const hamd=itemNames.map((name,i)=>field('hamd17_item_'+(i+1),(i+1)+'. '+name,'integer',{
 min:0,max:itemMax[i],unit:'分'
}));

const supplement={
 title:'量表合集 · 逐项记录',section:'HAMD-24 第 1–24 项（word/document.xml）',
 sha256:'73b960f5190fb45e182516379fdeb0a238f813b01a72081c0bfe7fec8bd19f20'
};
const hamd24Max=[...itemMax,2,4,4,2,4,4,4];
const hamd24=hamd24Max.map((max,i)=>field('hamd24_item_'+(i+1),'第 '+(i+1)+' 项'+(i===15?'（按原表所用方法只记一次）':''),'integer',{min:0,max,unit:'分'}));

function record(id,code,title,label,range,instruction,additional=[],origin=source){
 const name=title+' · '+(code.startsWith('hamd')?'逐项分登记':'结果登记');
 const result=field(code+'_result',label,['sf12v2','eq5d5l'].includes(code)?'number':'integer',{
  ...range,visitResult:code,unit:code==='pgic'?'级':code==='eq5d5l'?'指数':'分'
 });
 return {
  key:code+'-record-v1',name,indexId:id,category:'外部结果登记',keywords:title,
  source:origin,scoring:null,allowedCaptureModes:['researcher'],
  schema:{schemaVersion:'form-schema.v1',presentation:{
   title:name,instruction:instruction+' 没有有效结果时留空并填写原因，不用 0 代替缺失。',
   attribution:origin.title+' · 仅登记原评定结果，不提供施测题本或自动计分。'
  },fields:[...additional,result,field(code+'_missing','结果缺失原因（有结果时留空）','text')]}
 };
}

export const visitResults=[
 record('T003','hamd17','HAMD-17 汉密尔顿抑郁量表','原表总分',{min:0,max:itemMax.reduce((a,b)=>a+b,0)},
  '由评定医师按原表登记 17 项分数和总分。条目缺失或不适用时留空，注明条目及原因，不录总分。',hamd),
 record('T004','hamd24','HAMD-24 汉密尔顿抑郁量表','原表总分',{min:0,max:hamd24Max.reduce((a,b)=>a+b,0)},
  '请对照 24 项版原始评定记录逐项登记。第 16 项只记一次，条目不全时不登记总分。',hamd24,supplement),
 record('T083','eq5d5l','EQ-5D-5L 欧洲五维健康量表','外部健康效用指数',{},
  '登记已取得的健康效用指数及其价值集，不填视觉模拟标尺数值。',[field('eq5d5l_set','原报告所用价值集及版本','text')],
  {...supplement,title:'量表合集 · EQ-5D-5L',section:'健康效用外部记录，仅据目录识别工具'}),
 record('T010','cesd','CES-D 流调中心抑郁量表（20 项）','原表总分',{min:0,max:60},'登记过去一周的自评结果。'),
 record('T017','hama14','HAMA-14 汉密尔顿焦虑量表','原表总分',{min:0,max:56},'按医师对 14 项的评定登记。'),
 record('T026','psqi','PSQI 匹兹堡睡眠质量指数','原表总分',{min:0,max:21},'登记完整版本的总分。'),
 record('T082','sf12v2','SF-12v2 心理健康综合评分','原表心理健康综合评分',{},'登记按研究指定版本计算的心理健康综合评分，不填生理评分。'),
 record('T115','pgic','PGIC 患者总体改善印象','原表等级',{min:1,max:7},'按原表同时登记等级和选项原文。',[field('pgic_option','选项原文','text')])
];
