import {createStudyMailer} from '../research-capture/delivery.mjs';
import {registrationSmtpMode} from '../wp02/mailer.mjs';

// Account and study mail share the configured relay, never a purpose token,
// invitation role, recipient list or delivery receipt.
export function createRuntimeStudyMailer(settings,{transportFactory,receipt}={}){
 const {baseUrl,mode,smtp}=settings;
 if(mode===registrationSmtpMode){
  if(!smtp||!/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/i.test(baseUrl))throw Error('OUTREACH_SMTP_CONFIGURATION_REQUIRED');
  return createStudyMailer(smtp,{baseUrl,transportFactory});
 }
 if(mode==='capture'){
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseUrl)||settings.smtpHost!=='127.0.0.1'||!Number.isInteger(settings.smtpPort)||typeof receipt!=='function')throw Error('OUTREACH_CAPTURE_CONFIGURATION_REQUIRED');
  return createStudyMailer(settings,{baseUrl,transportFactory,receipt});
 }
 return undefined;
}
