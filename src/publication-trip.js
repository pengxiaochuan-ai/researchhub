import {normalizePublicationFilters} from './publication-filters.js';
import {publicationHref} from './hub-source-api.js';

const key='rh.publication.trip.v1';
// Same-tab continuation only. Do not persist abstracts, results or session credentials.
export function rememberPublicationTrip(browser,{identity,id,query,filters,tab,top,loaded,anchor}){
 if(!identity)return;
 try{
  browser.sessionStorage.setItem(key,JSON.stringify({identity,id,query,filters,tab,top,loaded,anchor,at:Date.now()}));
 }catch{}
}
export function takePublicationTrip(browser,identity){
 if(!identity)return null;
 try{
  const value=browser.sessionStorage.getItem(key);
  browser.sessionStorage.removeItem(key);
  if(!value)return null;
  const trip=JSON.parse(value),age=Date.now()-trip.at;
  if(trip.identity!==identity||!Number.isFinite(age)||age<0||age>1800000||
    typeof trip.query!=='string'||trip.query.length>100||!Number.isSafeInteger(trip.loaded)||trip.loaded<1||
    !Number.isFinite(trip.top)||trip.top<0)return null;
  const detail=browser.location.origin+publicationHref(trip.id);
  if(browser.document.referrer!==detail&&browser.performance.getEntriesByType('navigation')[0]?.type!=='back_forward')return null;
  const anchor=trip.anchor;
  if(anchor&&(!Number.isSafeInteger(anchor.offset)||anchor.offset<1||typeof anchor.cursor!=='string'||!anchor.cursor||anchor.cursor.length>4096))return null;
  return {...(anchor?{anchor:{cursor:anchor.cursor,offset:anchor.offset}}:{}),id:trip.id,query:trip.query,filters:normalizePublicationFilters(trip.filters),top:trip.top,
   tab:trip.tab==='研究设计'?'研究设计':'摘要',loaded:trip.loaded};
 }catch{return null;}
}
