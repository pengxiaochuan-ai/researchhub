import {projectPreparationHash} from './project-preparation-session.js';

const id=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(s);
export function deletable(item){
 return item?.capabilities?.canDelete===true&&id(item.intentId)&&Number.isSafeInteger(item.version)&&item.version>0;
}
export function deletionProof(result,op,authVersion){
 const receipt=result?.receipt;
 return result?.deleted===true&&result.intentId===op.intentId&&receipt?.action==='intent.delete'&&
  receipt.requestKey===op.requestKey&&receipt.targetId===op.intentId&&receipt.authVersion===authVersion&&receipt.requestHash===op.requestHash;
}
export async function deletionOperation(item,key=crypto.randomUUID()){
 if(!deletable(item)||!id(key))throw Error('请刷新课题列表后重新核对。');
 const body={expectedVersion:item.version,requestKey:key};
 return {intentId:item.intentId,...body,requestHash:await projectPreparationHash(body)};
}
export async function readDeletion(request,op){
 if(!id(op?.intentId)||!id(op.requestKey)||!Number.isSafeInteger(op.expectedVersion)||op.expectedVersion<1||
  op.requestHash!==await projectPreparationHash({expectedVersion:op.expectedVersion,requestKey:op.requestKey}))
  throw Error('无法核对上次删除记录，请刷新目录核对课题。');
 const query=new URLSearchParams({action:'intent.delete',targetId:op.intentId,requestHash:op.requestHash});
 return request('/research-projects/receipts/'+op.requestKey+'?'+query);
}
