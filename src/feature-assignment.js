// A person who is the only available reviewer cannot also collect the files.
function partners(people,others){
 if(!others.length)return [];
 return others.length===1?people.filter(p=>p.id!==others[0].id):people;
}

export function assignmentOptions({collectors,reviewers,checks}, {collectorId,reviewerId}){
 const usable=partners(collectors,reviewers);
 const collector=collectors.find(x=>x.id===collectorId);
 const reviewer=reviewers.find(x=>x.id===reviewerId);
 const check=checks?.find(x=>x.id===collectorId);
 const same=!!collectorId&&collectorId===reviewerId;
 const ready=Boolean(collector&&reviewer&&!same);
 const missing=[];
 if(check&&!collector){
  if(!check.collect)missing.push('访视采集');
  if(!check.upload)missing.push('原件上传');
  if(!check.agentReady)missing.push('岐研 AI 文件工具');
  if(!check.analyze)missing.push('统计分析');
 }
 const choices=reviewers.filter(x=>x.id!==collectorId);
 // Never replace an existing assignment during a refresh or a partial edit.
 const possible=collectorId?usable.filter(p=>p.id===collectorId):
  usable.filter(p=>p.id!==reviewerId);
 const others=possible.length===1?reviewers.filter(p=>p.id!==possible[0].id&&(!reviewerId||p.id===reviewerId)):[];
 const suggestion=!ready&&others.length===1?{collector:possible[0],reviewer:others[0]}:null;
 let problem='';
 if(same)problem='采集人不能审批自己的申请，请另选一人。';
 else if(collectorId&&!collector){
  problem=missing.length?check.name+' 缺少'+missing.join('、')+'。':
   checks&&!check?'原采集人已不在有效成员名单中，请核对账号、课题组和研究成员资格。':'原采集人资格已变化，请核对采集、文件及分析权限。';
 }else if(reviewerId&&!reviewer)problem='原审批人已无审批资格，请核对租户管理员身份。';
 else if(!reviewers.length)problem='缺少可独立审批的租户管理员。';
 else if(!usable.length)problem=collectors.length?'唯一可采集的人也是唯一审批人，请另安排采集人。':'缺少可归档、申请提取并分析的采集人。';
 else if(collector&&!choices.length)problem='请更换采集人，保留一位独立审批人。';
 return {collector,reviewer,check,ready,problem,suggestion,usable,choices};
}
