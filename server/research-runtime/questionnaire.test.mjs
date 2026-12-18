import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeDependencies} from './dependencies.mjs';
import {createRuntimeAccounts} from './accounts.mjs';
import {createRuntimeStudyMailer} from './study-mailer.mjs';
import {bindRuntimeTransactions} from '../database/transactions.mjs';
import {runtimeQuestionnaireController,runtimeQuestionnaireService} from './questionnaire.mjs';
import {readH5Token} from '../../src/questionnaire-h5-session.js';

const baseUrl='https://research.example.test';
const smtp={host:'relay.example.test',port:587,from:'team@example.test',user:'test',pass:'pass',secure:false};
const config={mode:'smtp-registration',baseUrl,smtp};
const token='T'.repeat(43);
const input={address:'recipient@example.test',invitationUrl:baseUrl+'/h5/questionnaire/'+token};

test('runtime SMTP uses the configured TLS relay and sends one same-site fragment link',async()=>{
 let sends=0,message,settings;
 const mail=createRuntimeStudyMailer(config,{transportFactory:opts=>{
  settings=opts;
  return {sendMail:async value=>{sends++;message=value;return {accepted:[input.address],messageId:'provider'};},close(){}};
 }});
 for(const invitationUrl of ['https://bad.example.test/h5/questionnaire/'+token,input.invitationUrl+'?fake',input.invitationUrl+'#fake',input.invitationUrl+'/']){
  await assert.rejects(mail({...input,invitationUrl}),/OUTREACH_LINK_INVALID/);
 }
 await assert.rejects(mail({...input,address:'a,b@example.test'}),/OUTREACH_ADDRESS_INVALID/);
 const delivery=await mail(input);
 assert.equal(delivery.status,'accepted');
 assert.equal(sends,1);
 assert.equal(settings.requireTLS,true);assert.equal(settings.auth.user,smtp.user);
 assert.equal(message.to,input.address);
 const url=new URL(message.text.split('\n')[1]);
 assert.equal(url.origin,baseUrl);
 assert.equal(url.pathname,'/pages/h5-questionnaire/');
 assert.equal(readH5Token(url.pathname,url.search,url.hash),token);
 assert(!url.pathname.includes(token)&&!JSON.stringify(delivery).includes(token));
 assert(!JSON.stringify(delivery).includes(input.address));
 for(const hash of [url.hash+'#',url.hash+'&foo=1','#invite=short',''])assert.throws(()=>readH5Token(url.pathname,'',hash));
 assert.throws(()=>readH5Token(url.pathname,'?extra',url.hash));
 assert.throws(()=>readH5Token('/h5/questionnaire/'+token,'',url.hash));
});
test('study mail disabled without a channel and capture cannot reach an external address or relay',async()=>{
 assert.equal(createRuntimeStudyMailer({baseUrl}),undefined);
 const capture={mode:'capture',baseUrl:'http://127.0.0.1:19501',from:'researchhub@example.test',smtpHost:'127.0.0.1',smtpPort:19660};
 const message={...input,invitationUrl:input.invitationUrl.replace(baseUrl,capture.baseUrl)};
 let headers,sends=0;
 const transportFactory=opts=>{
  assert.equal(opts.host,'127.0.0.1');assert.equal(opts.port,capture.smtpPort);
  return {sendMail:async m=>{sends++;headers=m.headers;return {accepted:[m.to],messageId:'captured'};},close(){}};
 };
 const receipt=id=>({id,to:input.address,expiresAt:Number(headers['X-WP02-Expires']),digest:'a'.repeat(64)});
 assert.throws(()=>createRuntimeStudyMailer({...capture,smtpHost:smtp.host},{receipt}));
 const mail=createRuntimeStudyMailer(capture,{transportFactory,receipt});
 await assert.rejects(mail({...message,address:'external@example.com'}));
 assert.equal((await mail(message)).status,'accepted');
 assert.equal(sends,1);
 assert.equal((await createRuntimeStudyMailer(capture,{transportFactory,receipt:()=>null})(message)).status,'unknown');
});
test('full runtime assembles the public H5 routes even if new mail is disabled',async()=>{
 const dependencies=runtimeDependencies();
 const options={config:{scope:{defaultTenantId:'tenant'},origin:baseUrl,secureCookie:true,jwtSecret:'x'.repeat(48)},transactionEnv:{},runtimePolicy:{},admission:{registerInTransaction:async()=>{}},...dependencies};
 for(const mode of ['disabled','smtp-registration']){
  const accounts=await createRuntimeAccounts({...options,env:{HUB_MAIL_MODE:mode,HUB_API_AUTHORITY:'research.example.test',SMTP_HOST:smtp.host,SMTP_PORT:String(smtp.port),SMTP_USER:smtp.user,SMTP_PASS:smtp.pass,SMTP_FROM:smtp.from}});
  assert.equal(typeof accounts.studyMailer,mode==='disabled'?'undefined':'function');
  const controller=accounts.Controllers.find(x=>Reflect.getMetadata('path',x)==='questionnaire-h5');
  for(const method of ['start','read','draft','submit','receipt'])assert.equal(Reflect.getMetadata('isPublic',controller.prototype[method]),true);
  await accounts.close();
 }
});
test('actual core first reads invitation and session by hash scoped to the deployment tenant',async()=>{
 const {load}=runtimeDependencies(),lookups=[];
 const model={findUnique:async({where})=>{lookups.push(where);return null;}};
 const tx={questionnaireInvitation:model,questionnaireSession:model};
 const service=runtimeQuestionnaireService({tenantId:'one',direct:fn=>fn(tx),load});
 await assert.rejects(service.startH5(token),e=>e.getResponse()?.code==='INVITATION_NOT_FOUND');
 await assert.rejects(service.getH5Session(token,'assignment'),e=>e.getResponse()?.code==='QUESTIONNAIRE_SESSION_NOT_FOUND');
 assert.deepEqual(lookups.map(x=>x.tenantId),['one','one']);
 assert.match(lookups[0].tokenHash,/^[a-f0-9]{64}$/);
 assert.equal(lookups[0].tokenHash,lookups[1].sessionTokenHash);
});
test('every H5 transaction pins UTC before any core lookup, including submit and receipt',async()=>{
 const expected={database:'db',appRole:'app',directRole:'owner',deploymentId:'hub',tenantId:'one',markerDigest:'a'.repeat(64)};
 const assertions=[];
 const elevated={$transaction:async fn=>{
  let utc=false;
  const lookup={findUnique:async()=>{assertions.push(utc);return null;}};
  return fn({questionnaireSession:lookup,questionnaireInvitation:lookup,
   $executeRawUnsafe:async sql=>{if(sql==="SET LOCAL TIME ZONE 'UTC'")utc=true;},
   $queryRawUnsafe:async()=>[{database:'db',role:'owner',markerDigest:expected.markerDigest}]});
 }};
 const transactionEnv=bindRuntimeTransactions({prisma:{app:{},elevated},expected});
 const Controller=runtimeQuestionnaireController({...runtimeDependencies(),transactionEnv,config:{origin:baseUrl,scope:{defaultTenantId:'one'},secureCookie:true}});
 const c=new Controller(),res={setHeader(){}},req={headers:{origin:baseUrl,'content-type':'application/json'}};
 await assert.rejects(c.start(req,res,{token}),e=>e.getStatus()===404);
 req.headers.cookie='rh_questionnaire='+token;
 const target={expectedAssignmentId:'assignment'};
 await assert.rejects(c.submit(req,res,{...target,requestKey:'request-key',expectedVersion:0,answers:{x:1}}),e=>e.getStatus()===404);
 await assert.rejects(c.receipt(req,res,'request-key',{...target,operation:'submit'}),e=>e.getStatus()===404);
 assert.deepEqual(assertions,[true,true,true]);
});
