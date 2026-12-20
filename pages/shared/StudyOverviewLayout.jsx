import React from 'react';
import {makeDesignWorkspaceUrl} from '../../src/research-design-session.js';
import {makeCrfMethodAssetUrl} from '../../src/crf-method-assets-session.js';
import OpportunityOrigin from './OpportunityOrigin.jsx';
import './real-study-overview.css';
import './research-projects.css';

const metrics=[['subjects','受试者'],['centers','研究中心'],['members','研究成员'],['tasks','研究任务'],['protocols','研究方案']];
const count=value=>Number.isSafeInteger(value)&&value>=0?value:<span className="metric-unavailable">暂不可用</span>;
function Card({title,className='',children}){
  return <section className={'card '+className}>
    <div className="card-title"><h2>{title}</h2></div>
    {children||<p className="rs-empty">暂无可核验数据。</p>}
  </section>;
}

export default function StudyOverviewLayout({
  project,groupName,status,summaryAction,counts={},designScope,memberScope,subjectActions,taskAction,
  centers,dueVisits,stageTitle='研究准备',children
}){
  const actions={
    subjects:subjectActions,
    members:memberScope&&<a href={'/pages/s11/?'+new URLSearchParams({members:'1',...memberScope})}>成员与权限</a>,
    tasks:taskAction,
    protocols:designScope&&<a href={makeDesignWorkspaceUrl('q02',designScope)}>研究方案草稿</a>
  };
  return <>
    {project&&<div className="rh-study-summary"><strong>{project.title}</strong><span>{status}</span>{summaryAction}</div>}
    <div className="dashboard-grid">
      <div className="left-dashboard">
        <div className="metrics-row">{metrics.map(([key,label])=><section className="metric-card" key={key}>
          <span className="metric-title">{label}</span>
          <div className="metric-value">{count(counts[key])}</div>
          {actions[key]&&<div className="metric-actions">{actions[key]}</div>}
        </section>)}</div>
        <div className="charts-row">
          <Card title="入组趋势" className="chart-card enrollment-card"/>
          <Card title="各中心入组情况" className="chart-card center-chart-card"/>
        </div>
        <div className="details-row">
          <Card title="研究中心列表" className="center-list">{centers}</Card>
          <Card title={stageTitle} className="ai-analysis">{children}</Card>
        </div>
        <div className="bottom-row">
          {dueVisits||<Card title="今日待访视" className="mini-list updates"/>}
          <Card title="相关文档" className="mini-list documents">
            {designScope&&<div className="rs-actions"><a href={makeCrfMethodAssetUrl('a01',designScope)}>本人方法资产</a></div>}
          </Card>
          <Card title="讨论与决策" className="mini-list discussions">
            {project&&<div className="rs-actions"><a href="/pages/ai01/">与 AI 进一步讨论</a></div>}
          </Card>
        </div>
      </div>
      <aside className="right-dashboard">
        <Card title="研究信息" className="research-info">
          {project&&<><div className="rs-info">
            <b>{project.title}</b><p>{project.question||project.description||'暂无研究简介。'}</p>
            <div className="info-row"><b>研究类型</b><span>{project.researchType||'暂不可用'}</span></div>
            {[['p','研究人群'],['i','干预措施'],['c','对照组'],['o','研究结局']].map(([key,label])=><div className="info-row" key={key}><b>{label}</b><span>{project.pico?.[key]||'暂不可用'}</span></div>)}
            {groupName&&<div className="info-row"><b>研究组</b><span>{groupName}</span></div>}
          </div><OpportunityOrigin origin={project.opportunityOrigin}/></>}
        </Card>
        <Card title="里程碑" className="milestones"/>
        <Card title="需要您判断" className="attention-card"/>
      </aside>
    </div>
  </>;
}
