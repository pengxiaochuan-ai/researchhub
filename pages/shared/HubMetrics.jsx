import React from 'react';
import {FileText} from 'lucide-react';

const cards=[
  ['registrations','临床注册研究','项','当前Hub已公开收录'],
  ['publications','研究论文','篇','当前Hub已公开收录'],
  ['guides','指南与教材','份','已公开指南及研究标准'],
  ['institutions','研究机构','家','当前Hub已公开机构档案'],
  ['researchers','研究者 / 学者','位','当前Hub已公开研究者档案'],
];
function DirectoryCard({directory,team}){
 const counts=directory.map?.directoryCounts;
 const number=team?counts?.teams:counts?.researchers;
 const valid=n=>Number.isSafeInteger(n)&&n>=0;
 const ready=!directory.loading&&!directory.error&&valid(number)&&(!team||number===directory.map?.matchedTeamCount);
 const caption=directory.loading?'正在读取统计…':!ready?'目录统计暂不可用':
    team&&valid(counts.institutions)?'研究机构 '+counts.institutions+' 家（去重）':team?'当前可见团队':'同一研究者只计一次';
 return <a className="hub-kpi" style={{textDecoration:'none',color:'inherit'}} href={team?'/pages/t01/':'/pages/r01/'}>
   <header><span><FileText size={16}/></span><small>{team?'研究团队':'研究者 / 学者'}</small></header>
   <b>{ready?<>{number}<em>{team?'支':'位'}</em></>:'—'}</b><p><span>{caption}</span></p>
 </a>;
}
export default function HubMetrics({metrics,directory,loading=false,error=false}){
  return <section className="hub-kpis" aria-label="领域规模" aria-busy={loading}>
    {cards.map(([key,label,unit,caption])=>{
      if(directory&&['institutions','researchers'].includes(key))return <DirectoryCard key={key} directory={directory} team={key==='institutions'}/>;
      const metric=metrics?.[key];
      const ready=!loading&&!error&&metric?.status==='approved_public_indexed'&&metric.scope==='CURRENT_HUB_APPROVED_PUBLIC_INDEXED'&&Number.isSafeInteger(metric.value)&&metric.value>=0;
      const catalogCount=metric?.publicCatalogRecordCount;
      const hasCatalogCount=!loading&&!error&&key==='publications'&&metric?.basis==='INCOMPLETE_PILOT_INDEX'&&metric.scope==='CURRENT_HUB_APPROVED_PUBLIC_INDEXED'&&Number.isSafeInteger(catalogCount)&&catalogCount>=0;
      const paperCaption=Number.isSafeInteger(metric?.pendingVisibleCount)&&metric.pendingVisibleCount>0?`规则纳入 · 待核验${metric.pendingVisibleCount}项`:'按已确认领域规则纳入';
      const reason=loading?'正在读取统计…':error?'读取失败，请重试。':ready?(key==='publications'?paperCaption:caption):hasCatalogCount?'公开目录记录 · 论文去重待核验':metric?.status==='unverified_scope_or_entity'?(key==='publications'?'论文去重与领域纳入待核验':'此项统计口径待核验'):'统计暂不可用';
      return <article className="hub-kpi" key={key}><header><span><FileText size={16}/></span><small>{label}</small></header><b>{ready?<>{metric.value}<em>{unit}</em></>:hasCatalogCount?<>{catalogCount.toLocaleString('zh-CN')}<em>条</em></>:'—'}</b><p><span>{reason}</span></p></article>;
    })}
  </section>;
}
