export const isAccountDeletion = operation =>
  operation?.kind === 'account' && operation.input?.status === 'deleted';

export function canOfferDeletion(user, account) {
  return user?.role === 'tenant_admin' && user.isTenantAdmin === true && !!user.accountId &&
    account?.canDelete === true && !!account.id && account.id !== user.accountId &&
    ['active', 'disabled'].includes(account.status);
}

export function canSubmitDeletion(user, account) {
  return canOfferDeletion(user, account) && !!account.version &&
    Array.isArray(account.disableBlockers) && !account.disableBlockers.length;
}

export function checkDeletionResult(operation, value, fromReceipt = false) {
  if (!isAccountDeletion(operation)) return;
  const result = fromReceipt ? value?.result : value;
  if (!operation.id || result?.id !== operation.id || result.status !== 'deleted' ||
      (fromReceipt && value.requestKey !== operation.input.requestKey)) {
    throw Object.assign(Error('删除结果待核对，请勿重复提交。'), {unknown:true});
  }
}
