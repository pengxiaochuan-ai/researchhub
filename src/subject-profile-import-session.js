export const profileImportRequestAllowed=(method,path)=>method==='GET'&&/^\/sessions\/[A-Za-z0-9_-]+\/(?:profile-import-targets|profile-import-(?:probes|current)\/[A-Za-z0-9_-]+|profile-imports\/(?:[A-Za-z0-9_-]+|receipts\/[A-Za-z0-9_-]+))$/.test(path)||method==='POST'&&/^\/sessions\/[A-Za-z0-9_-]+\/profile-imports(?:\/[A-Za-z0-9_-]+\/(?:confirmations|cancellation))?$/.test(path);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x),hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function assertProfileImport(p,{preflightId,preflightVersion,studyId}={}){
 const fail=()=>{throw Error('档案结果尚未核实，请核对原操作，不要重复上传。');};
 if(!p||!id(p.id)||!id(p.requestKey)||!Number.isSafeInteger(p.version)||p.version<1||!hash(p.hash)||!['planned','committed','cancelled'].includes(p.state)||!id(p.study?.id)||!id(p.preflight?.id)||!Number.isSafeInteger(p.preflight.version)||p.preflight.version<1||preflightId&&p.preflight.id!==preflightId||preflightVersion&&p.preflight.version!==preflightVersion||studyId&&p.study.id!==studyId||typeof p.sheetName!=='string'||!p.fields||!Array.isArray(p.rows)||!p.rows.length||p.rows.length>500)fail();
 const codes=new Set();for(const r of p.rows){if(!id(r.subjectCode)||codes.has(r.subjectCode)||!r.values||!Object.keys(r.values).length||Object.keys(r.values).some(k=>!Object.hasOwn(p.fields,k)))fail();codes.add(r.subjectCode);}
 if(p.state==='committed'){const r=p.receipt;if(r?.schema!=='hub-subject-profile-receipt.v1'||r.confirmationHash!==p.hash||r.studyId!==p.study.id||!id(r.taskId)||!id(r.fileId)||!Array.isArray(r.subjects)||r.subjects.length!==p.rows.length||r.subjects.some(s=>!id(s.id)||!codes.has(s.subjectCode)||!hash(s.profileHash)||!Number.isFinite(Date.parse(s.profileUpdatedAt))))fail();}else if(p.receipt)fail();return p;
}

const profileHeaders='首张工作表的表头需有“被试编号”和“首发年龄”';
export function profileUploadHint(files){
  return files.length===1&&/\.xlsx$/i.test(files[0].name)
    ?'如导入被试档案，'+profileHeaders+'。'
    :'';
}
export function profilePreparationMessage(error){
  return error.code==='PROFILE_IMPORT_ROUTE_UNSUPPORTED'
    ?'未能识别档案。'+profileHeaders+'。请核对原始记录后重新上传，请勿推算首发年龄。'
    :error.message;
}

// Reconcile a lost response with a single read. Never replay the upload or
// confirmation and never substitute another attempt on the same sheet.
export async function profileReceipt({client,sessionId,preflight,marker}){
 if(!id(marker.requestKey)||marker.preflightId!==preflight.id||!id(marker.studyId))throw Error('导入记录与当前文件不符，请核对原操作。');
 const result=await client.get('/sessions/'+sessionId+'/profile-imports/receipts/'+marker.requestKey);
 if(result?.found===false)return null;
 if(result?.found!==true||result.item?.requestKey!==marker.requestKey)throw Error('返回结果与原操作不一致。');
 return assertProfileImport(result.item,{studyId:marker.studyId,preflightId:preflight.id,preflightVersion:preflight.version});
}
