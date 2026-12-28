// Shared plan and result vocabulary. Only the server derives values from the locked revisions.
export const pairedVersions=Object.freeze({sapVersion:'synthetic-paired-sap-v1',variableMapVersion:'synthetic-paired-map-v1'});
export const pairedCode=code=>typeof code==='string'&&/^[-A-Za-z0-9_]{1,80}$/.test(code)&&code!=='BASELINE';
// The approved code carries the role. A display name, first position or day zero cannot identify a baseline.
export function analysisBaseline(plans){
 const matches=plans?.filter(v=>v.code==='BASELINE')??[];
 return matches.length===1&&!matches[0].allowRepeat?matches[0]:null;
}
export const numericField=field=>['number','integer'].includes(field?.type);
export function validPairSelection(definition){
 const {pairedVisitCode,variables,sapVersion,variableMapVersion}=definition;
 if(!Object.hasOwn(definition,'pairedVisitCode'))return sapVersion!==pairedVersions.sapVersion&&variableMapVersion!==pairedVersions.variableMapVersion;
 return pairedCode(pairedVisitCode)&&sapVersion===pairedVersions.sapVersion&&variableMapVersion===pairedVersions.variableMapVersion&&
  variables.length<=10&&variables.every(v=>['number','integer'].includes(v?.valueType)&&typeof v.key==='string'&&v.key.length<=140)&&
  new Set(variables.map(v=>JSON.stringify([v.formVersionId,v.fieldKey]))).size===variables.length;
}
const pairRoles=['baseline','followup','change'];
export const pairColumns=variables=>variables.flatMap(v=>pairRoles.map(role=>({...v,key:v.key+'_'+role})));
export function pairedLabel(visitCode,variable,label){
 if(!visitCode)return label;
 const role=variable.key.split('_').at(-1);
 return label+' · '+({baseline:'基线',followup:'复查（'+visitCode+'）',change:'配对变化（'+visitCode+' 复查减基线）'})[role];
}
export const hasForm=(plan,id)=>plan?.requirements?.some(r=>r.kind==='form_response'&&r.config?.formVersionId===id);
