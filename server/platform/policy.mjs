import {createHash} from 'node:crypto';

export function fail(status, code, message) {
  throw Object.assign(new Error(message), {status, code});
}
export const badRequest = () => fail(400,'PLATFORM_INPUT','请检查输入后重试。');
export const forbidden = () => fail(403,'PLATFORM_FORBIDDEN','无权访问该租户或执行此操作。');
export const notFound = () => fail(404,'PLATFORM_NOT_FOUND','未查到记录，请稍后重新核对。');
export const conflict = () => fail(409,'PLATFORM_CHANGED','额度或核对信息已变化，请刷新后重新预览。');
export const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
export const validId = x => typeof x==='string' && /^[a-zA-Z0-9_-]{1,160}$/.test(x);
export const validKey = x => typeof x==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
export function exact(obj, keys) {
  if (!obj || typeof obj!=='object' || Array.isArray(obj) ||
      Object.keys(obj).some(k=>!keys.includes(k))) badRequest();
}
export const mask = id => id ? '账号 · '+createHash('sha256').update(id).digest('hex').slice(0,10) : '—';
export function requireScope(actor, id, permission='read') {
  const grant = actor.tenants.find(item=>item.id===id);
  if(!grant || !grant.permissions.includes('read') || !grant.permissions.includes(permission)) forbidden();
  return grant;
}
