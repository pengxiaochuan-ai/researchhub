import {registrationEmail,syntheticEmail} from '../wp02/mailer.mjs';
import {createHash,randomUUID} from 'node:crypto';
import nodemailer from 'nodemailer';
import {studySmtpOptions} from './smtp-config.mjs';

/** One SMTP attempt. Transport errors are ambiguous and must never trigger automatic retry. */
export async function sendStudyInvitationEmail(config,{address,invitationUrl},{transportFactory=nodemailer.createTransport,signal,baseUrl,receipt}={}){
 const capture=config.mode==='capture';
 if(typeof address!=='string'||!registrationEmail(address.toLowerCase())||capture&&!syntheticEmail(address))throw Error('OUTREACH_ADDRESS_INVALID');
 let url;try{url=new URL(invitationUrl);}catch{throw Error('OUTREACH_LINK_INVALID');}
 const local=url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname);
 const match=/^\/h5\/questionnaire\/([A-Za-z0-9_-]{1,160})$/.exec(url.pathname);
 if((url.protocol!=='https:'&&!local)||url.username||url.password||url.hash||url.search||!match)throw Error('OUTREACH_LINK_INVALID');
 if(baseUrl){
  if(url.origin!==baseUrl||match[1].length!==43)throw Error('OUTREACH_LINK_INVALID');
  // The secret is sent to the H5 exchange by POST only, never in the GET path.
  url=new URL('/pages/h5-questionnaire/#invite='+match[1],baseUrl);
 }
 if(capture&&(!local||config.smtpHost!=='127.0.0.1'||typeof receipt!=='function'))throw Error('OUTREACH_CAPTURE_CONFIGURATION_REQUIRED');
 const id=capture?randomUUID():null,expiresAt=Date.now()+72*3600000;
 const transport=transportFactory(capture?{
  host:'127.0.0.1',port:config.smtpPort,secure:false,ignoreTLS:true,
  connectionTimeout:3000,greetingTimeout:3000,socketTimeout:5000,
  disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false,
 }:studySmtpOptions(config));
 let closed=false;const close=()=>{if(!closed){closed=true;transport.close();}};
 let abort;const interrupted=new Promise(resolve=>{abort=()=>{close();resolve({status:'unknown'});};});
 if(signal?.aborted){close();return {status:'unknown'};}
 signal?.addEventListener('abort',abort,{once:true});
 try{
  const result=await Promise.race([transport.sendMail({from:config.from,to:address,textEncoding:'base64',
   ...(capture?{headers:{'X-WP02-ID':id,'X-WP02-Purpose':'questionnaire','X-WP02-Expires':String(expiresAt)}}:{}),subject:local?'科研问卷邀请（合成测试）':'科研问卷邀请',text:`您好，请通过以下链接填写科研问卷：\n${url.href}\n${local?'本次为合成测试，链接仅可在运行岐研的本机打开。\n':''}请勿转发此链接。`}),interrupted]);
  if(result?.status==='unknown')return {status:'unknown'};
  if(!Array.isArray(result?.accepted)||!result.accepted.length)return {status:'rejected'};
  if(result.accepted.length!==1||result.accepted[0]!==address)return {status:'unknown'};
  if(capture){
   const saved=await receipt(id);
   if(saved?.id!==id||saved.to!==address||saved.expiresAt!==expiresAt||!/^[a-f0-9]{64}$/.test(saved.digest))return {status:'unknown'};
  }
  if(typeof result.messageId!=='string'||!result.messageId)return {status:'unknown'};
  return {status:'accepted',providerMessageId:'sha256:'+createHash('sha256').update(result.messageId).digest('hex')};
 }catch{return {status:'unknown'};}finally{signal?.removeEventListener('abort',abort);close();}
}

/** The adapter supplies the abort signal; closing the transport bounds the in-flight transaction. */
export const createStudyMailer=(config,options={})=>({address,invitationUrl,signal})=>sendStudyInvitationEmail(config,{address,invitationUrl},{...options,signal});
