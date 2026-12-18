// Older deployments bound Date as timestamptz into a timestamp column with
// session TimeZone Asia/Shanghai. Preserve the stored row and the original hash.
// Never infer an offset from user input or try it on a new revision.
const lastLocalWrite=Date.parse('2026-12-18T18:00:00.000Z');
export function originalRevisionTime(row,verify){
 if(row?.hashVersion!=='formal-response-v1'||!(row.createdAt instanceof Date)||
    !Number.isFinite(+row.createdAt)||+row.createdAt>lastLocalWrite||row.sourceSubmittedAt!==null)return row;
 try{verify(row);return row;}catch(error){
  if(error?.getResponse?.().code!=='FORM_REVISION_INTEGRITY_INVALID')throw error;
  const original={...row,createdAt:new Date(+row.createdAt-8*3600_000)};
  verify(original);
  return original;
 }
}

// Keep authorization, row scope, policy binding and digest verification in
// the native history reader. Only its complete revision SELECT needs decoding.
export function revisionTransaction(tx,verify){
 if(!verify)return tx;
 return new Proxy(tx,{get(target,key){
  const value=Reflect.get(target,key,target);
  if(key!=='$queryRaw')return typeof value==='function'?value.bind(target):value;
  return async function(strings,...args){
   const rows=await value.call(target,strings,...args);
   return /^\s*SELECT \* FROM public\.form_response_revision WHERE\s/.test(strings[0])
    ?rows.map(row=>originalRevisionTime(row,verify)):rows;
  };
 }});
}

export function revisionReader(load,name){
 const path='study-operations/formal-response-history';
 const read=load(path,name);
 return (tx,...args)=>read(revisionTransaction(tx,load(path,'verifyFormalRevisionEnvelope')),...args);
}
