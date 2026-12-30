import test from 'node:test';
import assert from 'node:assert/strict';
import {rememberPublicationTrip,takePublicationTrip} from '../src/publication-trip.js';
import {normalizePublicationFilters} from '../src/publication-filters.js';
test('paper detail retains the filters and selected list position for a single matching same-tab return only',()=>{
 const origin='https://example.org',referrer=origin+'/pages/e02/?recordId=pmc-PMC1234',store=new Map();
 const browser={location:{origin},document:{referrer},sessionStorage:{setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k),getItem:k=>store.get(k)},performance:{getEntriesByType:()=>[{type:'navigate'}]}};
 const trip={id:'pmc-PMC1234',query:'针灸',filters:normalizePublicationFilters(),loaded:40,top:641,tab:'研究设计'};
 const remember=()=>rememberPublicationTrip(browser,{identity:'owner',...trip});
 remember();assert.deepEqual(takePublicationTrip(browser,'owner'),trip);assert.equal(takePublicationTrip(browser,'owner'),null);
 remember();assert.equal(takePublicationTrip(browser,'other'),null);
 remember();browser.document.referrer=origin+'/pages/r01/';assert.equal(takePublicationTrip(browser,'owner'),null);
 browser.document.referrer=referrer;rememberPublicationTrip(browser,{identity:'owner',...trip,id:'../evil'});assert.equal(takePublicationTrip(browser,'owner'),null);
});
test('deep pages resume at a bounded cursor without replaying earlier pages',()=>{
 const origin='https://example.org',referrer=origin+'/pages/e02/?recordId=pmc-PMC1234',storage=new Map();
 const browser={location:{origin},document:{referrer},sessionStorage:{setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k),getItem:k=>storage.get(k)}};
 const trip={id:'pmc-PMC1234',query:'',filters:normalizePublicationFilters(),loaded:20,top:21,tab:'摘要',anchor:{cursor:'opaque',offset:100}};
 rememberPublicationTrip(browser,{identity:'owner',...trip});assert.deepEqual(takePublicationTrip(browser,'owner'),trip);
 rememberPublicationTrip(browser,{identity:'owner',...trip,anchor:{offset:-1,cursor:'opaque'}});assert.equal(takePublicationTrip(browser,'owner'),null);
});
