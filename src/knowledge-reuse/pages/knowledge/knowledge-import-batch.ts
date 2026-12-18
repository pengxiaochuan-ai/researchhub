export const rejectionReasons={
  format:'文件格式与扩展名不一致，请核对原件并重新导出。',
  unsafe:'未通过文件格式安全检查，请核对原件是否完整且为受支持的文件。',
  empty:'文件为空或大小无效，请重新选择完整文件。',
  size:'超过单文件 100 MiB 限制，请分拆后再导入。',
  unsupported:'文献库不支持此格式，请核对文件类型。',
  other:'上传校验未通过，请核对原件与当前资料库权限。',
};
export type RejectedImport = {filename:string;reason:keyof typeof rejectionReasons};
export type RecentBatch = {taskIds:string[]; filenames:Record<string,string>; skipped:string[]; rejected?:RejectedImport[]};

// Pre-queue rejections have no task to re-fetch. Retain a safe category only.
export function rejectedImport(filename:string,error?:string):RejectedImport{
  const reason=error?.includes('文件签名不一致')?'format':
    error?.includes('安全文件格式')||error?.includes('可执行文件签名')?'unsafe':
    error?.includes('文件为空或大小无效')||error==='附件内容为空'?'empty':
    error?.includes('超过单文件 100 MiB')?'size':
    error?.includes('文献知识库支持')?'unsupported':'other';
  return {filename:localImportName(filename),reason};
}

export function localImportName(name:string){
  return name.split(/[\\/]/).at(-1)?.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,'').trim().slice(0,255) || '未命名文件';
}

// Only equal size and extension need content comparisons. Hash one file at
// a time, and never store the digest or send it to a separate service.
export async function prepareImportBatch(files:File[]){
  const keyed = files.map(file=>file.size+':'+(/\.([a-z0-9]{1,8})$/i.exec(file.name)?.[1]?.toLowerCase()||''));
  const seen = new Map<string,string>();
  const selected:File[]=[], names:string[]=[], skipped:string[]=[];
  let unchecked=false;
  for (const [i,file] of files.entries()){
    const name=localImportName(file.name);
    const label=files.some((other,j)=>j!==i&&localImportName(other.name)===name)?name+'（文件 '+(i+1)+'）':name;
    if(files.length<=20&&file.size>0&&file.size<=100*1024*1024&&keyed.indexOf(keyed[i])!==keyed.lastIndexOf(keyed[i])){
      try{
        const hash=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
        const key=keyed[i]+':'+Array.from(new Uint8Array(hash)).join(',');
        const prior=seen.get(key);
        if(prior){skipped.push(label+' 与 '+prior+' 内容相同，已跳过。');continue;}
        seen.set(key,label);
      }catch{unchecked=true;}
    }
    selected.push(file);names.push(label);
  }
  return {selected,names,skipped,unchecked};
}

// Recover display names and fixed pre-queue reasons only from this tab's existing, scope-keyed upload record.
// Document ids and progress are always read from the authenticated status API.
export function parseRecentBatch(value:string|null):RecentBatch|null{
  if(!value||value.length>60000)return null;
  try {
    const {taskIds,filenames,skipped,rejected=[]}=JSON.parse(value);
    if(!Array.isArray(taskIds)||!Array.isArray(rejected)||taskIds.length+rejected.length<1||taskIds.length+rejected.length>20||
      !rejected.every(r=>typeof r?.filename==='string'&&r.filename.trim()&&r.filename.length<=500&&typeof r.reason==='string'&&Object.hasOwn(rejectionReasons,r.reason))||
      new Set(taskIds).size!==taskIds.length||
      !taskIds.every(id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(id)&&Object.hasOwn(filenames,id)&&typeof filenames[id]==='string'&&filenames[id].length<=500))return null;
    return {taskIds,...(rejected.length?{rejected:rejected.map((r:RejectedImport)=>({filename:localImportName(r.filename),reason:r.reason}))}:{}),
      filenames:Object.fromEntries(taskIds.map(id=>[id,localImportName(filenames[id])])),
      skipped:Array.isArray(skipped)?skipped.filter(v=>typeof v==='string'&&v.length<600).slice(0,19):[]};
  }catch{return null;}
}
