import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

const server=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},
  server:{middlewareMode:true,hmr:false},appType:'custom',logLevel:'error'});
after(()=>server.close());
const {ExecutionOverview}=await server.ssrLoadModule('/pages/shared/RealStudyOverview.jsx');
const scope={studyGroupId:'group-A',researchProjectId:'exec-X'};
const data={project:{name:'授权课题',description:'课题说明',status:'active',canReadDrafts:true,canReadTasks:false,canOpenDesignWorkspace:false},
  group:{name:'同名研究组'},counts:{members:2,subjects:0}};
const render=(component,props)=>renderToStaticMarkup(React.createElement(component,props));
const links=html=>Array.from(html.matchAll(/href="([^"]+)"/g),m=>m[1].replaceAll('&amp;','&'));
const design='/pages/q02/?designWorkspace=1&studyGroupId=group-A&researchProjectId=exec-X';
const aiEntry='/pages/ai01/?studyGroupId=group-A&researchProjectId=exec-X';
const members='/pages/s11/?members=1&studyGroupId=group-A&researchProjectId=exec-X';

test('unbound project keeps authorized membership, hides ungranted tasks, design and formal study operations',()=>{
  const html=render(ExecutionOverview,{data,scope});
  assert.match(html,/授权课题/);assert.match(html,/同名研究组/);assert.match(html,/课题说明/);
  assert.deepEqual([...html.matchAll(/class="metric-value">(?:<span class="metric-unavailable">)?([^<]+)/g)].map(m=>m[1]),['0','2']);
  assert.ok(links(html).includes(members));
  assert.doesNotMatch(html,/与 AI 进一步讨论/);
  assert.doesNotMatch(html,/designWorkspace|crfMethodAssets|s08\/|studyId=|study-due-visits|查看受试者|查看执行任务/);
});

test('formal versions, personal drafts and legacy project actions keep distinct scopes',async()=>{
  const legacy=render(ExecutionOverview,{scope,data:{...data,project:{...data.project,canReadTasks:true,canOpenDesignWorkspace:true}}});
  assert.doesNotMatch(legacy,/s08\//);assert.match(legacy,/联系负责人/);
  assert.ok(links(legacy).includes(design));
  assert.ok(links(legacy).includes(aiEntry));
  globalThis.location=new URL('http://localhost/pages/s01/?researchStudy=1&studyId=study-B');
  globalThis.window={};
  try{
    const {FormalOverview}=await server.ssrLoadModule('/pages/shared/ResearchStudyOverview.jsx');
    const props={studyId:'study-B',authenticated:false,item:{
      study:{id:'study-B',studyGroupId:'group-A',executionProjectId:'exec-X',status:'active'},
      project:{id:'intent-Y',title:'正式课题'},
      preparation:{status:'protocol_executing',label:'方案执行中',executingProtocol:{id:'approved',title:'随访方案',versionNumber:2}},
      myTasks:[{id:'t1',title:'核对问卷',status:'blocked',dueAt:'2026-12-16T23:00:00.000Z'}],
      counts:{subjects:1,protocols:1,members:2,tasks:0},
      capabilities:{canRead:true,canOpenDesignWorkspace:true,canOpenMembers:true},
      workflowCapabilities:{canReadVisits:true,canReadAnalysis:true,canReadReports:false}
    }};
    const formal=render(FormalOverview,props);
    const labels=html=>Array.from(html.matchAll(/class="metric-title">([^<]+)/g),m=>m[1]);
    assert.deepEqual(labels(formal),[]);
    assert.match(formal,/个人研究设计草稿/);
    assert.ok(links(formal).includes('/pages/s02/?formalPreparation=1&studyId=study-B'));
    assert.ok(links(formal).includes('/pages/s11/?formalPreparation=1&studyId=study-B&protocolId=approved'));
    assert.deepEqual(labels(legacy),['受试者','研究成员','研究方案']);
    assert.match(formal,/执行方案 v2/);assert.match(formal,/我的待办/);assert.match(formal,/核对问卷/);
    assert.match(formal,/2026\/12\/17/);
    assert.ok(links(formal).includes('/pages/s08/?formalTasks=1&studyId=study-B&taskId=t1'));
    assert.doesNotMatch(formal,/aria-current="step"/);
    assert.match(formal,/方案执行中/);
    assert.match(formal,/需本研究的报告读取权限/);
    assert.ok(links(formal).includes('/pages/s09/?formalCapture=1&studyId=study-B'));
    props.item.workflowCapabilities.canReadVisits=false;
    const denied=render(FormalOverview,props);
    assert.doesNotMatch(denied,/核对问卷|受试者与数据|全部任务|study-due-visits|aria-current="step"/);
    props.item.workflowCapabilities.canReadVisits=true;
    props.item.preparation={status:'protocol_required',label:'研究准备中'};
    props.item.counts.subjects=0;
    const preparing=render(FormalOverview,props);
    assert.match(preparing,/核对方案和入组条件/);
    assert.doesNotMatch(preparing,/aria-current="step"/);
    assert.match(preparing,/访视与采集/);
    assert.match(preparing,/完善研究方案/);
    const draft={id:'draft-1',status:'draft',versionNumber:1,title:props.item.project.title};
    props.item.preparation.protocols=[draft];
    const inherited=render(FormalOverview,props);
    assert.equal(inherited.split('正式课题').length-1,1);
    assert.match(inherited,/方案 · 第 1 版 · 草稿/);
    draft.title='独立方案名称';
    assert.match(render(FormalOverview,props),/独立方案名称 · 第 1 版 · 草稿/);
    assert.ok(links(formal).includes(design));
    assert.ok(links(formal).includes(aiEntry));
    assert.ok(links(formal).includes(members));
    assert.match(formal,/受试者与数据/);assert.match(formal,/分析结果/);
    assert.match(formal,/studyId=study-B/);
    assert.doesNotMatch(formal,/researchProjectId=(intent-Y|study-B)|studyId=exec-X/);
    props.item.capabilities={canRead:true,canOpenMembers:true};
    const memberOnly=render(FormalOverview,props);
    assert.ok(links(memberOnly).includes(members));
    assert.doesNotMatch(memberOnly,/designWorkspace|crfMethodAssets|与 AI 进一步讨论/);
    props.item.capabilities={canRead:true,canOpenDesignWorkspace:true};
    assert.ok(links(render(FormalOverview,props)).includes(design));
    assert.doesNotMatch(render(FormalOverview,props),/members=1/);
    props.item.study.executionProjectId='../invalid';
    assert.doesNotMatch(render(FormalOverview,props),/designWorkspace|crfMethodAssets|members=1/);
    props.item.capabilities={canRead:true};
    assert.doesNotMatch(render(FormalOverview,props),/designWorkspace|crfMethodAssets|members=1/);
  }finally{delete globalThis.location;delete globalThis.window;}
});

test('legacy preview distinguishes my assignments from project total without a dead S08 or fictitious progress',()=>{
 const project={...data.project,canReadTasks:true};
 const myTasks=[{id:'t',title:'核对清单',status:'in_progress',dueAt:null}];
 const html=render(ExecutionOverview,{scope,data:{...data,project,counts:{tasks:12},myTasks}});
 assert.match(html,/我的待办/);assert.match(html,/核对清单/);assert.match(html,/进行中/);
 assert.match(html,/metric-value">12/);assert.doesNotMatch(html,/s08\/|研究中心|暂不可用/);
 const empty=render(ExecutionOverview,{scope,data:{...data,project,counts:{tasks:12},myTasks:[]}});
 assert.match(empty,/无本人待办/);assert.doesNotMatch(empty,/class="rs-todos"/);
 const denied=render(ExecutionOverview,{scope,data:{...data,myTasks}});
 assert.doesNotMatch(denied,/我的待办|核对清单|无本人待办/);
});

test('AI01 invalid research entry returns to projects, without changing invalid article recovery',async()=>{
  const {default:Workspace}=await server.ssrLoadModule('/pages/shared/RealAiWorkspace.jsx');
  const previous=globalThis.location;
  try{
    for(const search of ['?studyGroupId=group-A','?researchProjectId=exec-X','?studyGroupId=group-A&studyGroupId=group-B&researchProjectId=exec-X']){
      globalThis.location=new URL('http://localhost/pages/ai01/'+search);
      const html=render(Workspace,{});
      assert.match(html,/研究入口参数无效/);
      assert.ok(links(html).includes('/pages/q02/?researchProjects=1'));
      assert.doesNotMatch(html,/返回论文列表/);
    }
    globalThis.location=new URL('http://localhost/pages/ai01/?articleId=invalid');
    assert.match(render(Workspace,{}),/返回论文列表/);
  }finally{
    if(previous===undefined)delete globalThis.location;
    else globalThis.location=previous;
  }
});
test('capture shortcut requires matching source, actionable visit and allowed status',async()=>{
 const {default:Work}=await server.ssrLoadModule('/pages/shared/StudyOverviewWork.jsx');
 const href='/pages/s09/?formalCapture=1&studyId=study&visitId=v1';
 const context={kind:'formal_visit',context:{kind:'formal_visit',sourceId:'v1'},status:'current',visitStatus:'planned',subjectCode:'SYN-1',visitName:'基线',canCapture:true,navigation:{href}};
 const task={title:'data_capture',status:'open',id:'t1',context};
 const html=(patch,status='open')=>render(Work,{studyId:'study',tasks:[{...task,status,context:{...context,...patch}}]});
 assert.deepEqual(links(html({})),[href]);
 assert.match(html({}),/SYN-1 · 基线/);
 const detail='/pages/s08/?formalTasks=1&studyId=study&taskId=t1';
 for(const patch of [{visitStatus:'completed'},{status:'restricted'},{status:'changed'},{canCapture:false},{navigation:{href:href.replace('=study','=other')}},{context:{kind:'formal_visit',sourceId:'v2'}}]){
  assert.deepEqual(links(html(patch)),[detail]);
 }
 assert.deepEqual(links(html({},'blocked')),[detail]);
 assert.doesNotMatch(html({status:'restricted'}),/SYN-1|基线|data_capture/);
});
test('same Beijing deadline day groups preview without conflating distinct times or task links',async()=>{
 const {default:Work}=await server.ssrLoadModule('/pages/shared/StudyOverviewWork.jsx');
 const tasks=[54,56,57].map(min=>({id:'t'+min,title:'data_capture',status:'open',dueAt:'2027-01-04T07:'+min+':00Z'}));
 const markup=render(Work,{tasks,studyId:'study'});
 assert.match(markup,/数据采集 · 3 项/);
 assert.equal(markup.match(/2027\/1\/4/g).length,1);
 assert.equal(new Set(links(markup)).size,3);
 assert.match(markup,/15:56/);
 assert.doesNotMatch(markup,/data_capture|visitId=/);
});

test('formal overview has one subject and task list entry, outputs before optional context, and scoped team disclosure',async()=>{
 const {default:Layout}=await server.ssrLoadModule('/pages/shared/StudyOverviewLayout.jsx');
 const link=(label,url)=>React.createElement('a',{href:url},label);
 const props={studyId:'s1',project:{title:'正式研究',description:'研究目的'},status:'执行中',counts:{subjects:4,members:2,protocols:1},
  taskAction:link('全部任务','/tasks'),myTasks:[],subjectActions:link('受试者与数据','/subjects'),
  memberScope:scope,centers:'中心表单',outputs:React.createElement('section',null,'阶段成果')};
 const html=render(Layout,props);
 for(const href of ['/subjects','/tasks',members,'/pages/s02/?formalPreparation=1&studyId=s1']){
  assert.equal(links(html).filter(link=>link===href).length,1,href);
 }
 assert.match(html,/已建档 4 人/);
 assert.doesNotMatch(html,/metrics-row|metric-card|<details[^>]* open/);
 assert.ok(html.indexOf('rs-current')<html.indexOf('阶段成果')&&html.indexOf('阶段成果')<html.indexOf('rs-tools'));
 assert.match(html,/<details class="rs-reference"><summary>[^<]+<\/summary>[^]*?研究目的<\/p>/);
 assert.match(html,/<details class="rs-centers"><summary>研究中心与入组目标<\/summary>中心表单<\/details>/);
 assert.match(html,/<details class="rs-team"><summary>团队配置<\/summary>[^]*?成员与权限<\/a><small>2 人<\/small>/);
 const limited=render(Layout,{...props,memberScope:null,taskAction:null,subjectActions:null,outputs:null});
 assert.doesNotMatch(limited,/团队配置|成员与权限|2 人|受试者与数据|已建档|全部任务|阶段成果/);
});

test('completed visits share a single reminder without hiding a distinct task or blocked status',async()=>{
 const {default:Work}=await server.ssrLoadModule('/pages/shared/StudyOverviewWork.jsx');
 const tasks=[1,2,3].map(i=>({id:'task'+i,title:'data_capture',status:'open',dueAt:'2027-01-04T07:5'+i+':00Z',
  context:{kind:'formal_visit',status:'current',visitStatus:'completed',subjectCode:'SYN-'+i,visitName:'V1',context:{kind:'formal_visit',sourceId:'v'+i}}}));
 const html=render(Work,{tasks,studyId:'study'});
 assert.equal(html.match(/访视已完成，核对待办/g)?.length,1);
 const id=html.match(/<span class="rs-task-state" id="([^"]+)"/)?.[1];
 assert.ok(id);
 assert.deepEqual([...html.matchAll(/aria-describedby="([^"]+)"/g)].map(x=>x[1]),[id,id,id]);
 assert.equal(html.match(/截止/g)?.length,1);
 for(const [index,task] of tasks.entries()){
  assert.ok(links(html).includes('/pages/s08/?formalTasks=1&studyId=study&taskId='+task.id));
  assert.ok(html.includes('15:5'+(index+1)));
 }
 tasks[1].status='blocked';
 const blocked=render(Work,{tasks,studyId:'study'});
 assert.equal(blocked.match(/访视已完成，核对待办/g)?.length,2);
 assert.match(blocked,/受阻/);
});
