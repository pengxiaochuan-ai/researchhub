import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { studyOverviewHeader,studyOverviewNavUrl } from '../src/study-overview-route.js';
import {validateResearchDirectory} from '../src/research-directory-session.js';

const server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr:false }, appType: 'custom', logLevel: 'error' });
after(() => server.close());
const render = component => renderToStaticMarkup(React.createElement(component));

test('real AI keeps history and chat but no invented context or fixed capability cards before authentication resolves', async () => {
  const { default: RealAiWorkspace } = await server.ssrLoadModule('/pages/shared/RealAiWorkspace.jsx');
  const html = render(RealAiWorkspace);
  for (const region of ['conversationList', 'chat', 'composer']) assert.ok(html.includes(region), region);
  assert.doesNotMatch(html,/contextRail|当前研究上下文|可用能力|参考范围与不确定性/);
  assert.doesNotMatch(html, /中心 03|王教授|67%|基于 8 条证据/);
});

test('shared Study overview keeps metric, chart, detail, bottom and right-rail regions with missing data', async () => {
  const { default: StudyOverviewLayout } = await server.ssrLoadModule('/pages/shared/StudyOverviewLayout.jsx');
  const html = render(StudyOverviewLayout);
  for (const region of ['dashboard-grid', 'metrics-row', 'charts-row', 'details-row', 'bottom-row', 'right-dashboard']) assert.ok(html.includes(region), region);
  for (const title of ['受试者', '研究中心', '研究成员', '研究任务', '研究方案', '今日待访视', '入组趋势', '研究中心列表', '研究信息', '里程碑']) assert.ok(html.includes(title), title);
  assert.doesNotMatch(html, /42 \/ 120|中心 02|ChiCTR2300087654/);
});

test('Study header uses the shared real overview without demo navigation or unavailable actions', () => {
  const config = { title: '演示研究', meta: '入组66人', nav: [['概览', 's01'], ['研究设计', 's02']],
    actions: [['分享'], ['编辑', 's02', true]] };
  const header = studyOverviewHeader(config);
  assert.equal(header.title,'研究概览');
  assert.equal(header.nav,undefined);
  assert.deepEqual(header.actions,[]);
  assert.doesNotMatch(JSON.stringify(header), /入组66人|演示研究/);
});

test('real evidence search retains filter, results and selected-paper regions while loading', async () => {
  const { RealEvidence } = await server.ssrLoadModule('/pages/e01/src/RealEvidence.jsx');
  const html = render(RealEvidence);
  for (const region of ['paper-work', 'paper-filters', 'paper-filter-foot', 'paper-list', 'paper-detail', '应用筛选']) assert.ok(html.includes(region), region);
  assert.doesNotMatch(html, /JAMA Psychiatry|8,624|IF 25/);
});

test('real registry list retains its original list region, filter bar and columns while deferred views are hidden', async () => {
  const { RealClinicalRegistries } = await server.ssrLoadModule('/pages/c01/src/RealClinicalRegistries.jsx');
  const html=render(RealClinicalRegistries);
  for(const region of ['reg-view-row','reg-filters','reg-panel','研究列表','研究题目','研究状态'])assert.ok(html.includes(region),region);
  assert.doesNotMatch(html,/研究分布地图|趋势分析/);
  assert(!html.includes('招募状态'));
  assert.doesNotMatch(html,/NCT04567890|64 项|68 项/);
});

test('personal overview uses the four confirmed metric roles and judgement/brief layout with real profile', async () => {
  const {default:Overview}=await server.ssrLoadModule('/pages/shared/PersonalOverview.jsx');
  const html=renderToStaticMarkup(React.createElement(Overview,{data:{profile:{displayName:'合成审核员',tenantName:'合成租户'},summary:{projectCount:0,ownDraftCount:0,myOpenTaskCount:0},studyGroups:[],drafts:[],tasks:[],activity:[]}}));
  for(const region of ['hubMain','hubResearchLink','attention','attBody','pending-decisions','briefs'])assert.ok(html.includes(region),region);
  for(const label of ['我的课题','需要判断','待我处理','岐研 AI'])assert.ok(html.includes(label));
  assert.match(html,/class="statCountLink" href="\/pages\/q02\/\?researchProjects=1"/);
  assert.match(html,/class="statCountLink" href="#p01-decisions"/);
  assert.match(html,/<section class="attention" id="p01-decisions">/);
  assert.match(html,/待审核研究方案/);
  assert.match(html,/<a href="\/pages\/ai01\/">进入 AI/);
  assert.match(html,/class="statCountLink" href="#p01-my-tasks"/);
  assert.match(html,/<details class="personal-task-details" id="p01-my-tasks">/);
  assert.match(html,/合成审核员/);assert.doesNotMatch(html,/王教授|67%|42.*120|12 条新证据/);
});

test('P01 tasks link to their exact Study and task, and drafts expose bounded browsing in place',async()=>{
 const {default:Overview}=await server.ssrLoadModule('/pages/shared/PersonalOverview.jsx');
 const data={profile:{displayName:'本人',tenantName:'租户'},summary:{projectCount:0,ownDraftCount:8,myOpenTaskCount:1},studyGroups:[],drafts:[],tasks:[{id:'task-one',studyGroupId:'g1',researchProjectId:'p1',title:'核对资料',status:'open',dueAt:null}],activity:[],pagination:{drafts:{page:1,pageSize:5,hasNext:true},tasks:{page:1,pageSize:5,hasNext:false}}};
 const html=renderToStaticMarkup(React.createElement(Overview,{data}));
 assert.match(html,/\/pages\/s08\/\?studyGroupId=g1&amp;researchProjectId=p1&amp;taskId=task-one/);
 assert.match(html,/待处理/);assert.match(html,/查看全部草稿/);assert.doesNotMatch(html,/>open</);
});

test('P01 current projects expose one list footer and exact same-directory destinations',async()=>{
 const {default:Overview}=await server.ssrLoadModule('/pages/shared/PersonalOverview.jsx');
 const data={profile:{displayName:'本人',tenantName:'租户'},summary:{projectCount:9,ownDraftCount:0,myOpenTaskCount:0},studyGroups:[{id:'legacy-group',name:'旧概览研究组',projects:[{id:'legacy-project',name:'不可借用的旧课题'}]}],drafts:[],tasks:[],activity:[]};
 const projectDirectory={kind:'ready',total:1,nextCursor:null,items:[{
  key:'execution:project-old',kind:'execution',id:'project-old',title:'原研究',summary:'已授权研究简介',status:'active',updatedAt:'2026-11-11T01:00:00Z',
  studyGroupId:'group-old',studyGroupName:'原研究组',executionProjectId:'project-old',
  links:{primary:'/pages/s01/?studyGroupId=group-old&researchProjectId=project-old'},capabilities:{canEdit:false,canOpenStudy:true},
 }],capabilities:{canCreateProject:true}};
 validateResearchDirectory(projectDirectory);
 const html=renderToStaticMarkup(React.createElement(Overview,{data,projectDirectory}));
 assert.doesNotMatch(html,/>全部课题</);
 assert.equal((html.match(/>新建课题</g)||[]).length,1);
 assert.ok(html.indexOf('>新建课题<')<html.indexOf('查看更多课题 →'));
 const restricted=props=>renderToStaticMarkup(React.createElement(Overview,{data,...props}));
 for(const props of [
   {projectDirectory,unverified:true},
   {projectDirectory:{...projectDirectory,capabilities:{canCreateProject:false}}},
   {projectDirectory:{kind:'error'}},
   {},
 ])assert.doesNotMatch(restricted(props),/>新建课题<|personal-project-create/);
 assert.match(html,/href="\/pages\/q02\/\?researchProjects=1"[^>]*>查看更多课题 →/);
 assert.match(html,/studyGroupId=group-old&amp;researchProjectId=project-old/);
 assert.doesNotMatch(html,/不可借用的旧课题|legacy-project|9 项/);
 assert.match(html,/课题与草稿 1 项 · 本人草稿 0 份/);
 assert.match(html,/aria-label="查看我的课题，1 项">1 项<\/a>/);
 assert.match(html,/class="personal-project-title-actions"><span>1 项<\/span>/);
 assert.equal((html.match(/查看更多课题 →/g)||[]).length,1);
 assert.ok(html.indexOf('查看更多课题 →')<html.indexOf('personal-draft-details'));
 const {PersonalOverviewSkeleton}=await server.ssrLoadModule('/pages/shared/PersonalOverview.jsx');
 const pending=render(PersonalOverviewSkeleton);assert.doesNotMatch(pending,/researchCreation=1|researchProjects=1/);
});

test('Study navigation retains exact authorized scope and connects the approved S08 route',()=>{
  const search='?studyGroupId=group-one&researchProjectId=project-one';
  assert.equal(studyOverviewNavUrl('研究设计',search),'/pages/s02/?designWorkspace=1&studyGroupId=group-one&researchProjectId=project-one');
  assert.match(studyOverviewNavUrl('团队与设置',search),/members=1&studyGroupId=group-one&researchProjectId=project-one/);
  assert.equal(studyOverviewNavUrl('研究执行',search),'/pages/s08/'+search);
  assert.equal(studyOverviewNavUrl('研究设计',search+'&studyGroupId=other'),null);
});

test('real clinical detail retains seven content tabs, facts rail and AI rail without fake conclusions',async()=>{
  const {RegistryDetailLayout}=await server.ssrLoadModule('/pages/c03/src/RealClinicalRegistryDetail.jsx');
  const html=renderToStaticMarkup(React.createElement(RegistryDetailLayout,{item:{title:'合成注册快照',externalKey:'TEST-ONLY',reviewVersion:'1'}}));
  for(const marker of ['trial-head','trial-tabs','trial-split','trial-main','trial-facts','trial-ai-panel','研究者与机构','未来研究方向'])assert.ok(html.includes(marker),marker);
  assert.doesNotMatch(html,/NCT04567890|高度证据|Phase 3/);
});

test('asset entry and unified project directory keep board controls without demo records',async()=>{
  const {RealAssetEntry}=await server.ssrLoadModule('/pages/shared/RealEntryLayouts.jsx');
  const props={state:{kind:'loading'},links:[],retry:()=>{}};
  const assets=renderToStaticMarkup(React.createElement(RealAssetEntry,props));
  for(const marker of ['stats-6','real-assets-grid','资产列表','资产详情','版本历史','推荐资产','资产使用趋势'])assert.ok(assets.includes(marker),marker);
  const {default:ProjectDirectory}=await server.ssrLoadModule('/pages/shared/ProjectDirectory.jsx');
  const designs=renderToStaticMarkup(React.createElement(ProjectDirectory,{directory:{kind:'ready',items:[],total:0,capabilities:{}}}));
  for(const marker of ['wf-panel','wf-toolbar','wf-list','课题目录'])assert.ok(designs.includes(marker),marker);
  assert.doesNotMatch(assets+designs,/AS–2024|王教授|共 128 条/);
});

test('connected paper filters retain confirmed groups and native controls, adding explicit unknown values',async()=>{
  const {default:Filters}=await server.ssrLoadModule('/pages/e01/src/EvidenceFilterSkeleton.jsx');
  const html=render(Filters);
  for(const label of ['近 1 年','近 3 年','近 5 年','自定义范围','系统综述 / Meta分析','非随机对照','病例对照研究','真实世界研究','电针','艾灸','疾病/研究领域'])assert.ok(html.includes(label),label);
  assert.equal((html.match(/type="radio"/g)||[]).length,5);
  assert.equal((html.match(/type="checkbox"/g)||[]).length,25);
  assert.equal((html.match(/type="date"/g)||[]).length,2);
  assert.doesNotMatch(html,/\(1,|128条/);
  assert.doesNotMatch(html,/disabled=""/);
});

test('unverified detail and personal states retain their page regions without zero metrics',async()=>{
  const {EvidenceDetailSkeleton}=await server.ssrLoadModule('/pages/e02/src/RealEvidenceDetail.jsx');
  const paper=render(EvidenceDetailSkeleton);
  for(const region of ['detail-paper','detail-actions','detail-tabs','detail-split','detail-side'])assert.ok(paper.includes(region),region);
  const {RegistryDetailLayout}=await server.ssrLoadModule('/pages/c03/src/RealClinicalRegistryDetail.jsx');
  const registry=render(RegistryDetailLayout);
  for(const region of ['trial-head','trial-tabs','trial-split','trial-ai-panel'])assert.ok(registry.includes(region),region);
  const {PersonalOverviewSkeleton}=await server.ssrLoadModule('/pages/shared/PersonalOverview.jsx');
  const personal=render(PersonalOverviewSkeleton);
  for(const region of ['hubMain','stats','attention','briefs','railCard'])assert.ok(personal.includes(region),region);
  assert.doesNotMatch(personal,/已授权课题 0|待我处理.*0 项|暂无已授权的私有课题/);
});

test('P01 judgement entries show only the active queue result and preserve the exact protocol version link',async()=>{
  const {default:Overview}=await server.ssrLoadModule('/pages/shared/PersonalOverview.jsx');
  const data={profile:{displayName:'验收',tenantName:'合成租户'},summary:{ownDraftCount:0,myOpenTaskCount:0},
    studyGroups:[],drafts:[],tasks:[],activity:[]};
  const item={studyId:'study-1',studyTitle:'合成课题',protocol:{id:'p-1',title:'待审版本',versionNumber:2},
    href:'/pages/s07/?formalPreparation=1&studyId=study-1&protocolId=p-1'};
  const view=(decisions,unverified=false)=>renderToStaticMarkup(React.createElement(Overview,{data,decisions,unverified}));
  assert.match(view({kind:'ready',items:[item],nextCursor:'next'}),/>1\+ 项</);
  assert.match(view({kind:'ready',items:[item],nextCursor:null}),/protocolId=p-1">待审版本/);
  assert.match(view({kind:'ready',items:[],nextCursor:null}),/当前没有需要您审核的研究方案/);
  assert.match(view({kind:'error'}),/待审核方案暂时无法读取/);
  assert.doesNotMatch(view({kind:'ready',items:[item],nextCursor:null},true),/待审版本/);
});
