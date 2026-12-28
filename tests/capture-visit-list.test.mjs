import test from 'node:test';
import assert from 'node:assert/strict';
import {filterVisitRows, visitCompletionNotice} from '../src/capture-visit-list.js';

const rows=[
 {title:'SYNTHETIC-02 · V1 · 基线访视',summary:'已完成 · 2026-11-13'},
 {title:'SYNTHETIC-01 · V4 · 复查',summary:'进行中 · 2027-01-08'},
 {title:'SYNTHETIC-02 · V4 · 复查',summary:'已完成 · 待重新核对 · 2027-01-08',id:'hidden-id'},
];

test('visit search combines visible participant, visit, state and day without changing the list',()=>{
 assert.deepEqual(filterVisitRows(rows,'  synthetic-02   Ｖ４  '),[rows[2]]);
 assert.deepEqual(filterVisitRows(rows,'已完成   核对 01-08'),[rows[2]]);
 assert.deepEqual(filterVisitRows(rows,'复查'),[rows[1],rows[2]]);
 assert.deepEqual(filterVisitRows(rows,'进行中'),[rows[1]]);
 assert.deepEqual(filterVisitRows(rows,'hidden-id'),[]);
 assert.deepEqual(filterVisitRows(rows,'['),[]);
 assert.equal(filterVisitRows(rows,' '),rows);
});
test('visit search reconciles loaded pages while preserving order',()=>{
 const first=rows.slice(0,1);
 assert.deepEqual(filterVisitRows(first,'V4'),[]);
 assert.deepEqual(filterVisitRows([...first,...rows.slice(1)],'V4'),rows.slice(1));
 assert.deepEqual(filterVisitRows([],'V4'),[]);
});
test('the same completion warnings appear for the list and the selected visit',()=>{
 assert.equal(visitCompletionNotice('requires_review'),'依据变化，待重新核对');
 assert.equal(visitCompletionNotice('legacy_unversioned'),'历史依据版本待核验');
 for(const value of ['current',undefined,'not_completed'])assert.equal(visitCompletionNotice(value),'');
});
