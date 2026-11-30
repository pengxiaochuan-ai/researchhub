const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
export function opportunityReference(value){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['hubKey','opportunityId','version'].includes(key))||typeof value.hubKey!=='string'||!/^[a-z0-9-]{1,64}$/.test(value.hubKey)||!validId(value.opportunityId)||!Number.isSafeInteger(value.version)||value.version<1)throw Error('研究机会来源链接无效，请从机会页面重新进入。');return{hubKey:value.hubKey,opportunityId:value.opportunityId,version:value.version};}
export function opportunityCreationScope(value){const r=opportunityReference(value);return 'source-'+btoa(JSON.stringify([r.hubKey,r.opportunityId,r.version])).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
export function opportunityProjectUrl(value){const r=opportunityReference(value);return '/pages/q01/?'+new URLSearchParams({researchCreation:'1',sourceHubKey:r.hubKey,sourceOpportunityId:r.opportunityId,sourceOpportunityVersion:String(r.version)});}
export function opportunityDetailUrl(value){const r=opportunityReference(value);return '/pages/o02/?'+new URLSearchParams({hubKey:r.hubKey,opportunityId:r.opportunityId});}
export function checkedOpportunity(item,reference){
 const r=opportunityReference(reference);
 if(!item||item.id!==r.opportunityId||item.version!==r.version||typeof item.title!=='string'||typeof item.question!=='string'){
  const error=Object.assign(Error('研究机会版本已变化或内容无法核对。当前输入已保留，请重新核对研究起点。'),{code:'OPPORTUNITY_ORIGIN_CHANGED'});
  if(item?.id===r.opportunityId&&Number.isSafeInteger(item.version)&&item.version>r.version&&typeof item.title==='string'&&typeof item.question==='string')error.currentSource=checkedOpportunity(item,{...r,version:item.version});
  throw error;
 }
 return {...r,title:item.title,summary:item.summary??'',question:item.question,gap:item.gap??'',tags:item.tags??[],evidence:item.evidence??[]};
}
// Refreshes fill only untouched auto-filled/blank fields, never newer manual edits.
export function prefillOpportunity(values,source,previous=null){const next={...values};for(const [field,value]of [['title',source.title],['question',source.question],['hubKey',source.hubKey]])if(values[field]===(previous?.[field]??''))next[field]=value;return next;}
export function safeOriginSource(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}}
