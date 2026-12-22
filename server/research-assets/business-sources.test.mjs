import test from'node:test';import assert from'node:assert/strict';import{assetDigest}from'../../scripts/research-assets-registration-contract.mjs';import{createBusinessAssetSources}from'./business-sources.mjs';
const p={tenantId:'t',studyGroupId:'g',researchProjectId:'project',accountId:'actor',isTenantAdmin:true};
test('source validation fails closed for unknown, multiple, cyclic or missing asset origins',async()=>{const sources=createBusinessAssetSources({readReport:()=>assert.fail('not native')});const tx={$queryRawUnsafe:async()=>[]};for(const value of [{sourceKind:'upload',sourceBindings:[]},{sourceKind:'author',sourceBindings:[{}]},{sourceKind:'artifact',sourceBindings:[{},{}]},{assetId:'rhab-self',sourceKind:'artifact',sourceBindings:[{kind:'artifact',id:'rhab-self',version:1,contentHash:'a'.repeat(64)}]}])assert.equal(await sources(tx,p,value),false);assert.equal(await sources(tx,p,{sourceKind:'author',sourceBindings:[]}),true);});
test('copied assets require current fixed source body permission and digest, and reject withdrawal',async()=>{const md='Synthetic source',hash=assetDigest(md),policy={assetId:'rhab-copy',sourceKind:'artifact',sourceBindings:[{kind:'artifact',id:'rhab-source',version:1,contentHash:hash}]},record={registry:{...p,kind:'protocol',assetId:'rhab-source',ownerAccountId:'actor',workingVersionNo:1,workingState:'approved',deletedAt:null},policies:[{version:1,sourceValid:true,sourceKind:'author',sourceBindings:[],contentHash:hash,artifactVersionId:'source-v1',metadata:{title:'Source',domains:[]}}],events:[],grants:[],family:{family:'business',maxVersions:2147483647,maxOperations:2147483647}};
let allowed=true,text=md;const tx={$queryRawUnsafe:async()=>[{allowed}],researchArtifactVersion:{findFirst:async()=>({contentMd:text})}},sources=createBusinessAssetSources({readReport:()=>assert.fail(),loadRecords:async()=>[record]});assert.equal(await sources(tx,p,policy),true);allowed=false;assert.equal(await sources(tx,p,policy),false);allowed=true;text+=' altered';assert.equal(await sources(tx,p,policy),false);text=md;record.events.push({type:'withdrawn',version:1,revision:2});assert.equal(await sources(tx,p,policy),false);});

test('verified report is passed to this check only, never reused after source changes',async()=>{
 const md='synthetic',contentHash=assetDigest(md),ref={kind:'artifact',id:'report',version:1,contentHash};
 const value={artifact:{...p,id:'report',ownerAccountId:p.accountId,status:'released',typeKey:'analysis_report',currentVersionNo:1},
  version:{id:'v',versionNo:1,contentMd:md,contentHash},basis:{studyId:'s',snapshotId:'snap'},source:{id:'run'}};
 const check=createBusinessAssetSources({readReport:async()=>value});
 const args=[{$queryRawUnsafe:async()=>[{id:'s'}]},p,{sourceKind:'artifact',sourceBindings:[ref]}];
 const records=[];
 assert.equal(await check(...args,x=>records.push(x)),true);
 assert.equal(records[0].value,value);assert.equal(records[0].target.studyId,'s');
 value.artifact.status='withdrawn';
 assert.equal(await check(...args,x=>records.push(x)),false);
 assert.equal(records.length,1);
});
