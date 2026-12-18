import {createResearchFormAdapter} from '../research-capture/form-core-adapter.mjs';
import {createH5QuestionnaireController} from '../research-capture/h5-controller.mjs';
import {withDeploymentTransaction} from '../database/transactions.mjs';

// An invitation holder has no Hub login. Fence both initial token lookups in
// the database before the core can acquire any tenant-specific locks.
function bindQuestionnaireTenant(tx,tenantId){
 return new Proxy(tx,{get(target,key){
  const model=target[key];
  if(key!=='questionnaireInvitation'&&key!=='questionnaireSession')return typeof model==='function'?model.bind(target):model;
  return new Proxy(model,{get(table,method){
   if(method==='findUnique')return args=>table.findUnique({...args,where:{...args.where,tenantId}});
   const value=table[method];
   return typeof value==='function'?value.bind(table):value;
  }});
 }});
}

export function runtimeQuestionnaireService({tenantId,direct,load}){
 if(!tenantId||typeof direct!=='function')throw Error('H5_DEPLOYMENT_REQUIRED');
 const Service=load('study-operations/study-outreach.service','StudyOutreachService');
 const invoke=(method,args)=>direct(tx=>{
  const scoped=bindQuestionnaireTenant(tx,tenantId);
  // Reuse the outer transaction for every check, including feature reads.
  const prisma={elevated:{$transaction:fn=>fn(scoped)}};
  const features={async assertEnabled(id,featureKey){
   if(id!==tenantId||!await tx.tenantFeatureEntitlement.findFirst({where:{tenantId,featureKey,enabled:true}}))
    throw Object.assign(Error('FEATURE_NOT_ENABLED'),{code:'FEATURE_NOT_ENABLED'});
  }};
  return new Service(prisma,features)[method](...args);
 });
 return Object.fromEntries(['startH5','resumeH5','getH5Session','saveH5Session','getH5Receipt'].map(key=>[key,(...args)=>invoke(key,args)]));
}

export function runtimeQuestionnaireController({require,load,config,transactionEnv}){
 const forms=createResearchFormAdapter({require,load});
 const service=runtimeQuestionnaireService({
  tenantId:config.scope.defaultTenantId,load:forms.load,
  direct:fn=>withDeploymentTransaction(transactionEnv,'direct',async tx=>{
   // The immutable revision hashes UTC instants stored as timestamp(3).
   await tx.$executeRawUnsafe("SET LOCAL TIME ZONE 'UTC'");
   return fn(tx);
  }),
 });
 return createH5QuestionnaireController({require,service,origin:config.origin,secureCookie:()=>config.secureCookie});
}
