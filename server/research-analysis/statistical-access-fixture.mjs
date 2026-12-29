// Only used inside the isolated, rollback-only feature flow transaction.
export async function setupDescriptiveTool(tx,tenantId,admin){
 const key='descriptive-statistics';
 await tx.tenantFeatureEntitlement.upsert({where:{tenantId_featureKey:{tenantId,featureKey:'research_methods_worker'}},
  update:{enabled:true},create:{tenantId,featureKey:'research_methods_worker',enabled:true}});
 const agent=await tx.agent.create({data:{tenantId,key:'synthetic-analysis',type:'research',name:'Synthetic',opencodeRoot:'test-only'}});
 const skill=await tx.skill.create({data:{tenantId,key,name:'Synthetic descriptive',kind:'quality_alert',intent:'Synthetic only',
  backend:{lib:'research-methods-worker',call:key,executorKey:key,operatorVersion:'descriptive-v1',runtime_state:'ready'},
  ioContract:{},rules:{llm_forbidden:true},onViolation:{},status:'published',version:1}});
 await tx.skillAssignment.create({data:{tenantId,agentId:agent.id,skillId:skill.id,accountId:admin,scopeKey:admin,enabled:true}});
 return {agentId:agent.id,skillId:skill.id};
}
