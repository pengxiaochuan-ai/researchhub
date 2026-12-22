import test from 'node:test';
import assert from 'node:assert/strict';
import * as ai from '../src/article-ai-session.js';
import {safeAuthenticatedReturnTo} from '../src/route-context.js';
import {safeSessionReturn} from '../src/session-lifecycle.js';
import {studyDataHistoryHref} from '../src/study-data-navigation.js';
import {readReportQaRoute,reportQaHref} from '../src/report-asset-qa.js';

const scope={studyGroupId:'group-b',researchProjectId:'project-2'};
const entry='/pages/ai01/?studyGroupId=group-b&researchProjectId=project-2';
const user={studyGroups:[
  {id:'group-a',researchProjects:[{id:'default'}]},
  {id:'group-b',researchProjects:[{id:'project-1'},{id:'project-2',name:'目标研究'}]}
]};
const parse=href=>ai.readArticleAiRoute(new URL(href,'http://localhost').search);

test('S01 project survives login, session creation, history, deletion and reload',()=>{
  assert.equal(ai.hubAiHref(undefined,undefined,scope),entry);
  const route=parse(entry);
  assert.deepEqual(route,{kind:'hub',...scope});
  const first=ai.hubAiRouteHref(route,'first');
  assert.deepEqual(parse(first),{...route,sessionId:'first'});
  const second=studyDataHistoryHref('second',parse(first));
  assert.deepEqual(parse(second),{...route,sessionId:'second'});
  assert.equal(studyDataHistoryHref(undefined,parse(second)),entry);
  for(const href of [entry,first,second]){
    assert.equal(safeSessionReturn(href),href);
    assert.equal(safeAuthenticatedReturnTo(href),href);
  }
});

test('explicit project must belong to the exact group, including after account change',()=>{
  assert.deepEqual(ai.resolveHubAiScope(user,parse(entry)),scope);
  assert.deepEqual(ai.resolveHubAiScope(user,{kind:'none'}),{studyGroupId:'group-a',researchProjectId:'default'});
  assert.equal(ai.resolveHubAiScope(user,parse(entry.replace('group-b','group-a'))),null);
  assert.equal(ai.resolveHubAiScope(user,parse(entry+'-unknown')),null);
  assert.equal(ai.resolveHubAiScope({studyGroups:user.studyGroups.slice(0,1)},parse(entry)),null);
  assert.equal(ai.resolveHubAiScope(user,{kind:'invalid'}),null);
});

test('project links reject incomplete, duplicate, upload, article and mixed report contexts',()=>{
  for(const href of [entry.split('&')[0],entry.replace('studyGroupId=group-b&',''),entry.replace('group-b',''),
    entry+'&studyGroupId=group-b',entry+'&researchProjectId=project-2',entry+'&uploadStudyId=s1',
    entry+'&uploadSubjectId=s2',entry+'&articleId=pmc-PMC123',entry+'&reportQa=1',entry+'&sessionId=a&sessionId=b']){
    assert.deepEqual(parse(href),{kind:'invalid'});
    assert.equal(safeAuthenticatedReturnTo(href),'/pages/p01/');
    assert.equal(safeSessionReturn(href),'/pages/p01/');
  }
  assert.throws(()=>ai.hubAiHref('session','study',scope));
  const report=reportQaHref(scope,'asset',1);
  assert.deepEqual(readReportQaRoute(report.split('?')[1]).scope,scope);
  assert.equal(safeSessionReturn(report),report);
  assert.equal(safeAuthenticatedReturnTo(ai.articleAiHref('pmc-PMC123')),ai.articleAiHref('pmc-PMC123'));
});
