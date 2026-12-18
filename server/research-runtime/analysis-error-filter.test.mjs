import test from 'node:test';
import assert from 'node:assert/strict';
import {installRuntimeErrorFilter} from './main.mjs';

class ErrorResponse extends Error {
 constructor(code,status=503){super('private');this.code=code;this.status=status;}
 getStatus(){return this.status;}
 getResponse(){return {code:this.code,message:'private',data:'internal'};}
}
function project(error){
 let filter;
 installRuntimeErrorFilter({useGlobalFilters(value){filter=value;}},ErrorResponse);
 const res={status(code){this.code=code;return this;},json(body){return [this.code,body];}};
 return filter.catch(error,{switchToHttp:()=>({getResponse:()=>res})});
}
test('known analysis outages give a safe next action without server text',()=>{
 for(const kind of ['CONSUMER','AUTHORITY','SERVICE']){
  const code='ANALYSIS_JOB_'+kind+'_UNAVAILABLE';
  const [status,body]=project(new ErrorResponse(code));
  assert.equal(status,503);assert.equal(body.code,code);assert.match(body.message,/核对|联系管理员/);
  assert.doesNotMatch(JSON.stringify(body),/private|internal/);
 }
});
test('unknown and non-503 failures stay generic even if they claim the same code',()=>{
 for(const e of [new Error('private'),new ErrorResponse('ANALYSIS_JOB_CONSUMER_UNAVAILABLE',500),new ErrorResponse('constructor'),new ErrorResponse('private')]){
  const [status,body]=project(e);assert.equal(status,e.status||500);assert.equal(body.code,'RESEARCH_SERVICE_UNAVAILABLE');assert.doesNotMatch(JSON.stringify(body),/private|internal/);
 }
});
