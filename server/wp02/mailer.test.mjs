import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountMailer} from './mailer.mjs';
const config={mode:'capture',baseUrl:'http://127.0.0.1:19501',from:'researchhub@example.test',smtpHost:'127.0.0.1',smtpPort:19506};
const mail={purpose:'register',to:'recipient@example.test',tokenUrl:'http://127.0.0.1:19501/pages/p004/#verify='+'a'.repeat(43),expiresAt:new Date(Date.now()+60000)};
test('transport is loopback only and SMTP acceptance without matching receipt is unknown',async()=>{
 let sent;const m=createAccountMailer({...config,SMTP_HOST:'remote.invalid'},{transportFactory:options=>{assert.equal(options.host,'127.0.0.1');assert.equal(options.auth,undefined);assert.equal(options.logger,false);return{sendMail:async value=>{sent=value;return{accepted:[mail.to]};}};},receipt:()=>null});
 assert.equal((await m.send(mail)).status,'unknown');assert.equal(sent.disableFileAccess,true);assert.equal(sent.disableUrlAccess,true);
});
test('rejects foreign email/link, wrong purpose and invalid expiry before sending',async()=>{
 let calls=0;const m=createAccountMailer(config,{transportFactory:()=>({sendMail:async()=>{calls++;}}),receipt:()=>null});
 for(const patch of [{to:'outside@external.invalid'},{tokenUrl:'https://evil.invalid/#token'},{purpose:'reset'},{expiresAt:new Date(0)}])await assert.rejects(m.send({...mail,...patch}));
 assert.equal(calls,0);
});
test('SMTP refusal is failed but ambiguous transport failure is unknown, never retried',async()=>{
 for(const [code,status] of [['EENVELOPE','failed'],['ECONNECTION','failed'],['ETIMEDOUT','unknown']]){let calls=0;const m=createAccountMailer(config,{transportFactory:()=>({sendMail:async()=>{calls++;throw Object.assign(new Error('unlogged'),{code});}}),receipt:()=>null});assert.equal((await m.send(mail)).status,status);assert.equal(calls,1);}
});

test('registration SMTP requires authenticated TLS and records only an accepted envelope',async()=>{
 const settings={mode:'smtp-registration',baseUrl:'https://hub.example.com',smtp:{host:'smtp.example.com',port:587,secure:false,from:'hub@example.com',user:'hub',pass:'private'}};
 const input={...mail,to:'member@university.edu',tokenUrl:settings.baseUrl+'/pages/p004/#verify='+'a'.repeat(43)};
 let sent,accepted=[input.to];
 const m=createAccountMailer(settings,{transportFactory:options=>{
  assert.equal(options.requireTLS,true);assert.equal(options.auth.user,'hub');assert.equal(options.logger,false);
  return{sendMail:async value=>{sent=value;return{accepted};}};
 }});
 const receipt=await m.send(input);
 assert.equal(receipt.status,'captured');assert.match(receipt.digest,/^[a-f0-9]{64}$/);
 assert.equal(sent.from,settings.smtp.from);assert.equal(sent.to,input.to);assert.match(sent.text,/加入审核/);
 const reset={...input,purpose:'reset',tokenUrl:settings.baseUrl+'/pages/p005/#reset='+'b'.repeat(43)};
 assert.equal((await m.send(reset)).status,'captured');assert.match(sent.subject,/重置/);
 await assert.rejects(m.send({...input,purpose:'reset'}));
 await assert.rejects(m.send({...input,purpose:'invite'}));
 await assert.rejects(m.send({...input,to:'a@university.edu,b@university.edu'}));
 await assert.rejects(m.send({...input,tokenUrl:input.tokenUrl+'&extra=x'}));
 accepted=[];assert.equal((await m.send(input)).status,'unknown');
});

test('member SMTP only accepts the scoped invite URL and explicit consent, independent of registration and reset',async()=>{
 const settings={mode:'smtp-registration',baseUrl:'https://hub.example.com',smtp:{host:'smtp.example.com',port:587,secure:false,from:'hub@example.com',user:'hub',pass:'private'}};
 const sent=[],mailer=createAccountMailer(settings,{transportFactory:()=>({sendMail:async m=>{sent.push(m);return{accepted:[m.to]};}})});
 const input={purpose:'invite',to:'member@university.edu',tokenUrl:settings.baseUrl+'/pages/p010/#invite='+'a'.repeat(43),expiresAt:new Date(Date.now()+72*3600000),recipientConsent:true};
 for(const patch of [{recipientConsent:false},{recipientConsent:1},{tokenUrl:input.tokenUrl+'&leak=1'},{to:'a@example.org,b@example.org'},{tokenUrl:input.tokenUrl.replace('p010','p004')}])await assert.rejects(mailer.send({...input,...patch}));
 assert.equal(sent.length,0);
 assert.equal((await mailer.send(input)).status,'captured');
 assert.equal(sent.length,1);assert.match(sent[0].subject,/研究成员邀请/);assert.match(sent[0].text,/审核/);assert.ok(sent[0].text.includes(input.tokenUrl));assert.doesNotMatch(sent[0].text,/合成|15 分钟/);
});
