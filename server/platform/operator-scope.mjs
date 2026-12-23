// Reserved service principals only. Existing humans, including historical
// platform administrators, retain their original seat and directory semantics.
const prefix = 'rh-platop-';
export const withoutPlatformOperators = Object.freeze({
  NOT: { role: 'platform_admin', id: { startsWith: prefix }, username: { startsWith: '!' + prefix } },
});
export const isPlatformOperator = a => a?.role === 'platform_admin' &&
  a.id?.startsWith(prefix) && a.username?.startsWith('!' + prefix);
