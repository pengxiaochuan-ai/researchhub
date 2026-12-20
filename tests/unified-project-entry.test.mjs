import test from 'node:test';
import assert from 'node:assert/strict';
import {researchCreationHeader,researchProjectsUrl,studyOverviewHeader} from '../src/research-projects-session.js';
import {validateResearchDirectory,readResearchExecution} from '../src/research-directory-session.js';
import {realModeRouteState} from '../src/real-mode-route.js';
import {researchDesignHeader,makeDesignWorkspaceUrl} from '../src/research-design-session.js';
import {safeSessionReturn} from '../src/session-lifecycle.js';
import {safeAuthenticatedReturnTo} from '../src/route-context.js';

const scope={studyGroupId:'group',researchProjectId:'project'};
const design=makeDesignWorkspaceUrl('q02',scope);
const sample={key:'execution:project',kind:'execution',id:'project',executionProjectId:'project',studyGroupId:'group',
 title:'已授权课题',summary:'',status:'active',updatedAt:'2026-11-01T00:00:00Z',
 links:{primary:'/pages/s01/?studyGroupId=group&researchProjectId=project',design},
 capabilities:{canOpenStudy:true,canEdit:false}};
function validate(item){return validateResearchDirectory({items:[item],total:1,nextCursor:null,capabilities:{canCreateProject:true}});}
test('both Q02 headers and both study headers use the same project path without overriding design',()=>{
 const config={title:'demo',actions:[['演示']],nav:[['demo']]};
 const directory=researchCreationHeader(config,'q02','');
 assert.deepEqual(directory,researchCreationHeader(config,'q02','?researchProjects=1'));
 assert.equal(directory.title,'我的课题与草稿');
 assert.deepEqual(directory.crumbs.at(-1),['我的课题']);
 assert.deepEqual(studyOverviewHeader(config),researchCreationHeader(config,'s01','?researchStudy=1&studyId=S'));
 const search=new URL(design,'http://local').search;
 assert.equal(researchCreationHeader(config,'q02',search),config);
 assert.equal(realModeRouteState('q02',search,{configured:true}),'live');
 assert.equal(realModeRouteState('q02','',{configured:true,explicitDemo:true}),'demo');
 assert.equal(researchDesignHeader(config,'q02',search).crumbs[1][1],'q02');
});
test('sign-in return accepts only the exact directory selector and retains scoped design visits',()=>{
 for(const safe of [safeAuthenticatedReturnTo,safeSessionReturn]){
  for(const href of [researchProjectsUrl,design,'/pages/q02/'])assert.equal(safe(href),href);
  for(const suffix of ['&researchProjects=1','&designWorkspace=1','&studyGroupId=group','#invalid'])assert.equal(safe(researchProjectsUrl+suffix),'/pages/p01/');
 }
});
test('only the scoped design link for the current execution can be exposed',()=>{
 assert.equal(validate(sample).items[0].links.design,design);
 for(const url of [design+'&extra=x',design.replace('=group','=other'),design.replace('=project','=other'),design+'#x','https://other.invalid/']){
  assert.throws(()=>validate({...sample,links:{...sample.links,design:url}}));
 }
 assert.throws(()=>validate({...sample,executionProjectId:undefined}));
 assert.throws(()=>validate({...sample,capabilities:{canEdit:true,canOpenStudy:false}}));
 assert.throws(()=>validate({...sample,links:{primary:design}}));
});
test('execution response refuses invalid study mappings and malformed counts',async()=>{
 const value={profile:{displayName:'A',tenantName:'T'},group:{id:'group',name:'组'},project:{id:'project',studyGroupId:'group',name:'课题',canReadDrafts:false,canReadTasks:false,canOpenDesignWorkspace:false},capabilities:{canOpenStudy:true}};
 assert.equal((await readResearchExecution(async()=>({...value,linkedStudyId:'S'}),scope)).linkedStudyId,'S');
 for(const bad of [{linkedStudyId:'../s01/'},{linkedStudyId:''},{counts:{members:-1}},{counts:{tasks:'0'}}])await assert.rejects(readResearchExecution(async()=>({...value,...bad}),scope));
});
