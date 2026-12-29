import test from 'node:test';import assert from 'node:assert/strict';
import {readCaptureRoute,captureUrl,validCaptureMarker,captureReceiptPath,validCaptureResult,createCaptureClient,answerInput,fieldErrors,schemaFields,displayAnswer,displayScore,sameValue} from '../src/formal-capture-session.js';
const scope={actor:'a',authVersion:2,studyId:'s'},marker={...scope,visitId:'v',assignmentId:'f',queryId:null,domain:'assignment',action:'submit',requestKey:'original-key'};
test('formal capture routes reject mixed scopes, duplicates and unrelated query while retaining safe object navigation',()=>{assert.equal(readCaptureRoute('s09','?formalCapture=1&studyId=s&visitId=v&assignmentId=f').assignmentId,'f');for(const query of ['formalCapture=1&studyId=s&projectId=x','formalCapture=1&studyId=s&studyId=t','formalCapture=1&studyId=s&queryId=q','formalCapture=0&studyId=s','formalCapture=1&studyId=https://x'])assert.throws(()=>readCaptureRoute('s09','?'+query));assert.equal(captureUrl('s05','s',{visitId:'v'}),'/pages/s05/?formalCapture=1&studyId=s&visitId=v');});
test('only minimal unknown markers survive reload; no answer, reason, hash or stale identity accepted',()=>{assert(validCaptureMarker(marker,scope));for(const extra of ['answers','body','reason','contentHash','token'])assert(!validCaptureMarker({...marker,[extra]:'secret'},scope));assert(!validCaptureMarker(marker,{...scope,authVersion:3}));assert(!validCaptureMarker({...marker,assignmentId:null},scope));assert.match(captureReceiptPath(marker),/\/assignments\/f\/receipts\/original-key\?operation=submit$/);assert.match(captureReceiptPath({...marker,domain:'query',action:'reply',queryId:'q'}),/action=reply&assignmentId=f&queryId=q$/);});
test('receipt identity must match scope, operation and exact target',()=>{const result={studyId:'s',receipt:{requestKey:'original-key',action:'form.submit',targetId:'f'}};assert(validCaptureResult(result,marker));assert(!validCaptureResult({...result,studyId:'t'},marker));assert(!validCaptureResult({...result,receipt:{...result.receipt,action:'form.correct'}},marker));assert(!validCaptureResult({...result,receipt:{...result.receipt,targetId:'g'}},marker));});
test('zero false and missing remain distinct; schemas unsupported by shared core do not become writable',()=>{const fields=[{key:'n',label:'数值',type:'number',required:true},{key:'b',label:'完成',type:'boolean',required:true}];assert(schemaFields({fields}));assert.deepEqual(answerInput({n:4},fields[0],'0'),{n:0});assert.deepEqual(answerInput({n:0},fields[1],'false'),{n:0,b:false});assert.deepEqual(fieldErrors(fields,{n:0,b:false}),[]);assert.equal(fieldErrors(fields,{n:0}).length,1);assert.deepEqual(answerInput({n:0,b:false},fields[0],''),{b:false});assert.equal(displayAnswer(0),'0');assert.equal(displayAnswer(false),'否');assert.equal(displayAnswer(undefined),'未填写');assert.equal(displayAnswer(null),'缺失');assert.equal(schemaFields({fields:[{key:'unsupported',label:'复合',type:'matrix'}]}),null);});
test('receipt 404 stays a readable unknown, 503 writes unknown, and invalidated late read is discarded',async()=>{let lost=0,release;const client=createCaptureClient({onAccessLost:()=>lost++,fetchImpl:async()=>({ok:false,status:404,json:async()=>({code:'FORM_RECEIPT_NOT_FOUND'})})});await assert.rejects(client.request('/receipt'),e=>e.status===404);assert.equal(lost,0);const write=createCaptureClient({fetchImpl:async()=>({ok:false,status:503,json:async()=>({})})});await assert.rejects(write.request('/draft',{method:'POST',body:{}}),e=>e.unknown);const late=createCaptureClient({fetchImpl:()=>new Promise(resolve=>release=resolve)});const pending=late.request('/value');late.invalidate();release({ok:true,json:async()=>({answers:{n:4}})});await assert.rejects(pending,e=>e.stale);});
test('capture routes retain strict login return and never enter synthetic or preparation routes',async()=>{const {safeSessionReturn}=await import('../src/session-lifecycle.js'),{realModeRouteState}=await import('../src/real-mode-route.js');const route=captureUrl('s09','s',{visitId:'v',assignmentId:'f',queryId:'q'});assert.equal(safeSessionReturn(route),route);assert.equal(safeSessionReturn(route+'&syntheticCapture=1'),'/pages/p01/');assert.equal(safeSessionReturn(route+'&assignmentId=g'),'/pages/p01/');assert.equal(realModeRouteState('s09','?formalCapture=1&studyId=s',{configured:true}),'live');});
test('published field types use exact shared contract; select values stay strings and unsupported versions fail closed',()=>{assert.equal(schemaFields({fields:[{key:'x',label:'旧未知',type:'enum',options:['0']}]}),null);assert.equal(schemaFields({fields:[{key:'x',label:'选项',type:'select',options:[{value:1,label:'一'}]}]}),null);const fields=schemaFields({fields:[{key:'x',label:'选项',type:'select',options:[{value:'0',label:'零'}]}]});assert.deepEqual(answerInput({},fields[0],'0'),{x:'0'});});

test('scores display only deterministic server totals and distinguish unavailable scoring',()=>{assert.equal(displayScore(null),'未计分');assert.equal(displayScore({total:0}),'0');assert.equal(displayScore({total:4,algorithm:'numeric-sum-v1'}),'4');assert.equal(displayScore({total:null}),'计分结果暂不可核验');assert.equal(displayScore({algorithm:'unknown'}),'计分结果暂不可核验');});
test('query results require the original key, action, assignment and query identity',()=>{const p={...marker,domain:'query',action:'reply',queryId:'q'},value={studyId:'s',result:{id:'q',version:2},receipt:{requestKey:p.requestKey,action:'data_query.reply',targetId:'q',assignmentId:'f'}};assert(validCaptureResult(value,p));for(const receipt of [{...value.receipt,requestKey:'other'},{...value.receipt,action:'data_query.close'},{...value.receipt,assignmentId:'other'},{...value.receipt,targetId:'other'}])assert(!validCaptureResult({...value,receipt},p));});

test('restoring actual values removes dirty state regardless of property insertion order',()=>{assert(sameValue({value:0,completed:false},{completed:false,value:0}));assert(!sameValue({value:0},{value:null}));assert(!sameValue({value:false},{value:undefined}));});

test('consent or parent-binding refusal clears current sensitive state while ordinary CAS keeps it',async()=>{for(const code of ['PARTICIPATION_CAPTURE_BLOCKED','PROTOCOL_BINDING_CHANGED','FORM_ASSIGNMENT_CHANGED']){let lost=0;const client=createCaptureClient({onAccessLost:()=>lost++,fetchImpl:async()=>({ok:false,status:409,json:async()=>({code})})});await assert.rejects(client.request('/assignment'),e=>e.code===code);assert.equal(lost,1);}let lost=0;const client=createCaptureClient({onAccessLost:()=>lost++,fetchImpl:async()=>({ok:false,status:409,json:async()=>({code:'FORM_VERSION_CONFLICT'})})});await assert.rejects(client.request('/assignment/correct',{method:'POST',body:{}}));assert.equal(lost,0);});

test('fixed task evidence uses all three immutable reference parameters and cannot mix query or partial references',async()=>{const {safeSessionReturn}=await import('../src/session-lifecycle.js'),hash='a'.repeat(64),path=captureUrl('s09','s',{assignmentId:'f',visitId:'v',revisionNo:'1',responseId:'r',contentHash:hash}),parsed=readCaptureRoute('s09',path.split('?')[1]);assert.deepEqual(parsed.fixedRef,{assignmentId:'f',responseId:'r',revisionNo:1,contentHash:hash});assert.equal(safeSessionReturn(path),path);for(const extra of [{assignmentId:'f',revisionNo:'1'},{assignmentId:'f',revisionNo:'1',responseId:'r',contentHash:hash,queryId:'q'},{revisionNo:'1',responseId:'r',contentHash:hash},{assignmentId:'f',revisionNo:'0',responseId:'r',contentHash:hash},{assignmentId:'f',revisionNo:'1',responseId:'r',contentHash:'bad'}])assert.throws(()=>captureUrl('s09','s',extra));});

test('capture request budgets default to 20s and accept only trusted integer bounds',async(t)=>{
 const budgets=[];t.mock.method(AbortSignal,'timeout',ms=>{budgets.push(ms);return new AbortController().signal;});
 for(const requestTimeoutMs of [undefined,1000,300000,600000]){const client=createCaptureClient({requestTimeoutMs,fetchImpl:async()=>({ok:true,json:async()=>({ok:true})})});await client.request('/value');}
 assert.deepEqual(budgets,[20000,1000,300000,600000]);
 for(const requestTimeoutMs of [null,'600000',0,999,600001,1500.5,NaN,Infinity])assert.throws(()=>createCaptureClient({requestTimeoutMs}),RangeError);
});
test('long-budget requests still abort immediately on identity invalidation and timeout stays unknown for writes',async(t)=>{
 t.mock.method(AbortSignal,'timeout',()=>new AbortController().signal);
 let signal;const client=createCaptureClient({requestTimeoutMs:600000,fetchImpl:async(_url,options)=>{signal=options.signal;return await new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));}});
 const pending=client.request('/process',{method:'POST',body:{requestKey:'same-key'}});client.invalidate();assert.equal(signal.aborted,true);await assert.rejects(pending,e=>e.stale===true&&!e.unknown);
 t.mock.method(AbortSignal,'timeout',()=>AbortSignal.abort(new DOMException('timed out','TimeoutError')));
 const timed=createCaptureClient({fetchImpl:async(_url,{signal})=>{signal.throwIfAborted();}});await assert.rejects(timed.request('/process',{method:'POST',body:{requestKey:'same-key'}}),e=>e.unknown===true&&e.cause.name==='TimeoutError');
});
test('visit start presents a recoverable preflight rejection, never an ambiguous retry',async()=>{
 for(const [code,text] of [['FEATURE_CAPTURE_SETUP','核对基线'],['FEATURE_CAPTURE_PERSONNEL','独立审批人']]){
  const client=createCaptureClient({fetchImpl:async()=>({status:409,ok:false,json:async()=>({code,message:'通用提示'})})});
  await assert.rejects(client.request('/research-studies/s/visits/v/start',{method:'POST',body:{}}),
   e=>e.code===code&&e.status===409&&e.unknown===false&&e.message.includes(text));
 }
});

test('S05 quality accepts safe visit and assignment links only',async()=>{
 const {safeSessionReturn}=await import('../src/session-lifecycle.js');
 const url=captureUrl('s05','study',{visitId:'current',assignmentId:'form'});
 assert.equal(safeSessionReturn(url),url);
 for(const suffix of ['&visitId=other','&revisionNo=1','&formalAnalysis=1','&subjectId=u'])assert.throws(()=>readCaptureRoute('s05',url.split('?')[1]+suffix));
 assert.throws(()=>captureUrl('s05','study',{visitId:'../bad'}));
});
test('quality totals distinguish submitted, excused forms, unsatisfied originals and non-required items',async()=>{
 const {visitQuality}=await import('../src/formal-capture-session.js');
 const form=id=>({id,kind:'form_response',required:true,config:{formVersionId:id}});
 const raw=id=>({id,kind:'modality_file',required:true,config:{sourceKind:'raw'}});
 const visit={visitPlan:{requirements:[form('done'),form('draft'),form('excused'),form('missing'),{...form('optional'),required:false},raw('tongue'),raw('eeg'),raw('audio')]},
 assignments:[{id:'a1',formVersionId:'done',response:{status:'submitted'}},{id:'a2',formVersionId:'draft',response:{status:'draft'}}],
 fulfillments:[{visitRequirementId:'excused',status:'waived'}],originals:{tongue:'verified',eeg:'registered'}};
 const {pending,...counts}=visitQuality(visit);
 assert.deepEqual(counts,{forms:3,submitted:1,exempt:1,originals:3,verified:1});
 assert.deepEqual(pending.map(x=>x.requirement.id),['draft','missing','eeg','audio']);
 assert.equal(pending[0].assignmentId,'a2');
 assert.equal(visitQuality({...visit,fulfillments:null}),null);
});

test('analysis access errors explain which permission to check without exposing agent identifiers',async()=>{
 for(const code of ['AGENT_NOT_FOUND','AGENT_ACCESS_DENIED','SKILL_NOT_ASSIGNED','METHOD_AUTHORIZATION_REVOKED','METHOD_INDEPENDENT_REVIEW_REQUIRED']){
  const status=code==='AGENT_NOT_FOUND'?404:403;
  const client=createCaptureClient({fetchImpl:async()=>Response.json({code,message:'internal'},{status})});
  await assert.rejects(client.request('/research-studies/s/analysis/jobs',{method:'POST',body:{}}),
   err=>err.code===code&&err.status===status&&new RegExp(code.startsWith('METHOD_INDEPENDENT')?'其他审核人':'准备研究').test(err.message));
 }
});
