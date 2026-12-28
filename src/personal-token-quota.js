const amount=value=>typeof value==='string'&&/^(0|[1-9]\d{0,29})$/.test(value);
export function personalQuota(snapshot,user){
 if(!snapshot||!user?.accountId||!user.tenantId||!Number.isSafeInteger(user.authVersion)||
   ['accountId','tenantId','authVersion'].some(key=>snapshot[key]!==user[key]))return null;
 const {effectiveRemainingTokens:available,reservedTokens:reserved,dailyLimitTokens:limit,dailyRemainingTokens:today}=snapshot;
 if(!amount(available)||!amount(reserved))return null;
 if(limit===null?today!==null:!amount(limit)||!amount(today)||BigInt(today)>BigInt(limit)||BigInt(available)>BigInt(today))return null;
 return {available,reserved,limit,today};
}

export const showTokens=value=>BigInt(value).toLocaleString('zh-CN');
export function quotaWarning({available,limit,today,reserved},required){
 const minimum=amount(required)&&required!=='0'?BigInt(required):1n;
 if(BigInt(available)>=minimum)return '';
 const need=minimum>1n?'生成前需预留 '+showTokens(required)+' Token。':'';
 if(limit!==null&&BigInt(limit)<minimum)return need+'每日上限不足，请联系管理员调整日限。';
 const next=limit!==null&&BigInt(today)<minimum
  ?'今日剩余额度不足，北京时间零点重新核算。'
  :reserved!=='0'?'当前可用额度不足，请等待预留结算或联系管理员。':'当前可用额度不足，请联系管理员调整额度。';
 return need+next;
}
