import {pairedLabel} from '../../src/paired-analysis.js';
import {researchError} from '../research-studies/contract.mjs';
import {isRawPlan,validRawSelection,validRawCell} from '../../src/raw-technical-analysis.js';
import {assertT17Presentation,PRESENTATION_SCHEMA,rawReportVariable} from './t17-report-content.mjs';
const fail=()=>{throw researchError(409,'REPORT_SOURCE_INVALID','报告变量的固定表单来源不可核验，请重新核对。');};
function rawPresentation(manifest){
 const {rows}=manifest;
 const invalid=()=>{throw researchError(409,'REPORT_SOURCE_INVALID','基线原件或采集指标已变化，请重新核对。');};
 if(!validRawSelection(manifest)||manifest.statisticalUnit!=='subject'||!Array.isArray(rows)||!rows.length||rows.length>3||
    rows.length!==manifest.rowCount||rows.length!==manifest.subjectCount)invalid();
 const [variable]=manifest.variables;
 const subjects=new Set(),visits=new Set(),files=new Set(),registrations=new Set();
 const samples=rows[0]?.cells?.[0]?.source?.acquisition?.samples;
 if(!Number.isSafeInteger(samples)||samples<1)invalid();
 for(const row of rows){
  if(!row?.subjectId||subjects.has(row.subjectId)||!row.visitId||visits.has(row.visitId)||
     row.visitStatus!=='completed'||row.completionIntegrity!=='current'||row.followupVisit||
     !Array.isArray(row.cells)||row.cells.length!==1||
     !validRawCell(row.cells[0],variable))invalid();
  const {fileId,registrationId,acquisition}=row.cells[0].source;
  if(acquisition?.samples!==samples)invalid();
  if(files.has(fileId)||registrations.has(registrationId))invalid();
  files.add(fileId);registrations.add(registrationId);subjects.add(row.subjectId);visits.add(row.visitId);
 }
 return {schemaVersion:PRESENTATION_SCHEMA,sourceKind:manifest.sourceKind,subjectCount:rows.length,samples,variables:[rawReportVariable(variable.key)]};
}
/** Caller supplies only the approved manifest rederived by analysis.assertCurrent. No client labels. */
export function deriveT17Presentation(manifest,forms,normalizeSchema,canonicalManifestHash){
 if(isRawPlan(manifest))return rawPresentation(manifest);
 if(!Array.isArray(manifest?.variables)||!manifest.variables.length||!Array.isArray(manifest.rows)||!manifest.rows.length||!Array.isArray(forms)||new Set(forms.map(f=>f.id)).size!==forms.length)fail();
 const variables=manifest.variables.map(v=>{
  const form=forms.find(f=>f.id===v.formVersionId);if(!form||!['published','locked'].includes(form.status))fail();
  let fields;try{fields=normalizeSchema(form.schema).fields;}catch{fail();}
  const field=fields.find(f=>f.key===v.fieldKey),formDefinitionHash=canonicalManifestHash({schema:form.schema,scoring:form.scoring??null});
  if(!field||field.type!==v.valueType||(typeof field.unit==='string'&&field.unit.trim()?field.unit:null)!==v.unit)fail();
  for(const row of manifest.rows){const cells=row?.cells;if(!Array.isArray(cells)||cells.length!==manifest.variables.length||new Set(cells.map(c=>c.key)).size!==cells.length)fail();const source=cells.find(c=>c.key===v.key)?.source;if(source?.formVersionId!==v.formVersionId||source?.fieldKey!==v.fieldKey||source?.formDefinitionHash!==formDefinitionHash)fail();}
  return {key:v.key,formVersionId:v.formVersionId,fieldKey:v.fieldKey,label:pairedLabel(manifest.pairedVisitCode,v,field.label),valueType:field.type,unit:v.unit,formDefinitionHash};
 });
 const result={schemaVersion:PRESENTATION_SCHEMA,variables};assertT17Presentation(result);return result;
}
export async function readT17Presentation(tx,scope,manifest,{normalizeSchema,canonicalManifestHash}){
 if(isRawPlan(manifest))return rawPresentation(manifest);
 const ids=[...new Set(manifest?.variables?.map(v=>v.formVersionId)??[])].sort();if(!ids.length)fail();
 // Source locks precede the Run/Artifact/Job locks, matching the existing formal export order.
 const rows=await tx.$queryRaw`SELECT id FROM public.form_version WHERE "tenantId"=${scope.tenantId} AND "studyGroupId"=${scope.studyGroupId} AND "researchProjectId"=${scope.researchProjectId} AND id=ANY(${ids}::text[]) ORDER BY id FOR SHARE`;
 if(rows.length!==ids.length)fail();
 const forms=await tx.formVersion.findMany({where:{...scope,id:{in:ids},status:{in:['published','locked']}}});
 return deriveT17Presentation(manifest,forms,normalizeSchema,canonicalManifestHash);
}
