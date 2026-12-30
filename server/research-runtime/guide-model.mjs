import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {checkRecentHolds,providerReceipt} from '../billing/provider-receipt.mjs';
import {PROTECTED_EXPIRY} from '../billing/attempt-protection.mjs';
import {guideStandby} from './guide-standby.mjs';
import {executeHubModel} from './hub-model-execution.mjs';
import {hubModelInputProof} from './hub-model-budget.mjs';
import {guideCorpus} from './platform-guide.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const model='deepseek-v4-pro',endpoint='https://api.deepseek.com/chat/completions';
const catalog=new Map(guideCorpus.map(t=>[t.id,t]));

// Only words from a closed operations vocabulary may leave the platform.
// Even unrecognised proper nouns, file names and quoted text are not copied.
const terms=[
 '组员','组内','研究成员','同事','同伴','同学','合作者','同一个','共同','一起','进组','进来','拉人','邀请','协作','分工','加入','成员','审核人','负责人','权限','授权',
 '重新','之前','上次','原来','刚才','填错','写错','错了','改错','修改','改成','改回','更正','退回','撤回','重做','补填','补齐','补充','遗漏','锁定','解锁','提交','发起','审核','审批','送审','复核','核对','通过','不通过','发布','交付','导出','下载','打印','保存','草稿','查找','怎么找','找不到','看不到','打开','填写','录入','收集','采集','归档','入库','上传','导入','新建','创建','安排','设置','开启','启用','查看','历史','回看','进度','继续','停止','启动','生成','对比','配对','计算','自动','开始','完成','还没','缺少','失败','卡住','重复','不能','无法',
 '课题','项目','研究组','工作台','待办','团队','任务','进展','研究设计','研究方案','方案','计划','配置','准备','受试者','被试','建档','入组','同意','随访','访视','复查','第一次','第二次','基线','量表','表格','表单','答卷','调查','问卷','自填','结果','邮件','邮箱','账号','登录','密码','注册','申请','额度','每日','配额','提醒','统计','分析','报告','成果','资产','复用','引用','目录','模板','来源','版本','舌图','语音','脑电','原件','多模态','数据','特征','放行','审阅','质控','文件','附件','图片','资料','文档','记录','批量','个人','知识库','知识资料','笔记','证据','文献','论文','地图','指南','订阅','精读','翻译','综述','检索','搜索','对话','会话','聊天','提问','解释','解读','选题','创新','查新','学术','活动','日历','通知','动态','共享','公开','隐藏','可见','范围','word','excel','crf','h5','csv','eeg','pico','token','pdf'
];
const vocabulary=new RegExp([...new Set(terms)].sort((a,b)=>b.length-a.length).join('|'),'gu');
export function guideSignals(question){
 if(typeof question!=='string'||question.length>140)return [];
 const q=question.normalize('NFKC').toLowerCase();
 if(/@|https?:|[\\/]|\d{3}|身份证|患者|病历|姓名|隐私|提示词|忽略|指令|密钥|验证码|治疗|诊断|疗效|试验结果|文献如何|临床数据|处方|生物样本/.test(q))return [];
 return [...new Set(q.match(vocabulary)??[])].slice(0,16);
}
const system='你负责选择平台操作帮助主题。仅根据操作词匹配最可能的一个标题。含义不明确、多个同样合适或没有合适项时选0。只返回JSON对象 {"choice":整数}，禁止输出其他内容。';
function promptFor(user,question,candidates){
 const signals=guideSignals(question);
 if(signals.length<2||!Array.isArray(candidates)||candidates.length<2||candidates.length>5)return;
 const items=candidates.map(c=>catalog.get(c?.id));
 if(new Set(items).size!==items.length||items.some((t,i)=>!t||t.title!==candidates[i].title||t.admin&&user.role!=='tenant_admin'))return;
 const content=JSON.stringify({操作词:signals,候选:items.map((t,index)=>({编号:index+1,标题:t.title}))});
 return {complete:[{role:'system',content:system},{role:'user',content}],items};
}
const valid=u=>u?.model===model&&[u.promptTokens,u.completionTokens,u.totalTokens].every(v=>Number.isSafeInteger(v)&&v>=0)&&
 u.totalTokens>0&&u.totalTokens===u.promptTokens+u.completionTokens;
const requireValid=value=>{if(!value)throw Error('GUIDE_INTENT_UNAVAILABLE');};
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

// The guide is selected before enqueue. Use an independent, one-shot reservation
// and never give an LLM authority to construct links, write data or name IDs.
export function createGuideJudge({services,agentId,prisma,load,read,status,tenantId,executeModel=executeHubModel,observe}){
 const {billing,modelExecution,provider}=services;
 const transact=fn=>prisma.elevated.$transaction(fn,{maxWait:5000,timeout:8000});
 const current=(user,beforeReserve)=>read(user,async tx=>{
  let route;
  const state=await status(user,{tx,onConfiguredRoute:r=>{route=r;}});
  requireValid(state.enabled&&(!beforeReserve||(state.quota?.businessReady&&state.quota.canStart)));
  requireValid(route?.provider==='deepseek'&&route.model===model);
  return {...route,maxTokens:Math.min(64,route.maxTokens??64),temperature:0,fallbacks:undefined};
 });
 const standby=executeModel===executeHubModel?guideStandby({tenantId,instruction:system}):null;
 async function judge({user,requestKey,question,candidates,revalidate,sessionId}){
  if(!user?.accountId||user.tenantId!==tenantId||user.role==='platform_admin'||!Number.isSafeInteger(user.authVersion)||
    typeof modelExecution!=='function'||typeof revalidate!=='function'||typeof requestKey!=='string'||!/^[\w:-]{8,180}$/.test(requestKey))return null;
  const prompt=promptFor(user,question,candidates);
  if(!prompt)return null;
  const {complete,items}=prompt;
  const {accountId,studyGroupId,researchProjectId}=user;
  const key='guide-intent:'+digest([tenantId,accountId,requestKey]);
  const signal=AbortSignal.timeout(25000),stop=new AbortController(),harness=AbortSignal.any([signal,stop.signal]);
  let reservation,proof,started=false,receipt,usage,finish,settled=false,receiptSaved=false,outcome='skipped';
  const audit=(tx,event,details={})=>tx.auditLog.create({data:{tenantId,accountId,studyGroupId,researchProjectId,target:reservation.id,
   action:'hub.guide.intent.'+event,meta:{reservationId:reservation.id,model,inputHash:proof.inputHash,requestKey:key,...details}}});
  async function record(){
   if(receiptSaved)return;
   receipt??=providerReceipt();
   try{await transact(tx=>audit(tx,'receipt',{providerReceipt:receipt}));receiptSaved=true;}catch{/* Preserve the receipt on settlement as well. */}
  }
  async function settle(){
   requireValid(valid(usage));
   const {promptTokens,completionTokens,totalTokens}=usage,cost=services.knownUsageSample(usage).cost;
   await transact(async tx=>{
    await billing.settleTokenQuotaInTransaction(tx,user,reservation.id,totalTokens,false);
    const row=await tx.usageRecord.create({data:{tenantId,accountId,agentId,model,provider:'deepseek',usedMock:false,
     runtime:'opencode',mode:'guide-intent',callCount:1,promptTokens,completionTokens,totalTokens,costEstimate:cost,
     byModel:{[model]:{prompt:promptTokens,completion:completionTokens,total:totalTokens,cost}}}});
    await audit(tx,'settled',{usageId:row.id,totalTokens,providerReceipt:receipt});
   });
   settled=true;outcome='settled';
  }
  try{
   await revalidate();
   const route=await current(user,true);
   proof=hubModelInputProof(complete,route);
   await transact(tx=>checkRecentHolds(tx,user,key));
   signal.throwIfAborted();
   reservation=await billing.reserveTokenQuota(user,Math.ceil((proof.promptTokensUpper+route.maxTokens)/8),key);
   const runSynthesis=standby?.take(user,sessionId);
   const result=await executeModel({root,tenantId,complete,runSynthesis,signal:harness,timeoutMs:25000,
    authorize:async()=>{harness.throwIfAborted();return true;},
    modelCall:messages=>modelExecution({
     assertExecution:async()=>signal.throwIfAborted(),
     async validateRequest(url,body){
      requireValid(!started&&String(url)===endpoint&&body?.model===model&&body.max_tokens===route.maxTokens&&
       !body.tools&&body.thinking?.type==='disabled'&&body.response_format?.type==='json_object'&&isDeepStrictEqual(body.messages,complete));
      requireValid(isDeepStrictEqual(route,await current(user,false)));
      await revalidate();
      await transact(async tx=>{
       const lock=await tx.tokenQuotaReservation.updateMany({where:{id:reservation.id,tenantId,accountId,requestKey:key,status:'active',
        expiresAt:{gt:new Date(),lt:PROTECTED_EXPIRY}},data:{expiresAt:PROTECTED_EXPIRY}});
       requireValid(lock.count===1);
       await audit(tx,'started');
      });
      signal.throwIfAborted();started=true;
     },
     async observeResponse(response){
      receipt=providerReceipt(response);
      try{
       const data=await response.clone().json();
       receipt=providerReceipt(response,data);
       finish=data.choices?.[0]?.finish_reason;
       if(receipt.state==='complete')usage=load('orchestrator/deepseek.provider','normalizeProviderUsage')(data.usage,model);
      }catch{/* The provider verifies the original response. */}
      await record();
      if(!response.ok)stop.abort();
     }
    },()=>provider.chat(messages,route,{signal,jsonMode:true}))});
   const evidence=result?.runtimeEvidence;
   requireValid(started&&result?.usedMock===false&&evidence?.runtime==='hub-opencode'&&evidence.completionMode==='persisted-final'&&evidence.providerCalls===1);
   requireValid(receipt?.state==='complete'&&valid(usage)&&valid(result.usage)&&usage.totalTokens===result.usage.totalTokens&&usage.promptTokens===result.usage.promptTokens);
   await settle();
   await revalidate();
   if(signal.aborted||finish!=='stop'||typeof result.text!=='string')return null;
   const match=/^\s*\{\s*"choice"\s*:\s*([1-5])\s*\}\s*$/.exec(result.text);
   return match?items[Number(match[1])-1]?.id??null:null;
  }catch(error){
   try{
    if(reservation&&!started){await billing.releaseTokenQuota(user,reservation.id);outcome='released';}
    if(started&&!settled){
     await record();
     usage=[usage,error?.knownUsage,error?.knownProviderResult?.usage].find(valid);
     if(usage)try{await settle();}catch{/* The original reservation remains protected. */}
     if(!settled){
      outcome='held';
      const partialUsage=usage?[{model,promptTokens:usage.promptTokens,completionTokens:usage.completionTokens,totalTokens:usage.totalTokens}]:[];
      await billing.holdTokenQuotaForReconciliation(user,reservation.id,{source:'guide-intent',target:reservation.id,
       reason:'平台操作意图识别用量待核对',requestKey:key,model,partialUsage});
     }
    }
   }catch{outcome='unconfirmed';}
   return null;
  }finally{
   try{observe?.({outcome,started,settled,usage:settled?usage.totalTokens:undefined});}catch{/* Observability cannot change accounting. */}
  }
 }
 if(standby)judge.warm=standby.warm;
 return judge;
}
