import test from 'node:test';
import assert from 'node:assert/strict';
import {createGovernanceAudit} from './service.mjs';
import {resolveAuditLabels} from './object-labels.mjs';

const principal={tenantId:'t',accountId:'admin',authVersion:1,role:'tenant_admin'};
const actor={...principal,id:'admin',status:'active',isTenantAdmin:true,tenant:{status:'active'}};
const accountReceipt={schemaVersion:'researchhub.account-status.receipt.v1',targetAccountId:'sample',result:{id:'sample',status:'disabled'}};
const row=(action,target,extra={})=>({id:'log',tenantId:'t',accountId:'admin',action,target,createdAt:new Date(0),...extra});
const study={studyGroupId:'g',researchProjectId:'p'};
function createDb(rows){
 const hits={accounts:0,project:0};
 const db={
  auditLog:{findMany:async()=>rows,count:async()=>rows.length,findFirst:async()=>rows[0]},
  account:{
   findFirst:async()=>actor,
   findMany:async({where,select})=>{
    hits.accounts++;
    assert.equal(where.tenantId,'t');
    assert.ok(where.NOT);
    assert.deepEqual(select,{id:true,displayName:true});
    assert.equal(new Set(where.id.in).size,where.id.in.length);
    assert(!where.id.in.includes('SECRET'));
    return [{id:'admin',displayName:'租户管理员'},{id:'sample',displayName:'合成测试账号'},{id:'mail',displayName:'user@example.test'},{id:'opaque',displayName:'4d11836f-e733-47b0-8593-287fded5fc12'}].filter(x=>where.id.in.includes(x.id));
   }
  },
  $queryRaw:async (parts,...args)=>{
   const sql=parts.join('?');
   assert.equal(args[0],'t');
   if(sql.includes('rh_admission.application'))return [{id:'application',account_id:'sample'}];
   if(sql.includes('rh_academic.content'))return [{id:'article',title:'科研交流会'}];
   hits.project++;
   assert.match(sql,/g\."tenantId"=p\."tenantId"/);
   assert.match(sql,/p\.status='active'/);
   assert.match(sql,/g\.status='active'/);
   assert.match(sql,/o\.action='intent.delete'/);
   assert.deepEqual([...new Set(args[1])],args[1]);
   return [{kind:'project',gid:'g',id:'p',title:'多模态研究'},{kind:'intent',gid:'g',id:'draft',title:'草稿对应课题'}];
  }
 };
 return {db,hits};
}

test('one account and one project lookup per page, scope enforced and patient/session targets omitted',async()=>{
 const rows=[
  row('login','SECRET@example.test'),
  row('update_account','other@example.test',{meta:accountReceipt}),
  row('hub.acceptance.g03.disabled_fixture','sample'),
  row('create_subject','SECRET',study),
  row('researchhub.subject.create','SECRET',study),
  row('knowledge_session_create','private:SECRET',{studyGroupId:'g'}),
  row('pi_project_member_change','sample',study)
 ];
 const {db,hits}=createDb(rows);
 const labels=await resolveAuditLabels(db,'t',rows);
 assert.deepEqual(labels.map(x=>x.objectLabel),['账号 · 租户管理员','账号 · 合成测试账号','账号 · 合成测试账号',
  '多模态研究 · 受试者记录','多模态研究 · 受试者记录','岐研 AI 对话 · 租户管理员','多模态研究 · 账号 · 合成测试账号']);
 assert(labels.every(x=>x.actorLabel==='租户管理员'));
 assert.deepEqual(hits,{accounts:1,project:1});
});

test('unknown, mismatched, unverified or opaque targets cannot reveal the actor as an object or leak an identifier',async()=>{
 const rows=[
  row('update_account','sample',{meta:{...accountReceipt,result:{id:'other'}}}),
  row('hub.token.account_quota_changed','mail'),
  row('researchhub.feature_access','opaque'),
  row('unknown','SECRET'),
  row('create_subject','SECRET',{...study,studyGroupId:'another'}),
  row('researchhub.intent.update','draft',{studyGroupId:'different'}),
  row('researchhub.study.create','draft',{...study,researchProjectId:'foreign'}),
  row('hub.academic.delete','deleted')
 ];
 const {db}=createDb(rows);
 const labels=await resolveAuditLabels(db,'t',rows);
 for(const {objectLabel} of labels){
  assert.doesNotMatch(objectLabel,/账号 · |@|SECRET|多模态研究|草稿对应课题|租户管理员|4d11836f/);
  assert.match(objectLabel,/不可用|未记录/);
 }
});

test('admission and publication names come from their target, never from free text in the audit',async()=>{
 const {db}=createDb([]);
 const labels=await resolveAuditLabels(db,'t',[
  row('hub.admission.approve','application',{meta:{title:'SECRET'}}),
  row('hub.academic.publish','article',{meta:{title:'SECRET'}}),
  row('researchhub.intent.create','draft')
 ]);
 assert.deepEqual(labels.map(x=>x.objectLabel),['加入申请 · 合成测试账号','科研交流会','草稿对应课题']);
});

test('list and detail display the same name, select metadata but never return it',async()=>{
 const {db}=createDb([row('knowledge_session_create','context:SECRET',{meta:{notes:'SECRET',requestKey:'SECRET'}})]);
 const service=createGovernanceAudit({transact:async(p,cb)=>cb(db),normalize:()=>({})});
 const list=await service.list(principal);
 const detail=await service.detail(principal,'log');
 assert.equal(list.items[0].objectLabel,detail.objectLabel);
 assert.match(detail.objectLabel,/岐研 AI 对话/);
 assert.doesNotMatch(JSON.stringify([list,detail]),/SECRET|example\.test/);
});

test('legacy account mutations use matching tenant username internally without showing login information',async()=>{
 const tx={account:{findMany:async({where,select})=>{
  assert.equal(where.tenantId,'t');
  assert.ok(where.NOT);
  assert.deepEqual(where.OR[1],{username:{in:['alpha@example.test']}});
  assert.equal(select.username,true);
  return [{id:'a',displayName:'科研成员',username:'alpha@example.test'}];
 }}};
 const labels=await resolveAuditLabels(tx,'t',['create_account','reset_password','update_account'].map(a=>row(a,'alpha@example.test')));
 assert(labels.every(r=>r.objectLabel==='账号 · 科研成员'));
 assert(!JSON.stringify(labels).includes('@'));
});

test('membership and billing records bind to the affected account and validated project',async()=>{
 const {db}=createDb([]);
 db.tokenQuotaReservation={findMany:async({where,select})=>{
  assert.deepEqual(where,{tenantId:'t',id:{in:['reservation']}});
  assert.deepEqual(select,{id:true,accountId:true});
  return [{id:'reservation',accountId:'sample'}];
 }};
 const labels=await resolveAuditLabels(db,'t',[
  row('create_research_project','p',{studyGroupId:'g'}),
  row('assign_research_project_member','p:sample',{studyGroupId:'g'}),
  row('assign_research_project_member','p:sample',{studyGroupId:'foreign'}),
  row('hub.token.reconciled','reservation',{meta:{affectedAccountId:'admin'}})
 ]);
 assert.deepEqual(labels.map(r=>r.objectLabel),['多模态研究','多模态研究 · 账号 · 合成测试账号','账号 · 合成测试账号','Token 用量 · 合成测试账号']);
});

test('guide usage ties receipts and settlement to the reservation owner without exposing raw provider details',async()=>{
 const receipt={provider:'deepseek',state:'complete',httpStatus:200,redirected:false,responseId:'SECRET',
  usage:{promptTokens:20,completionTokens:6,totalTokens:26}};
 for(const [kind,name,result] of [['receipt','收到操作指导识别用量回执','已收到完整用量'],['settled','完成操作指导识别用量结算','已结算']]){
  const action='hub.guide.intent.'+kind;
  const log=row(action,'hold',{meta:{reservationId:'hold',providerReceipt:receipt,usageId:'SECRET',inputHash:'SECRET',totalTokens:26}});
  const {db}=createDb([log]);
  db.tokenQuotaReservation={findMany:async({where})=>{assert.equal(where.tenantId,'t');assert.deepEqual(where.id.in,['hold']);return [{id:'hold',accountId:'sample'}];}};
  const service=createGovernanceAudit({transact:(_p,fn)=>fn(db),normalize:()=>({})});
  const listed=(await service.list(principal)).items[0];
  assert.equal(listed.actionLabel,name);assert.equal(listed.result,result);
  assert.equal(listed.objectLabel,'Token 用量 · 合成测试账号');
  const detail=await service.detail(principal,log.id);
  assert.equal(detail.evidence.fields[0].value,'26 Token');
  assert(!JSON.stringify(detail).includes('SECRET'));assert.deepEqual(detail.evidence.changes,[]);
  log.meta.reservationId='other';assert.equal((await service.detail(principal,log.id)).evidence.status,'unavailable');
 }
});
