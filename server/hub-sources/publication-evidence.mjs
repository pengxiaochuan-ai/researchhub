// Versioned, read-only supplement for approved Chinese bibliographic records.
// JS (details) and PostgreSQL (filtering, counts, pagination) use the same
// patterns on the same bounded fields. No reference list or full-text search.
export const supplementVersion='paper-cn-methods-v1';
export const titleReview=/研究进展|应用进展|机制进展|研究概况|研究概述|文献综述|进展与展望/;
export const secondaryTitle=/综述|进展|述评|评述|证据总结|系统评价|系统综述|文献|荟萃|指南|研究方案|实验方案|试验方案|二次分析|数据挖掘|试验注册|述要|计量学|网状[Mm]eta|[Mm]eta[- ]?分析/;
export const excludeMethod=/大鼠|小鼠|动物实验|动物模型|细胞株|兔模型|既往研究|既往文献|检索.{0,20}数据库|未随机|无随机|非随机|不采用随机|随机抽样|随机抽取|随机选取|随机选择|抽签选取|计划纳入|拟纳入|拟将/;
const start='(?:^|[。；\\n ]|】)(?:【?方法[：:】 ]*|资料与方法[：:】 ]*)';
const human='[^。；\\n]*(?:患者|病人|受试者|患儿|病例)';
const method=pattern=>new RegExp(start+pattern);
export const evidenceRules=[
 {design:'cohort',test:method('[^。；\\n]*(?:回顾性|前瞻性)?队列研究')},
 {design:'caseControl',test:method('[^。；\\n]*病例[-－ ]?对照研究')},
 {design:'crossSectional',test:method('[^。；\\n]*横断面(?:调查|研究|分析)')},
 {design:'rct',test:method(human+'[^。；\\n]*随机(?:数字表法?|数表法?|分组法|号码表法?|分配法|化|法)?(?:将其|将患者|将|为|，|,|按[0-9：: ]{1,6}){0,3}分(?:为|成|至|入|配至|配到)[^。；\\n]*(?:对照组|安慰剂组|假针(?:刺)?组|假电针组)')},
 {design:'rct',test:method('[^。；\\n]*(?:采用|应用|按照|根据|用)随机(?:数字表法?|数表法?|分组法|号码表法?)'+human+'[^。；\\n]*分(?:为|成|入)[^。；\\n]*对照组')},
 {test:method(human+'[^。；\\n]*(?:分为|分成|纳入|接受|给予|予以|回顾性分析)[^。；\\n]*(?:治疗|干预|观察组|对照组|随访)')},
 {test:method('[^。；\\n]*回顾性分析'+human+'[^。；\\n]*(?:资料|病历|信息)')},
];
export function supplementClaims(title,abstract){
 const text=String(title??'').slice(0,512),summary=String(abstract??'').slice(0,600);
 if(titleReview.test(text)&&!/(?:研究|试验)方案/.test(text))
  return [{facet:'types',value:'review',quote:text,field:'title',rule:supplementVersion+'-review'}];
 if(secondaryTitle.test(text)||!summary.includes('方法')||excludeMethod.test(text+summary))return [];
 for(const {test,design} of evidenceRules){
  const quote=test.exec(summary)?.[0]?.replace(/^[。；\s】]/,'');
  if(quote){
   const item={quote,field:'abstract',rule:supplementVersion+'-methods'};
   return [{...item,facet:'types',value:'original'},...(design?[{...item,facet:'designs',value:design}]:[])];
  }
 }
 return [];
}
