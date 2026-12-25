import {invalid,only,researchError,validateMutation,requestHash} from '../research-studies/contract.mjs';
import {candidates,validConditions} from './feature-candidates.mjs';
import {validFeatureSelection} from './feature-decode.mjs';

export const modalities=Object.keys(candidates);
export const deny=()=>{throw researchError(403,'FEATURE_AUTHORITY_REQUIRED','请核对分析权限、原件归属和独立审核身份。');};
export const stale=()=>{throw researchError(409,'FEATURE_SOURCE_CHANGED','访视、同意、原件或审批版本发生变化，请刷新并重新核对。');};
export const guard=condition=>{if(!condition)stale();};
export const id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(s);
export const transitions={
 submit:'submitted',approve:'approved',reject:'rejected',extract:'extracted',release:'released',pair:'paired',revoke:'revoked',
};
export function actions(status,own,admin){
 if(own)return ({approved:['extract'],released:['pair']})[status]??[];
 if(!admin)return [];
 return ({submitted:['approve','reject'],approved:['revoke'],extracted:['release','reject'],released:['revoke'],paired:['revoke']})[status]??[];
}
export function validateFeatureCommand(command){
 validateMutation(command);
 const {action,reason,definition,protocolVersionId,planId,version}=command;
 if(typeof action!=='string'||!Object.hasOwn(transitions,action))invalid();
 const submitting=action==='submit';
 only(command,['action','requestKey','reason',...submitting?['definition','protocolVersionId']:['planId','version']]);
 if(!['extract','pair'].includes(action)||reason!==undefined){
  if(typeof reason!=='string'||!reason.trim()||reason.length>500||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(reason))invalid();
 }
 if(!submitting){
  if(!id(planId)||!Number.isSafeInteger(version)||version<1||version>5)invalid();
  return;
 }
 only(definition,['visits','subjectIds','variables']);
 const {visits,subjectIds,variables}=definition;
 if(!id(protocolVersionId)||!Array.isArray(visits)||visits.length!==2||visits[0]===visits[1]||!visits.every(id)||
    !Array.isArray(subjectIds)||!subjectIds.length||subjectIds.length>24||
    !subjectIds.every(id)||new Set(subjectIds).size!==subjectIds.length)invalid();
 only(variables,modalities);
 for(const kind of modalities){
  const item=variables[kind];only(item,['conditions','selection']);
  if(!validConditions(kind,item.conditions)||!validFeatureSelection(kind,item.conditions,item.selection))invalid();
 }
}
// These identifiers, units and digests must never come from a browser.
export function approvedPlan(definition,approvalId){
 const variables={};
 for(const kind of modalities)variables[kind]={...definition.variables[kind],...candidates[kind],reviewId:approvalId,reviewStatus:'approved'};
 return {visits:definition.visits,variables};
}
export function eventHash({tenant_id,study_group_id,research_project_id,study_id,plan_id,owner_id,actor_id,version,action,audit_id,previous_hash,payload}){
 return requestHash({tenant_id,study_group_id,research_project_id,study_id,plan_id,owner_id,actor_id,version,action,audit_id,previous_hash,payload});
}
