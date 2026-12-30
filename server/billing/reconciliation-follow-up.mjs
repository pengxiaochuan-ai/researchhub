// Advisory dates only. Expiry never establishes usage and cannot release a hold.
const day=86400000;
export function reconciliationFollowUp({row,live,canSettle},actorId,now){
 if(!['active','reconciliation_required'].includes(row.status)||live)return null;
 const created=+row.createdAt;
 if(!Number.isFinite(created)||!Number.isFinite(now)||created>now)return null;
 const ageDays=Math.floor((now-created)/day),overdue=now-created>7*day;
 return {ageDays,overdue,own:actorId===row.accountId,
  owner:canSettle?'independent_admin':'platform_admin',
  nextCheckAt:new Date(created+(overdue?ageDays+1:7)*day).toISOString()};
}

export async function reconciliationEvidence(tx,row){
 const {evidenceFor}=await import('../platform/provider-evidence.mjs');
 const {summary,conflict,verified}=await evidenceFor(tx,row);
 return {references:summary.references.length,receiptRecorded:Boolean(verified),conflict,
  advance:/^[1-9]\d{0,19}$/.test(summary.advance)?summary.advance:null};
}
