import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { assertSessionOrigin, SESSION_SECONDS } from '../auth/session.mjs';
import { audit, authError, validAccount, validateGrants, verifier, withIdentityStore } from './auth-store.mjs';

const SESSION_MS = SESSION_SECONDS * 1000;
const unauthorized = () => authError(401, 'PLATFORM_SESSION_EXPIRED', '平台会话已失效，请重新登录。');
const denied = () => authError(401, 'PLATFORM_LOGIN_FAILED', '账号、密码或动态验证码不正确，请重新核对。');
const digest = value => createHash('sha256').update(value).digest('hex');
const randomId = () => randomBytes(32).toString('base64url');
const dummySalt = randomBytes(16);
const dummyHash = randomBytes(32);
const base32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// RFC 6238, 20-byte Base32 key, 30-second period, six displayed digits.
export function otpCode(secret, time = Date.now()) {
  if (!/^[A-Z2-7]{32}$/.test(secret)) throw Error('Invalid OTP key');
  const key = Buffer.alloc(20);
  let bits = 0, value = 0, index = 0;
  for (const c of secret) {
    value = (value << 5) | base32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      key[index++] = (value >>> bits) & 255;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(time / 30000)));
  const mac = createHmac('sha1', key).update(counter).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

function otpStep(secret, time, code) {
  let accepted = -1;
  for (const dt of [-30000, 0, 30000]) {
    if (time + dt >= 0 && timingSafeEqual(Buffer.from(otpCode(secret, time + dt)), Buffer.from(code))) {
      accepted = Math.floor((time + dt) / 30000);
    }
  }
  return accepted;
}

function publicIdentity({ id, name, tenants }) {
  return { id, name, tenants: tenants.map(({ id, permissions }) => ({ id, permissions })) };
}

function identity(row) {
  return { id: row.account, name: row.name, tenants: validateGrants(JSON.parse(row.grants)) };
}

function readCookie(req, name) {
  const matches = String(req.headers?.cookie ?? '').split(';').map(v => v.trim()).filter(v => v.startsWith(name + '='));
  const token = matches[0]?.slice(name.length + 1);
  return matches.length === 1 && /^[a-zA-Z0-9_-]{43}$/.test(token) ? token : null;
}

export function createPlatformAuth({ origin, dir = process.env.HUB_PLATFORM_AUTH_DIR, now = Date.now }) {
  const secure = origin?.startsWith('https://');
  const cookieName = secure ? '__Secure-rh_platform' : 'rh_platform';
  const store = (fn, options) => withIdentityStore(dir, fn, options);
  function setCookie(res, token) {
    res.setHeader('Set-Cookie', cookieName + '=' + token + '; Path=/api/platform; HttpOnly; SameSite=Strict; Max-Age=' +
      (token ? SESSION_SECONDS : 0) + (secure ? '; Secure' : ''));
  }

  async function login(body, res) {
    const { account, password, code } = body ?? {};
    if (!validAccount(account) || typeof password !== 'string' || password.length > 256 ||
        typeof code !== 'string' || !/^\d{6}$/.test(code)) throw denied();
    const attempt = randomId();
    const initial = await store(db => {
      const time = now();
      db.prepare('DELETE FROM attempts WHERE started<=?').run(time - 300000);
      db.prepare('DELETE FROM sessions WHERE expires<=?').run(time);
      // Count pending checks too, including across server processes.
      const recent = db.prepare('SELECT count(*) AS total FROM attempts WHERE account=?').get(account).total;
      const global = db.prepare('SELECT count(*) AS total FROM attempts WHERE started>?').get(time - 60000).total;
      if (recent >= 5 || global >= 40) throw authError(429, 'PLATFORM_LOGIN_BUSY', '尝试次数较多，请稍后再登录。');
      db.prepare('INSERT INTO attempts (attempt,account,started) VALUES (?,?,?)').run(attempt, account, time);
      return db.prepare('SELECT * FROM identities WHERE account=? AND active=1').get(account);
    });
    const check = await verifier(password, initial?.salt ?? dummySalt);
    const passwordOk = timingSafeEqual(check, initial?.verifier ?? dummyHash);
    const token = randomId();
    const actor = await store(db => {
      const time = now();
      const step = otpStep(initial?.secret ?? 'A'.repeat(32), time, code);
      const current = db.prepare('SELECT * FROM identities WHERE account=? AND active=1').get(account);
      if (!passwordOk || !initial || !current || initial.version !== current.version || step <= current.lastStep) {
        audit(db, time, 'login_denied', current ? account : '(unknown)');
        return null;
      }
      db.prepare('UPDATE identities SET lastStep=? WHERE account=?').run(step, account);
      db.prepare('DELETE FROM attempts WHERE attempt=?').run(attempt);
      db.prepare('INSERT INTO sessions (digest,account,version,expires) VALUES (?,?,?,?)')
        .run(digest(token), account, current.version, time + SESSION_MS);
      audit(db, time, 'login', account);
      return identity(current);
    });
    if (!actor) throw denied();
    setCookie(res, token);
    return actor;
  }

  async function authenticate(req, renew = false) {
    const token = readCookie(req, cookieName);
    if (!token) throw unauthorized();
    return store(db => {
      const time = now();
      const row = db.prepare(`SELECT i.account,i.name,i.grants FROM sessions s
        JOIN identities i ON s.account=i.account AND s.version=i.version
        WHERE s.digest=? AND s.expires>? AND i.active=1`).get(digest(token), time);
      if (!row) throw unauthorized();
      if (renew) db.prepare('UPDATE sessions SET expires=? WHERE digest=?').run(time + SESSION_MS, digest(token));
      return identity(row);
    }, { write: renew });
  }

  async function handle(req, res, path, body) {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!['/me','/login','/logout','/activity'].includes(path) ||
        req.method !== (path === '/me' ? 'GET' : 'POST')) throw authError(404, 'PLATFORM_PATH_UNKNOWN', '此页面暂不可用。');
    if (!secure && !/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(origin ?? '')) {
      throw authError(503, 'PLATFORM_ORIGIN_REQUIRED', '平台登录地址暂不可用。');
    }
    if (req.method === 'POST') assertSessionOrigin(req, origin);
    if (path === '/login') return res.json(publicIdentity(await login(body, res)));
    if (path === '/logout') {
      const token = readCookie(req, cookieName);
      if (token) await store(db => {
        const session = db.prepare('DELETE FROM sessions WHERE digest=? RETURNING account').get(digest(token));
        if (session) audit(db, now(), 'logout', session.account);
      });
      setCookie(res, '');
      return res.json({ ok: true });
    }
    const actor = await authenticate(req, path === '/activity');
    if (path === '/activity') setCookie(res, readCookie(req, cookieName));
    return res.json(publicIdentity(actor));
  }

  return { handle, authenticate };
}
