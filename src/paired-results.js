// A response may supply several fields, but never more than one visit.
export function validPairOwners(rows){
 const assignments=new Map(),responses=new Map();
 for(const row of rows){
  for(const c of row.cells){
   if(c.key.endsWith('_change'))continue;
   const visitId=c.key.endsWith('_baseline')?row.visitId:row.followupVisit.visitId;
   const {assignmentId,responseId}=c.source.ref;
   for(const [owners,key] of [[assignments,assignmentId],[responses,responseId]]){
    if(owners.has(key)&&owners.get(key)!==visitId)return false;
    owners.set(key,visitId);
   }
  }
 }
 return true;
}

// The native worker uses Python statistics. Recompute from the two original
// cells, with compensated summation and a scaled norm of centered residuals.
function mean(values){
 let sum=0,correction=0;
 for(const x of values){
  const next=sum+x;
  correction+=Math.abs(sum)>=Math.abs(x)?(sum-next)+x:(x-next)+sum;
  sum=next;
 }
 return (sum+correction)/values.length;
}
function compatible(a,b){
 return a===b||Number.isFinite(a)&&Number.isFinite(b)&&
  Math.abs(a-b)<=8*Number.EPSILON*Math.max(Math.abs(a),Math.abs(b));
}
function verifiedSummary(values,column){
 const sorted=values.filter(x=>x!==null).sort((a,b)=>a-b);
 const n=sorted.length,mid=Math.floor(n/2);
 const center=sorted[mid];
 const deviations=sorted.map(v=>v-center);
 const offset=n?mean(deviations):0;
 const norm=deviations.reduce((acc,v)=>Math.hypot(acc,v-offset),0);
 const stats={observed:n,missing:values.length-n,min:sorted[0]??null,max:sorted.at(-1)??null,
  mean:n?mean(sorted):null,median:!n?null:n%2?sorted[mid]:mean(sorted.slice(mid-1,mid+1)),
  sampleStdDev:n>1?norm/Math.sqrt(n-1):null};
 if(Object.entries(stats).some(([key,value])=>!compatible(value,column[key])))return null;
 const {observed,missing,mean:average,sampleStdDev}=column;
 return {observed,missing,mean:average,sampleStdDev};
}
// Call only after validating the released snapshot, its paired cell references
// and the native worker evidence. The conversation may return summaries only.
export function recomputePaired({key,fieldKey,unit},rows,outputs){
 const values=role=>rows.map(row=>{
   const cell=row.cells.find(c=>c.key===key+'_'+role);
   return cell.missing===null?cell.value:null;
 });
 const a=values('baseline'),b=values('followup');
 const delta=a.map((v,i)=>v===null||b[i]===null?null:b[i]-v);
 const verify=(role,values)=>verifiedSummary(values,outputs.columns[key+'_'+role]);
 const baseline=verify('baseline',a),followup=verify('followup',b),change=verify('change',delta);
 return baseline&&followup&&change?{key,fieldKey,unit,baseline,followup,change}:null;
}

// S06 only. Keep row numbers local to the authorized, ordered snapshot.
// Never return identifiers, response metadata or chart rows in chat payloads.
export function pairedPlots(source,run){
 const {manifest,plan,basis}=source;
 if(!manifest.pairedVisitCode)return null;
 if(run.analysisState==='blocked'||!validPairOwners(manifest.rows))throw Error('配对来源已变化，请核对两次访视。');
 const accepted=run.status==='completed'&&run.reviewStatus==='confirmed';
 const pending=run.status==='needs_review'&&run.reviewStatus==='pending_review';
 if(!accepted&&!pending)return null;
 return plan.definition.variables.map(variable=>{
  const summary=recomputePaired(variable,manifest.rows,run.outputs);
  if(!summary)throw Error('逐行复算与配对统计不一致，请核对原快照和运行。');
  const rows=manifest.rows.map(({cells},i)=>{
   const at=role=>cells.find(c=>c.key===variable.key+'_'+role);
   const reading=role=>{
    const {value,missing}=at(role);
    return {value:missing===null?value:null,missing};
   };
   return {row:i+1,baseline:reading('baseline'),followup:reading('followup'),change:at('change').value};
  });
  return {snapshotId:basis.snapshotId,variable,visitCode:manifest.pairedVisitCode,rows,change:summary.change};
 });
}
