const studyScope=/(?:我们|咱们|本组|课题组|(?:当前|这个|该|本)(?:课题|研究|项目))/;
export function prioritizesDirections(text){
 return studyScope.test(text)&&/方向|选题|优先做|先做哪/.test(text)
  &&/条件|资源|设备|样本|量表|可行|可做|获批|已批|现有|已有/.test(text)
  &&/排序|先做|优先|先后|排[个一下序]|最适合|可行|推荐/.test(text);
}
export function asksForConditions(text){
 return prioritizesDirections(text)
  ||studyScope.test(text)&&/设备|可用样本|有效入组|采集条件|(?:获批|已批|已获批|已批准|已审核|已启用|已绑定|可用).{0,6}(?:量表|表单)|(?:量表|表单).{0,6}(?:获批|已批|已启用|可用)/.test(text)
  ||/(?:我们|本组|本课题|课题组|本研究|咱们).{0,24}(?:脑电|EEG|样本)|(?:现有|已有|可用)(?:的)?(?:脑电|EEG)设备|(?:脑电|EEG).{0,8}(?:设备|采集条件).{0,12}(?:能做|可做|适合|什么研究)/i.test(text);
}
// A resource inventory must stay local even if a public review precedes it.
// Retain the original literature-assisted EEG research question where applicable.
export function prefersLocalConditions(text){
 return prioritizesDirections(text)||/量表|表单|样本|清单|登记|获批|核验/.test(text)
  ||!/脑电|EEG|设备/i.test(text)||!/能做|可做|适合|什么研究|研究方向|选题/.test(text);
}

// Below the generation reserve only accept an unambiguous, single local
// task. The broader study intent also matches literature-assisted questions.
// Consume the whole request, so an extra instruction can't share the exception.
const localWords=/课题组|我们|咱们|本组|当前|这个|该|本|研究|课题|项目|请|帮我|核对|核实|查看|检查|列出|盘点|结合|根据|按照|依据|按|哪些|什么|有多少|有效入组|有|已经?(?:核验|登记|批准|获批|审核|启用|绑定|有)|获批|现有|可用|可行|候选|方向|选题|排序|排个序|排一下|优先|先做|先后|推荐|哪个|最|做|脑电|EEG|设备|量表|表单|样本|采集条件|条件|资源|清单|和|及|与|的|在|里|能看到|吗|呢|[ ，、,]/gi;
export function isConditionLookupOnly(text){
 if(typeof text!=='string'||text.length>160)return false;
 const query=text.trim().replace(/[?？。]$/,'');
 if(!asksForConditions(query)||!prefersLocalConditions(query)||!studyScope.test(query))return false;
 if(query.replace(localWords,'')!=='')return false;
 if(/方向|选题|排序|先做|优先|先后|推荐/.test(query))return prioritizesDirections(query);
 return /设备|量表|表单|可用样本|有效入组|采集条件/.test(query);
}

export function belowGenerationReserve(quota){
 return quota?.businessReady===false&&quota.blocked===true&&quota.canStart===false&&
  typeof quota.requiredTokens==='string'&&/^[1-9]\d*$/.test(quota.requiredTokens)&&
  typeof quota.effectiveRemainingTokens==='string'&&/^\d+$/.test(quota.effectiveRemainingTokens)&&
  BigInt(quota.effectiveRemainingTokens)<BigInt(quota.requiredTokens);
}
