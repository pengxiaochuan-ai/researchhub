export function fail(status,code,message){throw Object.assign(new Error(message),{status,code});}
export const kinds=new Set(['opportunities','related-studies']);
export const validId=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(x);
export function kindOf(x){if(!kinds.has(x))fail(400,'DISCOVERY_KIND_INVALID','内容类型无效。');return x;}
const text=(x,max=1000)=>typeof x==='string'&&x.length<=max;
export function safeUrl(value){try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)throw Error();return u.href;}catch{fail(400,'DISCOVERY_URL_INVALID','来源或联系网址须为有效HTTPS地址。');}}
export function queryInput(q={},kind){if(!q||Object.keys(q).some(k=>!['q','page','pageSize',...(kind==='opportunities'?['followed']:[])].includes(k)))fail(400,'DISCOVERY_QUERY_INVALID','筛选参数无效。');const page=Number(q.page??1),pageSize=Number(q.pageSize??20);if(!Number.isSafeInteger(page)||page<1||page>100000||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>50||!text(q.q??'',200)||q.followed!==undefined&&q.followed!=='true'&&q.followed!=='false')fail(400,'DISCOVERY_QUERY_INVALID','筛选参数无效。');return{q:(q.q??'').trim(),page,pageSize,followed:q.followed==='true'};}
export function payloadInput(kind,p){kindOf(kind);const allowed=['title','summary','tags','evidence',...(kind==='opportunities'?['question','gap']:['researchType','status','organization','contactUrl'])];if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!allowed.includes(k))||!text(p.title,300)||!p.title.trim()||!text(p.summary,4000)||!Array.isArray(p.tags)||p.tags.length>20||p.tags.some(t=>!text(t,80)||!t.trim())||!Array.isArray(p.evidence)||p.evidence.length>30)fail(400,'DISCOVERY_PAYLOAD_INVALID','请核对标题、摘要、标签和来源。');const result={title:p.title.trim(),summary:p.summary.trim(),tags:[...new Set(p.tags.map(x=>x.trim()))],evidence:p.evidence.map(e=>{if(!e||Object.keys(e).some(k=>!['label','url','accessedAt','validUntil'].includes(k))||!text(e.label,300)||!e.label.trim()||!Number.isFinite(Date.parse(e.accessedAt))||e.validUntil!==undefined&&!Number.isFinite(Date.parse(e.validUntil)))fail(400,'DISCOVERY_EVIDENCE_INVALID','来源须包含名称、网址与核对日期。');return{label:e.label.trim(),url:safeUrl(e.url),accessedAt:new Date(e.accessedAt).toISOString(),...(e.validUntil?{validUntil:new Date(e.validUntil).toISOString()}:{})};})};for(const k of kind==='opportunities'?['question','gap']:['researchType','status','organization','contactUrl']){if(!text(p[k]??'',k==='gap'||k==='question'?4000:300))fail(400,'DISCOVERY_PAYLOAD_INVALID','摘要字段无效。');result[k]=(p[k]??'').trim();}if(kind==='related-studies'&&result.contactUrl)result.contactUrl=safeUrl(result.contactUrl);return result;}
function authorizationUrl(value){
 if(!value||typeof value!=='string')fail(400,'DISCOVERY_AUTHORIZATION_URL_REQUIRED','请填写授权依据网址。');
 try{return safeUrl(value);}catch{fail(400,'DISCOVERY_AUTHORIZATION_URL_INVALID','授权依据网址须为有效 HTTPS 地址。');}
}
export function draftAuthorization(a){
 if(!a)return null;
 if(!text(a.statement,2000)||!text(a.referenceUrl,2048)||Object.keys(a).some(k=>!['confirmed','statement','referenceUrl'].includes(k)))
  fail(400,'DISCOVERY_AUTHORIZATION_REQUIRED','请核对授权说明和依据网址。');
 const statement=a.statement.trim(),referenceUrl=a.referenceUrl.trim();
 return statement||referenceUrl?{confirmed:false,statement,referenceUrl:referenceUrl?authorizationUrl(referenceUrl):''}:null;
}
export function authorizationInput(a){if(!a||a.confirmed!==true||!text(a.statement,2000)||!a.statement.trim()||Object.keys(a).some(k=>!['confirmed','statement','referenceUrl'].includes(k)))fail(400,'DISCOVERY_AUTHORIZATION_REQUIRED','发布前须明确核对本条内容的展示授权和依据。');return{confirmed:true,statement:a.statement.trim(),referenceUrl:authorizationUrl(a.referenceUrl)};}
export function sourcesValid(p,now){return p.evidence.length>0&&p.evidence.every(e=>Date.parse(e.accessedAt)<=now.getTime()&&(!e.validUntil||Date.parse(e.validUntil)>now.getTime()));}
export function publicItem(row,followed=null){return{id:row.id,version:row.version,...payloadInput(row.kind,row.payload),updatedAt:new Date(row.updated_at).toISOString(),...(row.kind==='opportunities'?{followed}:{} )};}
export function adminItem(row){return{id:row.id,version:row.version,publicationStatus:row.publication_status,payload:row.payload,studyId:row.study_id??null,authorizationRef:row.authorization_ref??null,updatedAt:new Date(row.updated_at).toISOString()};}
