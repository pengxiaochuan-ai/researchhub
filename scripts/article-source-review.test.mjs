import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildArticleSourceReview} from './article-source-review.mjs';

const protocol=JSON.parse(readFileSync(new URL('../docs/testing/evidence/article-source-differences-20261202/real-protocol-v10-partial.json',import.meta.url))).message.meta.provenance.articleEvidence;
const pack=(abstract,body)=>({packHash:'synthetic-only',fragments:[{id:'a',field:'abstract',role:'abstract',text:abstract,complete:true,offset:12},{id:'b',field:'body',role:'results',text:body,complete:true,offset:50}]});
const kinds=p=>buildArticleSourceReview(p).items.map(i=>i.kind);

test('new generic therapies and outcomes generate a lexical pending check without declaring a contradiction',()=>{
 const p=pack('Therapy Nova + adjunct Prisma improved functional mobility.','Nova + Solis improved functional mobility.');const r=buildArticleSourceReview(p);
 assert.equal(r.items.length,1);assert.equal(r.items[0].state,'unresolved');assert.equal(r.items[0].anchor,'functional mobility');assert.match(r.items[0].text,/不证明结局、人群、时点或比较条件相同/);
 assert.equal(r.items[0].sources[0].fieldOffset,12);assert.equal(r.items[0].sources[1].fieldOffset,50);assert.match(r.items[0].sources[0].textHash,/^[a-f0-9]{64}$/);
 const changed=structuredClone(p);changed.packHash='another-pack';assert.notEqual(buildArticleSourceReview(changed).items[0].id,r.items[0].id);
});

test('different outcomes, missing mention, reordered components and incomplete fragments do not assert a mismatch',()=>{
 assert(!kinds(pack('Nova + Prisma improved functional mobility.','Nova + Solis improved visual acuity.')).includes('composition-alignment'));
 assert(!kinds(pack('Nova + Prisma improved functional mobility.','Nova improved functional mobility.')).includes('composition-alignment'));
 assert(!kinds(pack('Nova + Prisma improved functional mobility.','Prisma + Nova improved functional mobility.')).includes('composition-alignment'));
 const p=pack('Nova + Prisma improved functional mobility.','Nova + Solis improved functional mobility');assert(!kinds(p).includes('composition-alignment'));
 p.fragments[1].text+='.';p.fragments[1].complete=false;assert(!kinds(p).includes('composition-alignment'));
});

test('a source-backed negative result keeps its outcome, negation and non-equivalence boundary',()=>{
 const p=pack('A result was reported.','The groups did not show any significant differences in improving visual acuity.');const r=buildArticleSourceReview(p);
 assert.equal(r.items.length,1);assert.equal(r.items[0].outcome,'visual acuity');assert.match(r.items[0].text,/各组.*未见显著差异.*不代表等效/);
 for(const text of ['The groups showed significant differences in improving visual acuity.','Previous studies reported: The groups did not show any significant differences in improving visual acuity.','The groups did not show any significant differences in improving visual acuity; however, one comparison was significant.']){
  const q=structuredClone(p);q.fragments[1].text=text;assert(!kinds(q).includes('negative-finding'));
 }
 const prior=structuredClone(p);prior.fragments[1].text='A previous study reported these results. '+p.fragments[1].text;assert(!kinds(prior).includes('negative-finding'));
 const q=structuredClone(p);q.fragments[1].role='methods';assert(!kinds(q).includes('negative-finding'));
});

test('planned primary-outcome templates require the same complete affirmative relation and actual protocol context',()=>{
 assert(kinds(protocol).includes('planned-primary-outcome'));
 for(const edit of [p=>p.source.title='Completed randomized trial',p=>p.fragments[0].text=p.fragments[0].text.replace('The primary outcome is','The secondary outcome is'),p=>p.fragments[0].text=p.fragments[0].text.replace('The primary outcome is','The primary outcome is not'),p=>p.fragments[0].text=p.fragments[0].text.replace('The primary outcome is','Previous studies reported the primary outcome is'),p=>p.fragments[0].complete=false]){
  const p=structuredClone(protocol);edit(p);assert(!kinds(p).includes('planned-primary-outcome'));
 }
 const prior=structuredClone(protocol);prior.fragments[0].text='A previous study used the following outcome definition. '+prior.fragments[0].text;assert(!kinds(prior).includes('planned-primary-outcome'));
});

test('the mixed-model fact does not infer fixed/random roles or turn a denied/prior method into a plan',()=>{
 assert(kinds(protocol).includes('planned-mixed-model'));
 for(const edit of [s=>s.replace('as fixed effects','as random effects'),s=>s.replace('as random effects','as fixed effects'),s=>s.replace('and group-by-time interaction','without group-by-time interaction'),s=>s.replace('will be analyzed','will not be analyzed'),s=>'Previous studies reported '+s,s=>s.replace('a linear mixed-effects model','a generalized estimating equation')]){
  const p=structuredClone(protocol);p.fragments[1].text=edit(p.fragments[1].text);assert(!kinds(p).includes('planned-mixed-model'));
 }
});
