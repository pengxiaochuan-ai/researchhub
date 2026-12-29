import test from 'node:test';
import assert from 'node:assert/strict';
import {assignmentOptions} from '../src/feature-assignment.js';
const a={id:'A',name:'管理员甲'},b={id:'B',name:'管理员乙'},c={id:'C',name:'研究员'};
const team=(collectors,reviewers,collectorId='',reviewerId='',checks)=>assignmentOptions({collectors,reviewers,checks},{collectorId,reviewerId});
test('single reviewer is excluded even if also qualified to collect',()=>{
 const blocked=team([a],[a]);
 assert.equal(blocked.usable.length,0);
 assert.equal(blocked.suggestion,null);
 assert.match(blocked.problem,/唯一审批人/);
 const available=team([a,c],[a]);
 assert.deepEqual(available.usable,[c]);
 assert.deepEqual(available.suggestion,{collector:c,reviewer:a});
 assert.equal(available.ready,false);
 assert(team([a,c],[a],'C','A').ready);
});
test('multiple teams require a choice and never suggest replacing an existing assignee',()=>{
 assert.equal(team([a,b,c],[a,b]).suggestion,null);
 assert.equal(team([a,b,c],[a,b],'C').suggestion,null);
 const selected=team([a,b,c],[a,b],'B');
 assert.deepEqual(selected.choices,[a]);
 assert.deepEqual(selected.suggestion,{collector:b,reviewer:a});
 assert.equal(team([a,b,c],[a,b],'B','B').ready,false);
 assert.equal(team([a,b,c],[a,b],'B','B').suggestion,null);
 assert.match(team([a,b],[a,b],'B','B').problem,/不能审批/);
 assert.equal(team([c],[a],'X','A').suggestion,null);
 assert.equal(team([c],[a],'C','X').suggestion,null);
 assert.equal(team([c],[],'C','A').ready,false);
});
test('a revoked tool or permission is distinguished from an unavailable member',()=>{
 const current={...c,collect:true,upload:true,agentReady:false,analyze:false};
 const checked=team([a],[a],'C','A',[current]);
 assert.match(checked.problem,/岐研 AI 文件工具、统计分析/);
 assert.equal(checked.ready,false);
 assert.match(team([a],[a],'C','A',[]).problem,/成员名单/);
 assert.doesNotMatch(team([a],[a],'C','A').problem,/成员名单|研究员/);
});
