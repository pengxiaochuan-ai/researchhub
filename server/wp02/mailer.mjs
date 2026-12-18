import nodemailer from 'nodemailer';
import {createHash,randomUUID} from 'node:crypto';
import {studySmtpOptions} from '../research-capture/smtp-config.mjs';

export const syntheticEmail=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9.!#$%&'*+/=?^_`{|}~-]{0,63}@(example\.test|example\.org)$/.test(value);
export const registrationSmtpMode='smtp-registration';
export const registrationEmail=value=>typeof value==='string'&&value.length<=254&&
 /^[a-z0-9][a-z0-9.!#$%&'*+/=?^_`{|}~-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(value);
export function createAccountMailer(config,{receipt,transportFactory=nodemailer.createTransport}={}) {
  const smtp=config.mode===registrationSmtpMode;
  if(smtp&&(!config.smtp||!/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/i.test(config.baseUrl)))throw new Error('WP02_MAIL_MODE_REJECTED');
  if(!smtp&&(config.mode!=='capture'||config.smtpHost!=='127.0.0.1'||!Number.isInteger(config.smtpPort)||config.smtpPort<1||config.smtpPort>65535))throw new Error('WP02_MAIL_MODE_REJECTED');
  // Nodemailer SMTP options: https://nodemailer.com/smtp ; no verify or auto-retry.
  const transport=transportFactory(smtp?studySmtpOptions(config.smtp):{host:'127.0.0.1',port:config.smtpPort,secure:false,ignoreTLS:true,
    connectionTimeout:10000,greetingTimeout:10000,socketTimeout:20000,
    disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false});
  return {async send({purpose,to,tokenUrl,expiresAt,recipientConsent}){
    const routes={register:['p004','verify'],reset:['p005','reset'],invite:['p010','invite']},route=Object.hasOwn(routes,purpose)?routes[purpose]:null;
    const expires=new Date(expiresAt).getTime(),prefix=route&&config.baseUrl+'/pages/'+route[0]+'/#'+route[1]+'=';
    if(!route||(smtp&&(!registrationEmail(to)||purpose==='invite'&&recipientConsent!==true))||(!smtp&&!syntheticEmail(to))||
      !Number.isFinite(expires)||expires<=Date.now()||expires>Date.now()+73*3600000||
      typeof tokenUrl!=='string'||!tokenUrl.startsWith(prefix)||!/^[A-Za-z0-9_-]{43}$/.test(tokenUrl.slice(prefix.length)))throw new Error('WP02_MAIL_INPUT_REJECTED');
    const id=randomUUID();
    try {
      const result=await transport.sendMail({from:smtp?config.smtp.from:'researchhub@example.test',to,subject:smtp?(purpose==='invite'?'灵枢心域研究成员邀请':purpose==='register'?'确认灵枢心域注册邮箱':'重置灵枢心域密码'):({register:'确认灵枢心域合成账号',reset:'重置合成账号密码',invite:'合成Study成员邀请'})[purpose],
        text:smtp&&purpose==='invite'?`请使用受邀邮箱登录灵枢心域，通过加入审核后打开链接，核对研究和权限并确认加入。打开链接不会自动加入。\n${tokenUrl}\n链接有效期至 ${new Date(expires).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}（北京时间）。如非本人操作，请忽略此邮件。`:smtp?`请打开下方链接，完成${purpose==='register'?'邮箱验证并提交加入审核':'密码重置'}。\n${tokenUrl}\n链接 15 分钟内有效。若非本人操作，请忽略此邮件。`:`仅供本机合成验证，不是外部邮件。请在浏览器打开并明确确认：\n${tokenUrl}\n有效期至 ${new Date(expires).toISOString()}。如非本人操作请忽略。`,textEncoding:'base64',
        headers:{'X-WP02-ID':id,'X-WP02-Purpose':purpose,'X-WP02-Expires':String(expires)},disableFileAccess:true,disableUrlAccess:true});
      if(smtp){
        // Keep the existing persisted success state. This records relay acceptance, not inbox delivery.
        return result.accepted?.includes(to)?{status:'captured',messageId:id,digest:createHash('sha256').update('smtp-accepted:'+id).digest('hex')}:{status:'unknown'};
      }
      const captured=await receipt?.(id);
      return result.accepted?.includes(to)&&captured?.id===id&&captured.to===to&&captured.expiresAt===expires?
        {status:'captured',messageId:id,digest:captured.digest}:{status:'unknown'};
    } catch(error) {return {status:['EENVELOPE','ECONNECTION','ECONNREFUSED'].includes(error.code)?'failed':'unknown'};}
  }};
}
