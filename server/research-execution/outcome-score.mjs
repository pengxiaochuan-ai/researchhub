import {getSourceFormProfile} from '../research-capture/source-profiles.mjs';
import {ratingSheets} from '../research-capture/visit-rating-sheets.mjs';
import {createResearchFormPolicy} from '../research-capture/form-policy.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {requestHash,researchError} from '../research-studies/contract.mjs';

function fingerprint({schema,scoring}){
 const {visitInstrument,...fields}=schema;
 return requestHash([fields,scoring]);
}
const sources=new Map([
 [getSourceFormProfile('phq9-zh-CN-v1'),'phq9_total','PHQ-9 总分'],
 [getSourceFormProfile('fang-2023-table5-v1'),'fang_total','表5 肝郁气滞证总分'],
 [ratingSheets.find(f=>f.scoring.algorithm==='hamd17-items-v1'),'hamd17_total','HAMD-17 总分']
].map(([form,scoreKey,name])=>[fingerprint(form),Object.freeze({scoreKey,name,unit:'分'})]));

export function scoreSource(form){
 return form?.schema&&form.scoring?sources.get(fingerprint(form))??null:null;
}
export function scoreField(form){
 const s=scoreSource(form);
 return s?{key:s.scoreKey,label:s.name,type:'number',unit:s.unit}:null;
}
export function scoreOutcome(form,role,timepointCode){
 const source=scoreSource(form);
 if(!source||!form.id||!Number.isSafeInteger(form.versionNumber)||!['primary','secondary'].includes(role)||!timepointCode)return null;
 const hash=requestHash({formId:form.id,versionNumber:form.versionNumber,schema:form.schema,scoring:form.scoring,role,timepointCode});
 return {key:'rh_score_'+hash,versionNumber:1,role,...source,sourceType:'form_score',
  dataFieldKey:null,scaleVersionId:null,direction:null,timepointCode};
}
export function matchesScoreOutcome(row,form){
 if(row?.sourceType!=='form_score')return false;
 const expected=scoreOutcome(form,row.role,row.timepointCode);
 return !!expected&&Object.entries(expected).every(([k,v])=>row[k]===v);
}

let calculator;
function getCalculator(){
 if(!calculator){
  const {load}=runtimeDependencies({coreRoot:process.env.HUB_CORE_DIR,digest:process.env.HUB_CORE_MANIFEST_SHA256,requirePrivate:process.env.NODE_ENV==='production'});
  const keys=['normalizeFormSchema','normalizeAndValidateAnswers','scorePublishedFormResponse','scoreFormResponse'];
  calculator=createResearchFormPolicy(Object.fromEntries(keys.map(k=>[k,load('study-operations/study-forms-policy',k)])));
 }
 return calculator;
}
function mismatch(){throw researchError(409,'FORM_SCORE_MISMATCH','量表版本或计分与原答卷不一致，请核对后重新放行。');}
export function scoreValue(form,revision){
 if(!scoreSource(form)||!form.id||revision?.formVersionId!==form.id||revision.scoreAlgorithm!==form.scoring.algorithm)mismatch();
 let actual;
 const policy=getCalculator();
 try{actual=policy.scorePublishedFormResponse(form.schema,form.scoring,revision.answers);}
 catch{mismatch();}
 if(!revision.score||requestHash(actual)!==requestHash(revision.score))mismatch();
 if(!actual.complete||actual.scoreComplete===false||actual.missingRequired||actual.unresolvedItems?.length||
    actual.pulseReviewRequired||!Number.isFinite(actual.total))return null;
 return actual.total;
}
