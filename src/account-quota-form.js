const number=value=>BigInt(value).toLocaleString('zh-CN');

export function quotaInputError(action,value,quota){
 if(action==='daily'&&value===null)return '';
 const daily=action==='daily';
 if(value==='')return daily?'请填写每日上限，填 0 可暂停使用。':'请填写调整数量。';
 if(!/^(0|[1-9][0-9]{0,9})$/.test(value)||BigInt(value)>1000000000n||(!daily&&value==='0'))
  return daily?'请输入 0 到 1,000,000,000 之间的整数。':'请输入 1 到 1,000,000,000 之间的正整数。';
 if(action==='grant'&&BigInt(value)>BigInt(quota.distributable))return '超过租户可分配额度，最多可分配 '+number(quota.distributable)+' Token。';
 if(action==='reclaim'&&BigInt(value)>BigInt(quota.reclaimable))return '超过账号可回收额度，最多可回收 '+number(quota.reclaimable)+' Token。';
 return '';
}

export function quotaDescription(q){
 if(typeof q.inheritsTenant!=='boolean'||q.tenantRemaining==null)return '当前可用额度已考虑使用、预留及每日上限。';
 const daily=q.dailyLimit!==null;
 if(q.inheritsTenant)return '使用租户共享额度，未单独分配。'+(daily?'当前可用取租户余额和每日剩余中的较小值。':'当前可用为租户余额。');
 if(q.allocated==='0')return '账号独立额度为 0，不再使用租户共享额度。';
 return '使用独立额度。当前可用取账号余额、租户余额'+(daily?'和每日剩余':'')+'中的较小值，余额已扣除用量和预留。';
}
