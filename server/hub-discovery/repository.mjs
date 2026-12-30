import {createResearchDirectory} from '../research-studies/directory.mjs';
import {fail} from './contract.mjs';
export async function scope(tx,{tenantId,hubKey,user,admin=false,write=false}){
 await tx.$executeRaw`SELECT set_config('app.tenant_id',${tenantId},true),set_config('app.hub_key',${hubKey},true),set_config('app.account_id',${user?.accountId??''},true),set_config('app.auth_version',${String(user?.authVersion??'')},true)`;
 if(write){await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${'wp01:official'},0))`;await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${'wp01:tenant:'+tenantId},0))`;}
 const h=await tx.$queryRaw`SELECT 1 FROM rh_hub.hub h JOIN public.tenant t ON t.id=h.tenant_id WHERE h.tenant_id=${tenantId} AND h.hub_key=${hubKey} AND h.status='active' AND t.status='active'`;if(!h.length)fail(404,'DISCOVERY_HUB_NOT_FOUND','该领域尚未开放。');
 if(user){if(user.tenantId!==tenantId||!Number.isSafeInteger(user.authVersion))fail(401,'DISCOVERY_LOGIN_REQUIRED','请重新登录。');const account=await tx.account.findFirst({where:{id:user.accountId,tenantId,status:'active',authVersion:user.authVersion,tenant:{status:'active'}},select:{id:true,isTenantAdmin:true}});if(!account)fail(401,'DISCOVERY_LOGIN_REQUIRED','请重新登录。');if(admin){const a=await tx.$queryRaw`SELECT 1 FROM rh_admission.application WHERE tenant_id=${tenantId} AND hub_key=${hubKey} AND account_id=${user.accountId} AND status='approved'`;if(account.isTenantAdmin!==true||!a.length)fail(403,'DISCOVERY_ADMIN_REQUIRED','当前账号无权维护展示内容。');}}else if(admin||write)fail(401,'DISCOVERY_LOGIN_REQUIRED','请先登录。');
}
export async function installed(tx){const [r]=await tx.$queryRaw`SELECT to_regclass('rh_hub_discovery.entry') IS NOT NULL AS ready`;if(!r?.ready)fail(503,'DISCOVERY_NOT_CONFIGURED','当前内容服务尚未配置，请联系管理员。');}
export async function rows(tx,s,kind,{admin=false}={}){return tx.$queryRaw`SELECT * FROM rh_hub_discovery.entry WHERE tenant_id=${s.tenantId} AND hub_key=${s.hubKey} AND kind=${kind} AND (${admin} OR publication_status='published') ORDER BY updated_at DESC,id`;}
export async function one(tx,s,kind,id,{lock=false}={}){const sql=lock?'SELECT * FROM rh_hub_discovery.entry WHERE tenant_id=$1 AND hub_key=$2 AND kind=$3 AND id=$4 FOR UPDATE':'SELECT * FROM rh_hub_discovery.entry WHERE tenant_id=$1 AND hub_key=$2 AND kind=$3 AND id=$4';const r=await tx.$queryRawUnsafe(sql,s.tenantId,s.hubKey,kind,id);return r[0]??null;}
export async function follows(tx,s,user){if(!user)return new Set();const r=await tx.$queryRaw`SELECT entry_id FROM rh_hub_discovery.follow WHERE tenant_id=${s.tenantId} AND hub_key=${s.hubKey} AND account_id=${user.accountId} AND followed=true`;return new Set(r.map(x=>x.entry_id));}
export async function assertStudy(tx,s,id){const [r]=await tx.$queryRaw`SELECT rh_hub_discovery.study_visible(${s.tenantId},${s.hubKey},${id}) AS visible`;if(!r?.visible)fail(403,'DISCOVERY_STUDY_NOT_AUTHORIZED','该研究未满足当前领域的展示授权条件。');}
export async function save(tx,s,kind,id,row){await tx.$executeRaw`INSERT INTO rh_hub_discovery.entry(tenant_id,hub_key,kind,id,version,publication_status,payload,study_id,authorization_ref,updated_at) VALUES(${s.tenantId},${s.hubKey},${kind},${id},${row.version},${row.publication_status},${JSON.stringify(row.payload)}::jsonb,${row.study_id},${JSON.stringify(row.authorization_ref)}::jsonb,${row.updated_at}) ON CONFLICT(tenant_id,hub_key,kind,id) DO UPDATE SET version=EXCLUDED.version,publication_status=EXCLUDED.publication_status,payload=EXCLUDED.payload,study_id=EXCLUDED.study_id,authorization_ref=EXCLUDED.authorization_ref,updated_at=EXCLUDED.updated_at`;}
export async function audit(tx,s,user,kind,id,action,reason,row){await tx.$executeRaw`INSERT INTO rh_hub_discovery.audit(tenant_id,hub_key,kind,entry_id,actor_id,actor_auth_version,action,reason,version,snapshot) VALUES(${s.tenantId},${s.hubKey},${kind},${id},${user.accountId},${user.authVersion},${action},${reason},${row.version},${JSON.stringify(row)}::jsonb)`;}
export async function setFollow(tx,s,user,id,followed){await tx.$executeRaw`INSERT INTO rh_hub_discovery.follow(tenant_id,hub_key,kind,entry_id,account_id,followed) VALUES(${s.tenantId},${s.hubKey},'opportunities',${id},${user.accountId},${followed}) ON CONFLICT(tenant_id,hub_key,entry_id,account_id) DO UPDATE SET followed=EXCLUDED.followed,updated_at=now()`;}
export async function canManage(tx,s,user){if(!user)return false;const [row]=await tx.$queryRaw`SELECT rh_hub_discovery.current_admin(${s.tenantId},${s.hubKey}) AS allowed`;return row?.allowed===true;}

// Reuse the caller's authorized transaction. Return only studies that are
// accessible in the personal directory and eligible under this hub's policy.
export async function studyOptions(tx,s,user,q){
 const actor=await tx.account.findFirst({where:{tenantId:s.tenantId,id:user.accountId,status:'active',authVersion:user.authVersion},
  select:{role:true,isTenantAdmin:true}});
 if(actor?.role!=='tenant_admin'||!actor.isTenantAdmin)fail(403,'DISCOVERY_ADMIN_REQUIRED','当前账号无权维护展示内容。');
 const directory=createResearchDirectory({transact:(principal,fn)=>fn(tx,principal)});
 const items=[];
 let cursor;
 do{
  const page=await directory.list({...user,...actor},{q,limit:'100',...(cursor?{cursor}:{})});
  const candidates=page.items.filter(item=>item.studyId&&item.capabilities.canOpenStudy);
  if(candidates.length){
   const allowed=await tx.$queryRaw`SELECT id FROM unnest(${candidates.map(item=>item.studyId)}::text[]) AS item(id)
    WHERE rh_hub_discovery.study_visible(${s.tenantId},${s.hubKey},id)`;
   const ids=new Set(allowed.map(row=>row.id));
   for(const item of candidates)if(ids.has(item.studyId))items.push({id:item.studyId,title:item.title});
  }
  cursor=page.nextCursor;
 }while(cursor&&items.length<100);
 return {items:items.slice(0,100)};
}
