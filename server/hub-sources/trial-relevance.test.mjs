import test from 'node:test';
import assert from 'node:assert/strict';
import {orderAgentCandidates,trialFocus,trialSignal} from './trial-relevance.mjs';
import {prepareAgentHubQuery} from './search-projection.mjs';

const depression=prepareAgentHubQuery('【科研问题】电针治疗抑郁症有哪些高质量随机对照试验？请简要列出并注明来源。');
const insomnia=prepareAgentHubQuery('针刺治疗失眠的随机对照试验证据如何？');
const abstract=(title,snippet)=>({title,snippet,snippetField:'abstract',searchRank:1});
const primary=abstract('Electroacupuncture for depression: a randomized controlled trial','Patients with depression were randomly assigned to electroacupuncture or sham.');
test('local RCT ranks actual human intervention arms before incidental mentions and non-primary material',()=>{
 const others=[
  abstract('Electroacupuncture for depression: a randomized trial','Patients received sham electroacupuncture or medication.'),
  abstract('Sham electroacupuncture for depression: a randomized trial','Patients with depression compared drugs and a placebo.'),
  abstract('Retracted: electroacupuncture for depression: a randomized trial','Patients received electroacupuncture.'),
  abstract('耳穴电针治疗心脾两虚型抑郁症的随机对照试验','患者随机分为电针组与对照组。'),
  abstract('Electroacupuncture for depression','Background: Previous randomized trials used medication. Patients received electroacupuncture.'),
  abstract('Electroacupuncture for depression','This is not a randomized trial.'),
  abstract('Clinical interventions for depression: a randomized trial','Background: electroacupuncture was previously reported. Patients with depression were randomized to drugs.'),
  abstract('Electroacupuncture for post-stroke depression: a randomized controlled trial','Participants received electroacupuncture.'),
  abstract('Electroacupuncture for depression: a randomized controlled trial in rats','Animals were assigned randomly.'),
  abstract('Electroacupuncture for depression: protocol for a randomized controlled trial','Methods: patients will be randomized.'),
  abstract('Systematic review of randomized controlled trials of electroacupuncture for depression','A total of 12 trials.'),
  abstract('Electroacupuncture for depression: secondary analysis of a randomized trial','Patients with depression were randomly assigned.'),
  abstract('Electroacupuncture for depression: a non-randomized trial','Methods: non-randomized controlled trial'),
  abstract('Acupuncture with medication for depression: a randomized clinical trial','In an earlier study participants received electroacupuncture.'),
  abstract('Electroacupuncture for pain: a randomized clinical trial','Depression was a secondary outcome.'),
  {...primary,snippetField:'title'},
  {...primary,snippetField:'body'}
 ];
 const focus=trialFocus(depression);
 assert.equal(trialSignal(focus,primary),0);
 for(const hit of others)assert(trialSignal(focus,hit)>0,hit.title);
 const rows=[...others,primary].map((hit,i)=>({kind:i?'publication':'pmc',hit}));
 assert.deepEqual(orderAgentCandidates(rows,depression,1).map(v=>v.hit),[primary]);
 assert.deepEqual(orderAgentCandidates(rows,prepareAgentHubQuery('电针 抑郁'),1).map(v=>v.hit),[others[0]]);
});
test('a generic treatment trial must preserve named population, study design and intervention',()=>{
 const focus=trialFocus(insomnia);
 const direct=abstract('Acupuncture for chronic insomnia: randomized controlled trial','Patients were randomly allocated to acupuncture or sham.');
 assert.equal(trialSignal(focus,direct),0);
 for(const note of ['subgroup','combined with treatment','exploratory','secondary outcome','comorbid insomnia'])
  assert.equal(trialSignal(focus,{...direct,title:direct.title+' '+note}),1,note);
 const other=trialFocus(prepareAgentHubQuery('艾灸治疗失眠的随机试验？'));
 assert.equal(trialSignal(other,abstract('艾灸治疗失眠的随机对照试验','失眠患者随机分为艾灸组和对照组。')),0);
 assert(trialSignal(other,direct)>1);
 assert.equal(trialFocus(prepareAgentHubQuery('电针治疗成人抑郁症的随机对照试验')),null);
 assert.equal(trialFocus(prepareAgentHubQuery('电针治疗抑郁症的系统综述')),null);
});
