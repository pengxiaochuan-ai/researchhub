import {requestHash,researchError} from '../research-studies/contract.mjs';
import {pairIssues,hasPair} from '../../src/analysis-readiness.js';

const invalidPair=()=>{throw researchError(409,'FEATURE_VISIT_PAIR_INVALID','请由方案负责人核对基线和复测访视的三项原件必采要求。');};

export function featureVisits(plans){
 const present=({code,name,sequence})=>({code,name,sequence});
 if(!hasPair(plans))return {visits:plans.filter(p=>!p.allowRepeat).map(present)};
 if(pairIssues(plans).length)invalidPair();
 const marked=plans.filter(v=>hasPair([v]));
 return {visits:marked.map(present),fixedPair:true};
}

// Only a role hint and, for the designated collector, read-only parameters
// are exposed to the browser. Account IDs never become approval inputs.
export function featureAssignment(setup,user,issues){
 if(setup===null)return {};
 if(issues.length||!setup.collectorId||!setup.reviewerId||setup.collectorId===setup.reviewerId)
  return {featureAssignment:'blocked'};
 if(user.accountId===setup.collectorId)return {featureAssignment:'collector',fixedVariables:setup.variables};
 return {featureAssignment:user.accountId===setup.reviewerId?'reviewer':'other'};
}

export function featureBinding({setup,featureAssignment},ownerId,variables,action){
 if(setup===null)return {};
 if(featureAssignment==='blocked'||ownerId!==setup.collectorId||
    ['submit','extract','pair'].includes(action)&&featureAssignment!=='collector'||
    ['approve','release'].includes(action)&&featureAssignment!=='reviewer')
  throw researchError(403,'FEATURE_AUTHORITY_REQUIRED','请核对方案指定的归档人、独立审批人及当前权限。');
 if(requestHash(variables)!==requestHash(setup.variables))
  throw researchError(409,'FEATURE_SOURCE_CHANGED','提取参数与当前方案不一致，请刷新并核对方案。');
 return {setupHash:requestHash(setup)};
}

export function incompatible(modality,c,observed){
 if(modality==='tongue')return observed.width!==c.width||observed.height!==c.height;
 return observed.sampleRateHz!==c.sampleRateHz||modality==='audio'&&
  (observed.channels!==1||observed.bitsPerSample!=null&&observed.bitsPerSample!==c.pcmBits);
}

// Never combine a measurement from one participant with another participant's
// follow-up. The same predicate applies to frozen sources and extraction receipts.
export function hasFeaturePair({inventory,definition,measurements}){
 const [a,b]=definition.visits;
 const pairs=new Map();
 for(const item of inventory){
  if(item.qualityStatus!=='passed'||incompatible(item.modality,definition.variables[item.modality].conditions,item.acquisition))continue;
  if(measurements){
   const r=measurements[item.registrationId];
   if(r?.state!=='measured'||r.modality!==item.modality||!Number.isFinite(r.value))continue;
  }
  const key=item.row+'-'+item.modality;
  const seen=pairs.get(key)??new Set();
  seen.add(item.code);
  if(seen.has(a)&&seen.has(b))return true;
  pairs.set(key,seen);
 }
 return false;
}
export function requireFeaturePair(plan){
 if(!hasFeaturePair(plan))throw researchError(409,'FEATURE_NO_PAIR','同一人两次访视须有同类、通过质控且采集条件相符的原件。请核对提取参数和逐件结果。');
}
