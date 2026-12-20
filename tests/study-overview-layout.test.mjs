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
const members='/pages/s11/?members=1&studyGroupId=group-A&researchProjectId=exec-X';

test('unbound project keeps authorized membership, hides ungranted tasks, design and formal study operations',()=>{
  const html=render(ExecutionOverview,{data,scope});
  assert.match(html,/授权课题/);assert.match(html,/同名研究组/);assert.match(html,/课题说明/);
  assert.deepEqual([...html.matchAll(/class="metric-value">(?:<span class="metric-unavailable">)?([^<]+)/g)].map(m=>m[1]),['0','暂不可用','2','暂不可用','暂不可用']);
  assert.ok(links(html).includes(members));
  assert.doesNotMatch(html,/designWorkspace|crfMethodAssets|s08\/|studyId=|study-due-visits|查看受试者|查看执行任务/);
});

test('legacy and formal projects use the same scoped draft workspace and metric labels',async()=>{
  const legacy=render(ExecutionOverview,{scope,data:{...data,project:{...data.project,canReadTasks:true,canOpenDesignWorkspace:true}}});
  assert.ok(links(legacy).includes('/pages/s08/?studyGroupId=group-A&researchProjectId=exec-X'));
  assert.ok(links(legacy).includes(design));
  globalThis.location=new URL('http://localhost/pages/s01/?researchStudy=1&studyId=study-B');
  globalThis.window={};
  try{
    const {FormalOverview}=await server.ssrLoadModule('/pages/shared/ResearchStudyOverview.jsx');
    const props={studyId:'study-B',authenticated:false,item:{
      study:{id:'study-B',studyGroupId:'group-A',executionProjectId:'exec-X',status:'active'},
      project:{id:'intent-Y',title:'正式课题'},counts:{subjects:1,protocols:1,members:2,tasks:0},
      capabilities:{canRead:true,canOpenDesignWorkspace:true,canOpenMembers:true},
      workflowCapabilities:{canReadVisits:true,canReadAnalysis:true,canReadReports:false}
    }};
    const formal=render(FormalOverview,props);
    const labels=html=>Array.from(html.matchAll(/class="metric-title">([^<]+)/g),m=>m[1]);
    assert.deepEqual(labels(formal),labels(legacy));
    assert.ok(links(formal).includes(design));
    assert.ok(links(formal).includes(members));
    assert.match(formal,/查看受试者/);assert.match(formal,/分析结果/);
    assert.match(formal,/studyId=study-B/);
    assert.doesNotMatch(formal,/researchProjectId=(intent-Y|study-B)|studyId=exec-X/);
    props.item.capabilities={canRead:true,canOpenMembers:true};
    const memberOnly=render(FormalOverview,props);
    assert.ok(links(memberOnly).includes(members));
    assert.doesNotMatch(memberOnly,/designWorkspace|crfMethodAssets/);
    props.item.capabilities={canRead:true,canOpenDesignWorkspace:true};
    assert.ok(links(render(FormalOverview,props)).includes(design));
    assert.doesNotMatch(render(FormalOverview,props),/members=1/);
    props.item.study.executionProjectId='../invalid';
    assert.doesNotMatch(render(FormalOverview,props),/designWorkspace|crfMethodAssets|members=1/);
    props.item.capabilities={canRead:true};
    assert.doesNotMatch(render(FormalOverview,props),/designWorkspace|crfMethodAssets|members=1/);
  }finally{delete globalThis.location;delete globalThis.window;}
});
