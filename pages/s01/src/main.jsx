import ResearchStudyOverview from '../../shared/ResearchStudyOverview.jsx';
import {isResearchProjectRoute} from '../../../src/research-projects-session.js';
import '../../shared/workflow-pages.css';
import RealStudyOverview from '../../shared/RealStudyOverview.jsx';
import {realModeRouteState} from '../../../src/real-mode-route.js';
import {isStudyOverviewRoute} from '../../../src/study-overview-route.js';
import React from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import '../../shared/layout-practice.css';
import './layout-fix.css';

let explicitDemo=false;try{explicitDemo=sessionStorage.getItem('lingshu-demo-mode')==='true';}catch{}
const liveOverview=realModeRouteState('s01',location.search,{configured:Boolean(import.meta.env.VITE_AUTH_TENANT_SLUG),explicitDemo})==='live';
const root=createRoot(document.getElementById('root'));
if(liveOverview&&isResearchProjectRoute('s01',location.search)){
 root.render(<ResearchStudyOverview/>);
}else if(liveOverview&&isStudyOverviewRoute('s01',location.search)){
 root.render(<RealStudyOverview/>);
}else{
 const demo=new URLSearchParams(location.search).has('projectId')
  ?import('../../shared/WorkflowPages.jsx').then(({WorkflowPage})=><WorkflowPage pageId="s01"/>)
  :import('./DemoOverview.jsx').then(({default:App})=><App/>);
 demo.then(page=>root.render(page),()=>root.render(<main role="alert">
  页面加载失败，<a href={location.href}>重新载入</a>
 </main>));
}
