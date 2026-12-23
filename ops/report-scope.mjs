import {ensure,readCase,assess} from './report-evidence.mjs';
// One audit target, pinned by the digest of the live G02 reservation, original
// report version, study, subject account and tenant. No identifiers in output.
export async function inspectPaired(tx,tenantId){
 const at=new Date('2026-12-22T15:35:59.030Z');
 const list=await tx.tokenQuotaReservation.findMany({
  where:{tenantId,createdAt:at,reservedTokens:8480n,requestKey:{startsWith:'report-qa:'}},
  select:{id:true},take:2
 });
 ensure(list.length===1,'AMBIGUOUS_TARGET');
 const item=await readCase(tx,tenantId,list[0].id);
 const v=assess(item);
 ensure(v.binding==='5931124821b645ec020ee82ee7b8f7b47d8f8eeebd3073bef4d6476762f8af72'&&
  v.at===at.toISOString()&&v.amount==='8480'&&v.version===1&&v.firstResponseMs===483,'SCOPE_MISMATCH');
 return {item,preview:v};
}
