// A02 verifies the fixed report again for each panel. Start the next panel
// after the previous one releases its transaction. Never cache a permission
// result or queue a user write behind background work.
export function createReportReads(){
 let tail=Promise.resolve();
 return (client,canProceed)=>({
  ...client,
  get(path,...args){
   if(!path.startsWith('/research-assets/'))return client.get(path,...args);
   const read=tail.then(()=>{
    if(canProceed&&!canProceed())throw new Error('当前报告权限需要重新核对。');
    return client.get(path,...args);
   });
   tail=read.catch(()=>{});
   return read;
  }
 });
}
