export const emptyClinicalFilters=()=>({studyType:'',disease:'',intervention:''});
export const clinicalFilterIdentity=identity=>['checking','unavailable'].includes(identity?.status)?null:
  `${identity?.mode||'real'}:${identity?.id||'anonymous'}`;
const reported=value=>typeof value==='string'&&value.trim().length>0;
const summary=item=>item.studySummaryStatus==='approved'?item.studySummary:null;
const interventions=item=>(summary(item)?.interventions||[]).map(x=>x.intervention?.value).filter(reported);
export function recruitmentLocations(recruitment){
 return [...new Set((recruitment?.sites??[]).map(site=>{
  const province=site.province?.value,city=site.city?.value;
  if(!province&&!city)return '来源未披露';
  return [province,city||'市区县未披露'].filter(Boolean).join(' · ');
 }))];
}
const recruitmentStatus=item=>summary(item)?.recruitment?.status?.value;
export function clinicalRegistryOptions(items){
  const values={studyType:new Set(),disease:new Set(),intervention:new Set()};
  for(const item of items){
    const status=recruitmentStatus(item);
    if(reported(status))(values.recruitment??=new Set()).add(status);
    const type=summary(item)?.studyType?.value;
    if(reported(type))values.studyType.add(type);
    if(reported(item.sourceTargetCondition))values.disease.add(item.sourceTargetCondition);
    for(const value of interventions(item))values.intervention.add(value);
  }
  return Object.fromEntries(Object.entries(values).map(([key,value])=>[key,[...value]]));
}
export function reconcileClinicalFilters(filters,options){
  return Object.fromEntries(Object.keys(options).map(key=>[key,options[key].includes(filters[key])?filters[key]:'']));
}
export function filterClinicalRegistries(items,{query='',studyType='',disease='',intervention='',recruitment=''}={}){
  const q=query.trim().toLocaleLowerCase();
  return items.filter(item=>(!recruitment||recruitmentStatus(item)===recruitment)&&(!studyType||summary(item)?.studyType?.value===studyType)&&
    (!disease||item.sourceTargetCondition===disease)&&(!intervention||interventions(item).includes(intervention))&&
    [item.title,item.externalKey,item.sourceTargetCondition,item.sourceName].some(value=>String(value??'').toLocaleLowerCase().includes(q)));
}

// Keep one same-tab trip, never the result rows or search terms in URLs.
// Failure to use browser storage must not block opening the source.
const tripKey='rh.clinicalRegistry.trip.v1';
export function rememberClinicalTrip(browser,{identity,detail,query,filters,position}){
  if(!identity)return;
  try{
    browser.sessionStorage.setItem(tripKey,JSON.stringify({identity,detail,query,filters,position,at:Date.now()}));
  }catch{}
}
export function takeClinicalTrip(browser,identity){
  if(!identity)return null;
  try{
    const stored=browser.sessionStorage.getItem(tripKey);
    browser.sessionStorage.removeItem(tripKey);
    if(!stored)return null;
    const trip=JSON.parse(stored),age=Date.now()-trip.at;
    if(trip.identity!==identity||!Number.isFinite(age)||age<0||age>30*60*1000||
       typeof trip.query!=='string'||!/^\/pages\/c03\/\?documentId=rhed-[a-f0-9]{40}$/.test(trip.detail))return null;
    if(browser.document.referrer!==browser.location.origin+trip.detail&&
       browser.performance.getEntriesByType('navigation')[0]?.type!=='back_forward')return null;
    const filters=emptyClinicalFilters();
    if(typeof trip.filters?.recruitment==='string')filters.recruitment=trip.filters.recruitment;
    for(const key of Object.keys(filters)){
      if(typeof trip.filters[key]!=='string')return null;
      filters[key]=trip.filters[key];
    }
    const position=trip.position;
    if(position&&Number.isFinite(position.top)&&Number.isFinite(position.left)&&Number.isFinite(position.main)){
      return {query:trip.query,filters,position:{top:position.top,left:position.left,main:position.main,detail:trip.detail}};
    }
    return {query:trip.query,filters};
  }catch{return null;}
}
