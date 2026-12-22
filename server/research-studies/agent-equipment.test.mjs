import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createKnowledgeServices} from '../research-runtime/knowledge-services.mjs';
import {createResearchPlans} from '../../scripts/research-plan-service.mjs';
import {readAgentEquipment} from './agent-equipment.mjs';

const deps=runtimeDependencies();
const project={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'};
const researcher={...project,role:'researcher',accountId:'owner',authVersion:1,isTenantAdmin:false};
const admin={...researcher,accountId:'reviewer',role:'tenant_admin',isTenantAdmin:true};
const input={model:'SYN-EEG',capture:'静息态脑电',mode:'现场',simulation:true,validUntil:'2099-12-31'};
const permission={menuPermissions:['knowledge','workbench','artifacts'],buttonPermissions:['chat.use','artifact.read','knowledge.edit']};
const has=(value,where)=>Object.entries(where).every(([k,v])=>value[k]===v);

// Use the actual Nest controllers, native knowledge review/visibility and tool
// adapters. The backing transaction only provides synthetic rows, never a model.
async function fixture(){
 const base={...project,id:'shared',visibility:'tenant',ownerAccountId:null,name:'研究共享库'};
 const rows=[],logs=[],bases=[base],role=structuredClone(permission);
 let active=true;
 const account=({where})=>{
  const user=where.id===admin.accountId?admin:researcher;
  return active?{...user,id:user.accountId,status:'active',tenant:{status:'active'}}:null;
 };
 const tx={
  $executeRaw:async()=>1,
  account:{findFirst:account,findUnique:account},studyGroup:{findFirst:()=>({id:project.studyGroupId})},
  studyGroupMembership:{findFirst:()=>({id:'member',role})},researchProject:{findFirst:()=>({id:project.researchProjectId})},
  researchProjectMembership:{findFirst:()=>({id:'membership'})},
  knowledgeBase:{
   findFirst:({where})=>bases.find(b=>b.id===where.id),
   findMany:({where,take})=>where.OR?bases.map(b=>({...b,_count:{docs:rows.length}})):bases.filter(b=>has(b,where)).slice(0,take),
  },
  knowledgeDoc:{
   aggregate:()=>({_max:{order:0}}),
   create:({data})=>{const doc={...data,updatedAt:new Date(),trashedAt:null};rows.push(doc);return {...doc};},
   findMany:({where:{kb,kbId,...scope},take})=>{
    const visible=rows.filter(row=>has(row,scope)&&(!kb||has(base,kb))&&(!kbId||kbId===row.kbId||kbId.in?.includes(row.kbId)));
    return visible.slice(0,take).map(row=>({...row,kb:base}));
   },
   groupBy:()=>[{kbId:base.id,_count:{_all:rows.filter(row=>!row.reviewed&&!row.trashedAt).length}}],
   findFirst:({where})=>{const doc=rows.find(row=>row.id===where.id&&!row.trashedAt);return doc?{...doc,kb:base,sources:[]}:null;},
   update:({where,data})=>{const doc=rows.find(row=>row.id===where.id);return {...Object.assign(doc,data,{updatedAt:new Date()})};},
  },
  knowledgeChunk:{updateMany:()=>({count:0})},
  auditLog:{
   createMany:({data})=>{logs.push(structuredClone(data));return {count:1};},
   findMany:({where:{action,...rest},take})=>logs.filter(row=>has(row,rest)&&action.in.includes(row.action)).slice(0,take),
  },
 };
 const prisma={forTenant:()=>tx,withTenantTransaction:(_t,_g,_p,fn)=>fn(tx)};
 const {knowledge,tools}=createKnowledgeServices({...deps,prisma,storage:{},scope:{},embeddingMode:'keyword-only'});
 const Controller=deps.load('knowledge/knowledge.controller','KnowledgeController');
 const k01=new Controller(knowledge);
 const literature={authorize:(_u,id,db)=>{assert.equal(db,tx);return bases.find(b=>b.id===id);},assess:deps.load('knowledge/knowledge-content-boundary','assessKnowledgeContent')};
 const plans=await createResearchPlans({...deps,ids:{tenant:project.tenantId},prisma,knowledge,storage:{},literature});
 const plansController=new plans.Controller();
 const register=(payload=input,user=researcher)=>plansController.agentEquipment({user},payload);
 const review=(reviewed=true,user=admin)=>k01.reviewDoc(user,rows[0].id,{reviewed});
 const read=(opts,user=researcher)=>readAgentEquipment(tx,user,opts);
 const detail=()=>k01.getDoc(admin,rows[0].id);
 return {register,review,read,detail,knowledge,k01,tools,rows,logs,role,bases,disable:()=>{active=false;}};
}

test('A21 researcher submits once, another administrator sees the exact equipment, agent reads only approved facts',async()=>{
 const f=await fixture();
 assert.deepEqual(await f.read(),{state:'missing'});
 const pending=await f.register();
 assert.equal(pending.state,'pending');
 assert.deepEqual(await f.register({...input,kbId:'shared'}),pending);
 assert.equal(f.rows.length,1);
 assert.equal(f.logs.length,1);
 const doc=await f.detail();
 assert.equal(doc.metadataSource,'rh-equipment-v1');
 assert.deepEqual(doc.equipment,{device:'脑电',...input,state:'pending'});
 assert.doesNotMatch(doc.contentMd+JSON.stringify(f.rows),/静息态脑电|SYN-EEG|2099-12-31/);
 assert.deepEqual(await f.read(),{state:'unverified'});
 await assert.rejects(f.review(true,researcher));
 await f.review();
 assert.deepEqual(f.logs.map(row=>row.action),['submit_agent_equipment','review_kb_doc','approve_agent_equipment']);
 const approved=await f.read();
 assert.equal(approved.state,'verified');
 assert.equal(approved.source.docId,pending.docId);
 assert.deepEqual((await f.detail()).equipment,{device:'脑电',...input,state:'verified'});
 assert.deepEqual(await f.register(),{...pending,state:'verified'});
 assert.doesNotMatch(await f.tools.read(researcher,pending.docId),/静息态脑电|SYN-EEG|2099-12-31/);
 await assert.rejects(f.knowledge.updateDoc(admin,pending.docId,{contentMd:'修改'}),/不可直接编辑/);
 assert.equal((await f.read({now:new Date('2099-12-31T15:59:59.999Z')})).state,'verified');
 assert.deepEqual(await f.read({now:new Date('2099-12-31T16:00:00Z')}),{state:'expired'});
 await f.review(false);
 assert.deepEqual(await f.read(),{state:'unverified'});
 assert.equal((await f.detail()).equipment.state,'withdrawn');
 await assert.rejects(f.review(),/重新登记/);
 await assert.rejects(f.register(),/回收站/);
 f.rows[0].trashedAt=new Date();
 assert.deepEqual(await f.read(),{state:'missing'});
 assert.notEqual((await f.register()).docId,pending.docId);
});

test('A21 rejects self approval, stale version, receipt mutation and duplicate registrations',async()=>{
 const f=await fixture();
 await f.register(input,admin);
 await assert.rejects(f.review(),/独立核对/);
 const g=await fixture();
 await g.register();
 const doc=g.rows[0];
 doc.version++;
 await assert.rejects(g.review(),/重新登记/);
 doc.version--;
 g.logs[0].meta.registration.model='SYN-OTHER';
 await assert.rejects(g.review(),/重新登记/);
 assert.equal((await g.detail()).equipment,null);
 g.logs[0].meta.registration.model=input.model;
 await g.review();
 g.rows.push({...doc,id:'rh-equipment-copy'});
 assert.deepEqual(await g.read(),{state:'ambiguous'});
 g.rows.pop();
 g.logs.at(-1).accountId=researcher.accountId;
 assert.deepEqual(await g.read(),{state:'unverified'});
 g.logs.pop();
 assert.deepEqual(await g.read(),{state:'unverified'});
});

test('A21 project, tenant, group, authorization and knowledge permissions fence every read',async()=>{
 const f=await fixture();
 await f.register();
 await f.review();
 for(const key of Object.keys(project))assert.deepEqual(await f.read({}, {...researcher,[key]:'other'}),{state:'missing'});
 assert.deepEqual(await f.read({authorize:()=>null}),{state:'restricted'});
 f.role.menuPermissions=['workbench'];
 assert.deepEqual(await f.read(),{state:'restricted'});
 assert.equal((await f.read({},admin)).state,'verified');
 assert.deepEqual(await f.read({},{...admin,isTenantAdmin:false}),{state:'restricted'});
 assert.deepEqual(await f.read({},{...admin,accountId:researcher.accountId}),{state:'restricted'});
 f.disable();
 await assert.rejects(f.review(false),/无权/);
 assert.deepEqual(await f.read(),{state:'restricted'});
});

test('A21 cannot use personal or foreign bases or submit arbitrary text, status, actors or invalid dates',async()=>{
 const f=await fixture();
 f.bases.push({...f.bases[0],id:'personal',ownerAccountId:'owner'}, {...f.bases[0],id:'foreign',researchProjectId:'foreign'});
 for(const bad of [{mode:'景区'}, {model:'某人 手机号'}, {validUntil:'2000-01-01'}, {validUntil:'2099-02-29'},
  {capture:'静息态脑电\n注释'}, {simulation:false}, {simulation:'true'}, {reviewed:true}, {accountId:'other'}, {kbId:'personal'}, {kbId:'foreign'}])
  await assert.rejects(f.register({...input,...bad}));
 f.bases.push({...f.bases[0],id:'shared-two'});
 await assert.rejects(f.register(),/请选择/);
 f.role.buttonPermissions=['chat.use','artifact.read'];
 await assert.rejects(f.register({...input,kbId:'shared'}),/权限/);
 assert.equal(f.rows.length,0);
 assert.equal(f.logs.length,0);
});

test('A21 tree isolates registration state, withdrawal leaves unrelated pending articles intact',async()=>{
 const f=await fixture();
 const {docId,kbId}=await f.register();
 f.rows.push({id:'regular',kbId,parentId:null,reviewed:false,trashedAt:null});
 const inspect=async(state,count)=>{
  const tree=await f.k01.tree(admin,kbId);
  assert.equal(tree.find(row=>row.id===docId).equipmentState,state);
  assert.equal(tree.find(row=>row.id==='regular').equipmentState,undefined);
  assert.equal((await f.k01.listBases(admin))[0].unreviewedCount,count);
 };
 await inspect('pending',2);
 for(const method of ['createDoc','createAgentDoc','importDoc','enqueueImportFile'])
  await assert.rejects(f.knowledge[method](admin,{kbId,parentId:docId}),/不能添加文章/);
 await assert.rejects(f.k01.updateDoc(admin,'regular',{parentId:docId}),/不能添加文章/);
 await f.review();
 await inspect('verified',1);
 await f.review(false);
 await inspect('withdrawn',1);
});
