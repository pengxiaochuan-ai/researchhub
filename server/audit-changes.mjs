// Never copy entire records, user input or free text into the change list.
// Callers supply selected scalar pairs from the same transaction as the audit.
const statuses=new Set([
 'active','disabled','deleted','draft','study_created','published','withdrawn',
 'pending','approved','rejected','needs_information','pending_review','executing',
 'revoked','in_review','changes_requested','released'
]);
function allowed(key,value){
 if(key==='status')return statuses.has(value);
 if(key==='featureAccess')return typeof value==='boolean';
 return (key==='version'||key==='revision')&&Number.isSafeInteger(value)&&value>0;
}
export function auditChanges(...pairs){
 const changes=[];
 for(const [key,before,after] of pairs){
  if(before!==after&&allowed(key,before)&&allowed(key,after))changes.push({key,before,after});
 }
 return changes.length?{changes}:{};
}
