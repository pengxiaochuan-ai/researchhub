import { randomBytes, scrypt } from 'node:crypto';
import { constants, closeSync, lstatSync, openSync } from 'node:fs';
import { userInfo } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';

export const authError = (status, code, message) => Object.assign(new Error(message), { status, code });
const unavailable = () => authError(503, 'PLATFORM_IDENTITY_UNAVAILABLE', '平台登录服务暂不可用，请联系平台运维人员。');

const schema = `
  CREATE TABLE IF NOT EXISTS identities (
    account TEXT PRIMARY KEY, name TEXT NOT NULL, grants TEXT NOT NULL,
    salt BLOB, verifier BLOB, secret TEXT, lastStep INTEGER NOT NULL DEFAULT -1,
    version INTEGER NOT NULL, active INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    digest TEXT PRIMARY KEY, account TEXT NOT NULL, version INTEGER NOT NULL, expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS attempts (
    attempt TEXT PRIMARY KEY, account TEXT NOT NULL, started INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS audit (
    seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, event TEXT NOT NULL,
    account TEXT NOT NULL, detail TEXT NOT NULL
  );`;

function checkAccess(file, isDirectory) {
  const stat = lstatSync(file);
  if (stat.uid !== process.getuid() || (stat.mode & 0o077) ||
      !(isDirectory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1)) throw unavailable();
}

// Keep transactions synchronous and short. Password hashing runs outside the write lock.
export async function withIdentityStore(dir, fn, { init = false, write = true } = {}) {
  let db;
  try {
    if (!dir || !isAbsolute(dir)) throw unavailable();
    checkAccess(dir, true);
    const file = join(dir, 'platform-auth.sqlite');
    if (init) {
      try {
        closeSync(openSync(file, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600));
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    checkAccess(file, false);
    const { DatabaseSync } = await import('node:sqlite');
    db = new DatabaseSync(file, { readOnly: !write });
    db.exec('PRAGMA busy_timeout = 750; PRAGMA trusted_schema = OFF; PRAGMA secure_delete = ON;');
    if (write) db.exec('BEGIN IMMEDIATE');
    if (init) db.exec(schema);
    const result = fn(db);
    if (write) db.exec('COMMIT');
    return result;
  } catch (error) {
    if (error.status && error.code?.startsWith('PLATFORM_')) throw error;
    throw unavailable();
  } finally {
    // Closing without COMMIT rolls back on all error paths.
    db?.close();
  }
}

export function audit(db, time, event, account, detail = {}) {
  db.prepare('INSERT INTO audit (at,event,account,detail) VALUES (?,?,?,?)')
    .run(time, event, account, JSON.stringify(detail));
}

const derive = promisify(scrypt);
export function verifier(password, salt) {
  return derive(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
}

export const validAccount = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._@+-]{0,127}$/.test(value);
const validText = (value, limit) => typeof value === 'string' && value.trim() && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value);
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(value);
const unique = values => new Set(values).size === values.length;
function requireField(test, message) {
  if (!test) throw authError(400, 'PLATFORM_IDENTITY_INVALID', message);
}

export function validateGrants(tenants) {
  requireField(Array.isArray(tenants) && tenants.length && unique(tenants.map(t => t?.id)), '须指定唯一的租户范围。');
  return tenants.map(t => {
    requireField(validId(t?.id) && validId(t?.operatorId), '缺少租户或本地操作账号。');
    const { id, operatorId, permissions, excludeAccountIds = [] } = t;
    requireField(Array.isArray(permissions) && unique(permissions) && permissions.includes('read') &&
      permissions.every(p => ['read','adjust','resolve'].includes(p)), '平台授权范围无效。');
    requireField(Array.isArray(excludeAccountIds) && unique(excludeAccountIds) && excludeAccountIds.every(validId) &&
      (!permissions.includes('resolve') || excludeAccountIds.length), '核销权限须核实关联账号。');
    const exclusions = permissions.includes('resolve') ? [...new Set([operatorId, ...excludeAccountIds])] : excludeAccountIds;
    return { id, operatorId, permissions, excludeAccountIds: exclusions };
  });
}

export async function changeIdentity(input, { dir = process.env.HUB_PLATFORM_AUTH_DIR } = {}) {
  const { action, account, name, actor, reason, password, secret } = input ?? {};
  requireField(['grant','scope','rotate','revoke'].includes(action) && validAccount(account) &&
    validText(actor, 128) && validText(reason, 512), '请核对办理类型、具名账号、授权人与原因。');
  if (action === 'grant') requireField(validText(name, 100), '缺少姓名。');
  const updated = ['grant','scope'].includes(action) ? validateGrants(input.tenants) : null;
  const credentials = ['grant','rotate'].includes(action);
  let salt, hash;
  if (credentials) {
    requireField(typeof password === 'string' && password.trim().length >= 14 && password.length <= 256 &&
      typeof secret === 'string' && /^[A-Z2-7]{32}$/.test(secret), '请核对密码长度和验证器密钥。');
    salt = randomBytes(16);
    hash = await verifier(password, salt);
  }
  return withIdentityStore(dir, db => {
    const old = db.prepare('SELECT * FROM identities WHERE account=?').get(account);
    requireField(action === 'grant' ? !old?.active : old?.active, '账号当前状态不允许此操作。');
    const before = old?.active ? JSON.parse(old.grants) : [];
    const after = action === 'revoke' ? [] : updated ?? before;
    const version = (old?.version ?? 0) + 1;
    if (updated) {
      for (const existing of db.prepare('SELECT grants FROM identities WHERE active=1 AND account<>?').all(account)) {
        for (const tenant of JSON.parse(existing.grants)) {
          requireField(!updated.some(t => t.id === tenant.id && t.operatorId === tenant.operatorId),
            '本地操作账号已绑定其他平台身份。');
        }
      }
    }
    if (action === 'grant') {
      db.prepare(`INSERT OR REPLACE INTO identities
        (account,name,grants,salt,verifier,secret,version,active) VALUES (?,?,?,?,?,?,?,1)`)
        .run(account, name.trim(), JSON.stringify(after), salt, hash, secret, version);
    } else if (action === 'scope') {
      db.prepare('UPDATE identities SET grants=?,version=? WHERE account=?').run(JSON.stringify(after), version, account);
    } else if (action === 'rotate') {
      requireField(secret !== old.secret, '请使用新的验证器密钥。');
      db.prepare('UPDATE identities SET salt=?,verifier=?,secret=?,lastStep=-1,version=? WHERE account=?')
        .run(salt, hash, secret, version, account);
    } else {
      db.prepare("UPDATE identities SET grants='[]',salt=NULL,verifier=NULL,secret=NULL,active=0,version=? WHERE account=?")
        .run(version, account);
    }
    db.prepare('DELETE FROM sessions WHERE account=?').run(account);
    audit(db, Date.now(), action, account, { actor, hostUser: userInfo().username, reason, version, before, after });
    return { action, account, version, active: action !== 'revoke' };
  }, { init: action === 'grant' });
}
