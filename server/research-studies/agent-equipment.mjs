import {randomUUID} from 'node:crypto';
import {hashText} from '../../scripts/knowledge-ai-contract.mjs';

// One immutable registration per active project. Only the fixed placeholder lives
// in K01. No device fields in Markdown, chunks, embedding requests or AI tooling.
const marker='rh-equipment-v1',prefix='rh-equipment-',title='项目设备登记';
const contentMd='请核对本研究的设备登记。变更时请移入回收站后重新登记。';
const submit='submit_agent_equipment',approve='approve_agent_equipment',withdraw='withdraw_agent_equipment';
const scope=u=>({tenantId:u.tenantId,studyGroupId:u.studyGroupId,researchProjectId:u.researchProjectId});
const shared=u=>({...scope(u),visibility:'tenant',ownerAccountId:null});
const scoped=u=>u&&u.role!=='platform_admin'&&[u.accountId,...Object.values(scope(u))].every(x=>typeof x==='string'&&x.length>0);
const same=(actual,expected)=>Object.entries(expected).every(([k,v])=>actual?.[k]===v);
const belongs=(doc,u)=>scoped(u)&&doc?.id?.startsWith(prefix)&&doc.metadataSource===marker&&
 doc.tenantId===u.tenantId&&doc.studyGroupId===u.studyGroupId&&doc.kbId===doc.kb?.id&&same(doc.kb,shared(u));
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fields=['model','capture','mode','validUntil','simulation'];
function registration(input){
 if(!exact(input,fields))return null;
 const {model,capture,mode,validUntil,simulation}=input;
 if(typeof simulation!=='boolean'||typeof model!=='string'||model.length>48||
    !/^[A-Za-z0-9][A-Za-z0-9+.-]*(?: [A-Za-z0-9][A-Za-z0-9+.-]*){0,3}$/.test(model)||
    !/[A-Za-z]/.test(model)||/\d{6}|\.[a-z]{2,}$/i.test(model)||(!simulation&&/^SYN[- ]/i.test(model))||
    !['静息态脑电','事件相关电位','静息态脑电和事件相关电位'].includes(capture)||!['现场','远程','现场和远程'].includes(mode)||
    typeof validUntil!=='string'||!/^\d{4}-\d\d-\d\d$/.test(validUntil))return null;
 const date=new Date(validUntil+'T00:00:00Z');
 if(Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==validUntil)return null;
 return {model,capture,mode,validUntil,simulation};
}
const inDate=(data,now)=>new Date(now).getTime()<=Date.parse(data.validUntil+'T23:59:59.999+08:00');
// The opaque id submitted by K01's normal review button binds the entire version.
// No editing/reapproving in place, even on withdrawal. A replacement gets a new id.
const fingerprint=(doc,data,u)=>hashText(JSON.stringify([marker,...Object.values(scope(u)),doc.kbId,doc.createdBy,doc.version,data]));
const candidates=(tx,user)=>tx.knowledgeDoc.findMany({
 where:{tenantId:user.tenantId,studyGroupId:user.studyGroupId,kb:shared(user),trashedAt:null,metadataSource:marker},
 include:{kb:true},take:2,
});
async function receipt(tx,u,doc,action,digest,data){
 const meta={schemaVersion:marker,kbId:doc.kbId,version:doc.version,digest,updatedAt:doc.updatedAt.toISOString()};
 if(action===submit)meta.registration=data;
 await tx.auditLog.createMany({data:{...scope(u),accountId:u.accountId,action,target:doc.id,meta}});
}

async function inspect(tx,u,doc,now){
 if(!belongs(doc,u)||doc.parentId!==null||doc.version!==1||doc.title!==title||doc.contentMd!==contentMd||doc.trashedAt||
    !doc.createdBy||doc.updatedBy!==doc.createdBy||doc.safetyLevel!=='allow'||!Array.isArray(doc.safetyCodes)||doc.safetyCodes.length)return null;
 const logs=await tx.auditLog.findMany({where:{...scope(u),target:doc.id,action:{in:[submit,approve,withdraw]}},
  select:{action:true,accountId:true,meta:true},take:4});
 const initial=logs.find(row=>row.action===submit),approval=logs.find(row=>row.action===approve),revoked=logs.find(row=>row.action===withdraw);
 const data=registration(initial?.meta?.registration);
 if(!data||initial.accountId!==doc.createdBy||logs.length!==1+Number(!!approval)+Number(!!revoked))return null;
 const digest=fingerprint(doc,data,u);
 if(!doc.id.endsWith('-'+digest)||logs.some(row=>!row.accountId||!same(row.meta,{schemaVersion:marker,kbId:doc.kbId,version:doc.version,digest}))||
    approval?.accountId===doc.createdBy||revoked&&!approval)return null;
 const current=revoked??approval??initial;
 const published=!!approval&&!revoked;
 if(current.meta.updatedAt!==doc.updatedAt.toISOString()||doc.reviewed!==published||doc.status!==(published?'published':'draft'))return null;
 const state=revoked?'withdrawn':!inDate(data,now)?'expired':published?'verified':'pending';
 return {digest,data,state};
}

// Enforce current K01 project access when no runtime adapter was supplied.
// Tenant administrators follow the same active-parent check as native K01.
async function canRead(tx,u){
 const {tenantId,studyGroupId,researchProjectId}=scope(u);
 if(!Number.isSafeInteger(u.authVersion)||!u.role)return false;
 const account=await tx.account.findFirst({where:{id:u.accountId,tenantId,status:'active',role:u.role,authVersion:u.authVersion,tenant:{status:'active'}},select:{id:true,isTenantAdmin:true}});
 if(!account)return false;
 if(u.role==='tenant_admin')return u.isTenantAdmin===true&&account.isTenantAdmin===true&&!!await tx.researchProject.findFirst({
  where:{id:researchProjectId,tenantId,studyGroupId,status:'active',studyGroup:{tenantId,status:'active'}},select:{id:true},
 });
 const member={tenantId,studyGroupId,accountId:u.accountId,status:'active'};
 const group=await tx.studyGroupMembership.findFirst({where:{...member,studyGroup:{tenantId,status:'active'},role:{tenantId,status:'active'}},select:{role:{select:{menuPermissions:true}}}});
 const menus=group?.role?.menuPermissions;
 if(!Array.isArray(menus)||!menus.some(x=>x==='*'||x==='knowledge'))return false;
 return !!await tx.researchProjectMembership.findFirst({where:{...member,researchProjectId,researchProject:{tenantId,studyGroupId,status:'active'}},select:{id:true}});
}

// Call inside the same authorization transaction that checks the selected study.
export async function readAgentEquipment(tx,user,{now=new Date(),authorize}={}){
 if(!scoped(user)||(!authorize&&!await canRead(tx,user)))return {state:'restricted'};
 const rows=await candidates(tx,user);
 if(!rows.length)return {state:'missing'};
 for(const doc of rows){
  if(!belongs(doc,user))return {state:'restricted'};
  if(authorize&&!same(await authorize(user,doc.kbId,tx),{id:doc.kbId,...shared(user)}))return {state:'restricted'};
 }
 if(rows.length>1)return {state:'ambiguous'};
 const [doc]=rows,record=await inspect(tx,user,doc,now);
 if(record?.state!=='verified')return {state:record?.state==='expired'?'expired':'unverified'};
 return {state:'verified',device:'脑电',...record.data,source:{docId:doc.id,kbId:doc.kbId,version:doc.version,digest:record.digest}};
}

// The controller locks current knowledge and project access and requires
// knowledge.edit. The only write here is this fixed, unreviewed submission.
export async function submitAgentEquipment(tx,user,input,services,error,now=new Date()){
 if(!scoped(user)||!services?.authorize)throw error('EQUIPMENT_SCOPE','请先进入有权使用的研究共享库。',403);
 if(!exact(input,fields)&&!exact(input,[...fields,'kbId']))throw error('EQUIPMENT_INPUT','请核对设备登记字段。',400);
 let {kbId='',...raw}=input;
 const data=registration(raw);
 if(!data||!inDate(data,now))throw error('EQUIPMENT_INPUT','请核对型号、采集条件、使用范围和有效日期。',400);
 if(kbId===''){
  const bases=await tx.knowledgeBase.findMany({where:shared(user),select:{id:true},take:2});
  if(bases.length!==1)throw error('EQUIPMENT_SHARED_REQUIRED',bases.length?'请选择本研究的一个共享库。':'请联系管理员为本研究建立共享库。');
  kbId=bases[0].id;
 }
 if(typeof kbId!=='string'||!/^[-A-Za-z0-9_]{1,160}$/.test(kbId))throw error('EQUIPMENT_INPUT','请选择本研究的共享库。',400);
 const kb=await services.authorize(user,kbId,tx);
 if(!same(kb,{id:kbId,...shared(user)}))throw error('EQUIPMENT_SCOPE','请选择本研究的共享库。',403);
 if(services.assess(JSON.stringify(data)).level!=='allow')throw error('EQUIPMENT_INPUT','请仅填写设备型号和采集条件。',400);
 const rows=await candidates(tx,user);
 if(rows.length){
  const [doc]=rows;
  if(rows.length===1&&doc.createdBy===user.accountId&&doc.kbId===kbId){
   const record=await inspect(tx,user,doc,now);
   if(['pending','verified'].includes(record?.state)&&same(record.data,data))return {state:record.state,docId:doc.id,kbId,version:doc.version};
  }
  throw error('EQUIPMENT_EXISTS','已有设备登记。如需变更，请联系管理员核对原登记并移入回收站后再提交。');
 }
 const doc={tenantId:user.tenantId,studyGroupId:user.studyGroupId,kbId,parentId:null,metadataSource:marker,title,contentMd,
  reviewed:false,status:'draft',version:1,createdBy:user.accountId,updatedBy:user.accountId,safetyLevel:'allow',safetyCodes:[]};
 const digest=fingerprint(doc,data,user);
 const order=await tx.knowledgeDoc.aggregate({where:{kbId,parentId:null,trashedAt:null},_max:{order:true}});
 const created=await tx.knowledgeDoc.create({data:{...doc,id:prefix+randomUUID()+'-'+digest,order:(order._max.order??-1)+1}});
 await receipt(tx,user,created,submit,digest,data);
 return {state:'pending',docId:created.id,kbId,version:created.version};
}

export function protectEquipmentReview(service,ForbiddenException){
 const {getDoc,reviewDoc,updateDoc,tree,listBases,documentOptions}=service;
 const matches=id=>typeof id==='string'&&id.startsWith(prefix);
 // Registrations are always independent root records, never editable articles
 // or containers. Native read/write checks remain unchanged for all other IDs.
 const checkParent=dto=>{
  if(matches(dto?.parentId))throw new ForbiddenException('设备登记下不能添加文章，请选择知识库或其他文章。');
 };
 for(const method of ['createDoc','createAgentDoc','importDoc','enqueueImportFile']){
  const original=service[method];
  if(typeof original!=='function')continue;
  service[method]=async function(user,input,...rest){
   checkParent(input);
   return original.call(this,user,input,...rest);
  };
 }
 service.documentOptions=async function(user){
  const options=await documentOptions.call(this,user);
  return options.filter(row=>!matches(row.id));
 };
 service.tree=async function(user,kbId){
  const nodes=await tree.call(this,user,kbId);
  for(const row of nodes){
   if(!matches(row.id))continue;
   const doc=await this.getDoc(user,row.id);
   row.equipmentState=doc.equipment?.state??'unverified';
   row.reviewed=doc.reviewed;
   row.status=doc.status;
  }
  return nodes;
 };
 service.listBases=async function(user){
  const bases=await listBases.call(this,user);
  if(!scoped(user))return bases;
  // Native unreviewedCount includes withdrawn and expired drafts. Only adjust
  // counts for registrations in this reader's visible shared project bases.
  const visible=bases.filter(kb=>same(kb,shared(user))&&kb.unreviewedCount>0);
  if(!visible.length)return bases;
  const db=this.scopedDb(user);
  const docs=await db.knowledgeDoc.findMany({where:{
   tenantId:user.tenantId,studyGroupId:user.studyGroupId,kb:shared(user),kbId:{in:visible.map(kb=>kb.id)},
   metadataSource:marker,reviewed:false,trashedAt:null,
  },include:{kb:true}});
  for(const doc of docs){
   const base=visible.find(kb=>kb.id===doc.kbId);
   if(base&&matches(doc.id)&&(await inspect(db,user,doc,new Date()))?.state!=='pending')base.unreviewedCount=Math.max(0,base.unreviewedCount-1);
  }
  return bases;
 };
 service.updateDoc=async function(user,id,...rest){
  checkParent(rest[0]);
  if(matches(id))throw new ForbiddenException('设备登记不可直接编辑。请移入回收站后重新登记。');
  return updateDoc.call(this,user,id,...rest);
 };
 service.getDoc=function(user,id){
  if(!matches(id))return getDoc.call(this,user,id);
  const scoped=Object.create(this);
  // Native resourceDoc runs this read under the original K01 authorization
  // lock. Only the separate UI field carries details, never the model's body.
  scoped.requireVisibleDoc=async(actor,key,tx)=>{
   const doc=await this.requireVisibleDoc(actor,key,tx);
   const record=await inspect(tx,actor,doc,new Date());
   return {...doc,equipment:record?{device:'脑电',...record.data,state:record.state}:null};
  };
  return getDoc.call(scoped,user,id);
 };
 service.reviewDoc=function(user,id,reviewed){
  if(!matches(id))return reviewDoc.call(this,user,id,reviewed);
  const scoped=Object.create(this);
  scoped.withMutation=(actor,fn)=>this.withMutation(actor,async tx=>{
   const doc=await this.requireVisibleDoc(actor,id,tx);
   if(!belongs(doc,actor)||actor.role!=='tenant_admin'||!Number.isSafeInteger(actor.authVersion)||
      !await tx.account.findFirst({where:{id:actor.accountId,tenantId:actor.tenantId,role:'tenant_admin',status:'active',authVersion:actor.authVersion,tenant:{status:'active'}},select:{id:true}}))
    throw new ForbiddenException('当前账号无权审核该登记。');
   if(reviewed&&(doc.createdBy===actor.accountId||doc.updatedBy===actor.accountId))
    throw new ForbiddenException('请由另一位有权管理员独立核对设备登记。');
   const record=await inspect(tx,actor,doc,new Date());
   if(reviewed===true){
    const rows=await candidates(tx,actor);
    if(record?.state!=='pending'||rows.length!==1||rows[0].id!==id)throw new ForbiddenException('登记已变化、重复或失效，请核对后重新登记。');
   }else if(reviewed!==false||!doc.reviewed)throw new ForbiddenException('审核状态已变化，请重新核对。');
   const updated=await fn(tx);
   await receipt(tx,actor,updated,reviewed?approve:withdraw,record?.digest??'invalid');
   return updated;
  });
  return reviewDoc.call(scoped,user,id,reviewed);
 };
}
