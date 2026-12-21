import {normalizePreparationConfig} from '../../scripts/research-execution-preparation-contract.mjs';
import {invalid,only,requestHash,researchError} from '../research-studies/contract.mjs';

const blocked=message=>{throw researchError(409,'CRF_MATERIALS_INCOMPLETE',message);};
const placeholder=/^(?:新字段|新结局|新访视|合成CRF草稿|待(?:定|填写|补充|完善|确认|核对|核实|明确|更新|选择|录入|讨论)|未(?:定|填|填写|补充|确认|明确|知|命名)|占位(?:符)?|暂无|不详|tbd|todo|tba|null|undefined|[-_?./…—]*)$/i;
function incomplete(value){
 const label=value.normalize('NFKC').replace(/[\s\p{Cf}]/gu,'').replace(/[。.!！]+$/u,'');
 return value.includes('\0')||placeholder.test(label)||label.endsWith('(待确认)');
}

// Only a selector comes from the browser. Normalize the saved source using the
// preparation whitelist before the native policy, which preserves extra keys.
export function buildCrfSnapshot(config,selection,policy){
 const keys=['outcomeKey','fieldKey','visitKey'];
 only(selection,keys);
 if(keys.some(k=>!Object.hasOwn(selection,k)||typeof selection[k]!=='string'||!selection[k]))invalid();
 const {outcomeKey,fieldKey,visitKey}=selection;
 let source,schema;
 try{
  source=normalizePreparationConfig(config);
  schema=policy.normalizeFormSchema(source.form.schema);
 }catch(e){
  if(e.code!=='ERR_ASSERTION'&&!e.message?.startsWith('FORM_SCHEMA_'))throw e;
  blocked('请核对并保存表单字段、选项、范围及结局映射。');
 }
 const {form,outcomes,mappings}=source;
 const mapping=mappings.find(m=>m.outcomeKey===outcomeKey&&m.fieldKey===fieldKey);
 if(!mapping?.visitKeys.includes(visitKey))blocked('主要结局、采集字段和访视需与已保存的映射一致。');
 const {key,label,definition,unit}=outcomes.find(o=>o.key===outcomeKey);
 if(incomplete(label)||incomplete(definition))blocked('请先补齐主要结局名称和操作定义。');
 if(incomplete(unit))blocked('请填写主要结局的单位。没有单位时请明确填写“无单位”。');
 if(mapping.unit&&mapping.unit!==unit)blocked('主要结局与采集字段的单位不一致，请核对后重新保存。');
 if(incomplete(form.name)||schema.fields.some(field=>incomplete(field.label)))blocked('请填写表单名称及各字段的正式名称。');
 if(schema.fields.some(f=>f.options?.some(o=>(typeof o==='string'?o:o.label)==='待确认选项')))
  blocked('请将表单的待确认选项改为实际选项名称。');
 if(new Set(source.visits.map(v=>v.key.toUpperCase())).size!==source.visits.length)blocked('访视编号仅大小写不同，请核对并修改。');
 const visits=source.visits.filter(v=>mapping.visitKeys.includes(v.key))
  .sort((a,b)=>a.order-b.order).map(({key,name})=>({key,name}));
 if(visits.some(v=>incomplete(v.name)))blocked('请先补充适用访视的名称。');
 return {form:{key:form.key,name:form.name,schema},visits,outcome:{key,label,definition,unit,fieldKey,visitKey}};
}

// Caller revalidates the reviewed snapshot under the study lock, then writes
// the decision, audit and receipt in this same transaction. Never upsert a
// previous publication or acquire a scoring rule from a default template.
export async function publishCrfMaterials(tx,user,ctx,snapshot,reviewId){
 if(!ctx.tenantId||ctx.tenantId!==user.tenantId||!user.accountId||!ctx.studyGroupId||!ctx.executionProjectId)
  throw researchError(403,'CRF_TARGET_FORBIDDEN','当前账号无法在该研究发布表单。');
 if(typeof reviewId!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(reviewId))invalid();
 const {form,outcome}=snapshot;
 const scope={tenantId:ctx.tenantId,studyGroupId:ctx.studyGroupId,researchProjectId:ctx.executionProjectId,createdBy:user.accountId};
 const source=requestHash({reviewId}).slice(0,40),versionNumber=1,now=new Date();
 const template=await tx.formTemplate.create({data:{
  ...scope,key:'crf_'+source,name:form.name,status:'active'
 }});
 const fixed=await tx.formVersion.create({data:{
  ...scope,templateId:template.id,versionNumber,status:'locked',lockedAt:now,schema:form.schema
 }});
 const primary=await tx.outcomeDefinition.create({data:{
  ...scope,key:'crf_primary_'+source,versionNumber,name:outcome.label,role:'primary',
  sourceType:'data_field',dataFieldKey:outcome.fieldKey,timepointCode:outcome.visitKey.toUpperCase(),unit:outcome.unit,
  status:'published',publishedBy:user.accountId,publishedAt:now
 }});
 return {formVersionId:fixed.id,outcomeId:primary.id,versionNumber};
}
