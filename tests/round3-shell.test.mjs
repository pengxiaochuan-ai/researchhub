import test from 'node:test';
import assert from 'node:assert/strict';
import {displayDate} from '../src/display-date.mjs';
import {pageTitle,brandPage} from '../src/page-title.mjs';
import manifest from '../platform-pages.json' with {type:'json'};
test('civil dates, midnight, UTC and invalid values use the same display rules',()=>{
 assert.equal(displayDate('2026-01-01'),'2026-01-01');
 assert.equal(displayDate('2026-02-29'),'未提供');
 assert.equal(displayDate(null),'未提供');
 assert.equal(displayDate('2026-12-31T16:00:04Z','second'),'2027-01-01 00:00:04');
 assert.equal(displayDate('2026-12-31T16:00:04Z'),'2027-01-01 00:00');
});
test('one branded title for every manifest page independent of untrusted query text',()=>{
 for(const p of manifest.pages){
  const value=pageTitle(p,'?view=%3Cscript%3E');
  assert.match(value,/^.+｜灵枢心域$/);assert.doesNotMatch(value,/script/);
  for(const input of ['<meta charset="utf-8">','<html><head><title>x</title></head></html>']){
   const html=brandPage(input,p);
   assert.ok(html.includes('<title>'+value+'</title>'));assert.equal(html.match(/<title>/g).length,1);
  }
 }
 assert.equal(pageTitle({id:'g02'},'?view=token-reconciliation'),'AI 用量与对账｜灵枢心域');
});
