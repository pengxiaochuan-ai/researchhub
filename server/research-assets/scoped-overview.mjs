import {authorizeBusinessAssetStudy} from './business-access.mjs';
import {catalogError} from '../../scripts/research-assets-catalog-contract.mjs';
import {createAssetCatalogReader,presentAssetCatalog,visibleCatalogAsset} from '../../scripts/local-research-assets-catalog-read.mjs';
import {previewAssetView,presentAssetViews,sourceNames} from '../../scripts/research-assets-catalog-views.mjs';
import {readAssetCollaborations} from '../../scripts/local-research-assets-access.mjs';
import {presentAssetOverview} from '../../scripts/research-assets-overview.mjs';

// Caller owns a single locked app-role transaction. Even excluded studies need
// current authorization for scope selection, creation choices and the cursor.
export async function readScopedOverview({user,tx,parsed,projects,context,loadRecords,assertSources}){
 const a=await tx.account.findFirst({where:{id:user.accountId,tenantId:user.tenantId},include:{tenant:true}});
 if(!a||a.status!=='active'||a.tenant.status!=='active'||a.authVersion!==user.authVersion||
    a.role!==user.role||a.isTenantAdmin!==(a.role==='tenant_admin')){
  throw catalogError('AUTHORIZATION_REVOKED',401,'当前身份已变化，请重新登录。');
 }
 const parts=[],clock=Date.now(),{studyFilter,selection,previewTab}=parsed;
 const query={...parsed.query,page:'1',pageSize:'50'};
 let selectedAsset,selectedPreview;
 for(const candidate of projects){
  const s=candidate.scope;
  await context(tx,s);
  let p;
  try{p=await authorizeBusinessAssetStudy({tx,user,scope:{tenantId:user.tenantId,...s},permission:'artifact.read'});}
  catch(e){if(e.status===403)continue;throw e;}
  const part={scope:s,identityRevision:p.identityRevision,label:p.projectName,
   canCreate:candidate.canCreate&&p.permissions.includes('artifact.create')};
  if(studyFilter&&(s.studyGroupId!==studyFilter.studyGroupId||s.researchProjectId!==studyFilter.researchProjectId)){
   parts.push({...part,scopeOnly:true});
   continue;
  }
  const records=await loadRecords(tx,p,assertSources);
  const catalog=presentAssetCatalog({records,principal:p,query,now:clock,allItems:true});
  const contextRows=presentAssetCatalog({records,principal:p,query:{page:'1',pageSize:'50'},now:clock,allItems:true}).items;
  if(selection){
   const record=records.find(r=>r.registry.assetId===selection.id);
   if(record)selectedAsset=visibleCatalogAsset(record,p,clock,selection.version,records)?.row;
   if(studyFilter&&selectedAsset&&previewTab){
    // Same principal and exact records as this row. The native preview reader
    // still checks fixed version visibility at read time and never loads a body.
    const reader=createAssetCatalogReader({
     withAccess:(_user,_permission,run)=>run(tx,p),
     loadRecords:async()=>records,previewProjection:previewAssetView
    });
    selectedPreview=await reader.preview(user,selection.id,selection.version,previewTab);
   }
  }
  let view=null;
  if(parsed.tab==='collaborations'){
   view=await readAssetCollaborations({tx,p,records,query:{...query,collaborationView:parsed.collaborationView},
    now:()=>clock,allItems:true,runtimeBusiness:true});
  }else if(parsed.tab!=='list'){
   view=presentAssetViews({type:parsed.tab,records,principal:p,query,now:clock,allItems:true,
    knowledgeDocuments:await sourceNames(tx,p,records.flatMap(r=>r.policies))});
  }
  parts.push({...part,catalog,contextRows,view,trend:presentAssetViews({type:'usage',records,principal:p,query,now:clock})});
 }
 const value=presentAssetOverview({parts,user,...parsed,selectedAsset,now:clock});
 return selectedPreview?{...value,selectedPreview}:value;
}
