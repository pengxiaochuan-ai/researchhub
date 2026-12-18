import test from 'node:test';
import assert from 'node:assert/strict';
import {watchReportAccess,notifyReportAccess} from '../src/report-asset-qa.js';
test('asset changes and visible pages invalidate once, disposed sessions ignore them',{timeout:2000},async()=>{
 globalThis.window=new EventTarget();globalThis.document=new EventTarget();
 let count=0,received;
 const receipt=new Promise(resolve=>received=resolve);
 const dispose=watchReportAccess(()=>{count++;received()});
 try{
  document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));assert.equal(count,0);
  notifyReportAccess();await receipt;assert.equal(count,1);
  document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));assert.equal(count,2);
  dispose();window.dispatchEvent(new Event('pageshow'));assert.equal(count,2);
 }finally{dispose();delete globalThis.window;delete globalThis.document;}
});
