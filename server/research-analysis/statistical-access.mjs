// Mirrors the versioned formal descriptive worker. The native executor remains
// authoritative at admission, resume, publication, read and review.
const key='descriptive-statistics';
const effective=(rows,id)=>rows.find(x=>x.scopeKey===id)??rows.find(x=>x.scopeKey==='*');
function usable(skill,tenantId){
 const b=skill.backend;
 return (skill.tenantId===null||skill.tenantId===tenantId)&&skill.status==='published'&&skill.key===key&&
  b?.lib==='research-methods-worker'&&b.call===key&&b.executorKey===key&&b.runtime_state==='ready'&&
  b.operatorVersion==='descriptive-v1'&&skill.rules?.llm_forbidden===true;
}

export function resolveStatistics(agents,tenantId,id,admin=false,actor){
 const candidates=[];
 for(const agent of agents){
  if(agent.tenantId!==tenantId||agent.type!=='research'||agent.status!=='active')continue;
  const access=effective(agent.accesses,id);
  const bySkill=new Map();
  for(const row of agent.skills){
   if(row.tenantId!==tenantId||row.skill.key!==key||row.skill.status!=='published')continue;
   if(!bySkill.has(row.skillId))bySkill.set(row.skillId,[]);
   bySkill.get(row.skillId).push(row);
  }
  const options=[...bySkill.values()];
  const assigned=options.filter(rows=>effective(rows,id)?.enabled);
  // An ambiguous selection cannot establish which version will be used.
  if((admin||access?.enabled)&&assigned.length===1&&usable(assigned[0][0].skill,tenantId)){
   const skill=assigned[0][0].skill;
   return {status:'ready',agentId:agent.id,skillId:skill.id,version:skill.version};
  }
  if(!actor||admin||options.length!==1||agent._count.configs||agent._count.skills)continue;
  const [rows]=options,skill=rows[0].skill;
  if(!usable(skill,tenantId)||!effective(rows,actor)?.enabled)continue;
  const assignment=effective(rows,id);
  // Never replace explicit denials, grant a wildcard or open a chat agent.
  if(access?.enabled===false||assignment?.enabled===false)continue;
  candidates.push({agentId:agent.id,skillId:skill.id,version:skill.version,
   addAgent:!access,addSkill:!assignment});
 }
 return candidates.length===1?{status:'available',...candidates[0]}:{status:'unavailable'};
}

export async function statisticsFor(tx,tenantId,people,actor){
 const states=new Map();
 if(!people.length)return states;
 const enabled=await tx.tenantFeatureEntitlement.findFirst({where:{tenantId,featureKey:'research_methods_worker',enabled:true},select:{featureKey:true}});
 if(!enabled)return states;
 const scopeKey={in:[...new Set(['*',...people.map(x=>x.id),...(actor?[actor]:[])])]};
 const agents=await tx.agent.findMany({
  where:{tenantId,type:'research',status:'active',skills:{some:{tenantId,skill:{key,status:'published'}}}},
  orderBy:[{createdAt:'asc'},{id:'asc'}],
  select:{id:true,tenantId:true,type:true,status:true,
   accesses:{where:{tenantId,scopeKey},select:{scopeKey:true,enabled:true}},
   skills:{where:{tenantId,scopeKey,skill:{key,status:'published'}},select:{
    tenantId:true,skillId:true,scopeKey:true,enabled:true,
    skill:{select:{id:true,tenantId:true,key:true,version:true,status:true,backend:true,rules:true}}
   }},
   _count:{select:{configs:{where:{active:true,archivedAt:null}},skills:{where:{enabled:true,skill:{key:{not:key}}}}}}
  }
 });
 for(const p of people)states.set(p.id,resolveStatistics(agents,tenantId,p.id,p.review,actor));
 return states;
}
