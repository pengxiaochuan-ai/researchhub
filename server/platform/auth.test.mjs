import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPlatformAuth } from './auth.mjs';
import { changeIdentity, withIdentityStore } from './auth-store.mjs';

const password = randomBytes(24).toString('hex');
const metadata = { account:'named.ops', actor:'verified.manager', reason:'合成身份测试' };
const tenants = [{ id:'t1', operatorId:'op1', permissions:['read','adjust','resolve'], excludeAccountIds:['person1'] }];
const grant = { ...metadata, action:'grant', name:'合成管理员', password, tenants };
const origin = 'https://hub.example.test';
const post = { method:'POST', headers:{ origin, 'content-type':'application/json' } };
const authDir = t => {
  const dir = mkdtempSync(join(tmpdir(), 'rh-platform-test-'));
  t.after(() => rmSync(dir, { recursive:true, force:true }));
  return dir;
};
function response() {
  return {
    headers:{},
    setHeader(key, value) { this.headers[key] = value; },
    json(data) { return data; },
    cookie() { return this.headers['Set-Cookie'].split(';')[0]; },
  };
}
const loginBody = fields => ({ account:metadata.account, password, ...fields });
const fakeRequest = (cookie, method='GET') => ({ method, headers:{ ...post.headers, cookie } });
const unauthorized = { status:401 };
const invalid = { status:400 };

test('已有平台管理员无需旧验证器即可用原密码登录，验证码无法替代密码', async t => {
  const dir = authDir(t);
  await changeIdentity(grant,{dir});
  await withIdentityStore(dir,db=>{
    assert.equal(db.prepare('SELECT secret FROM identities').get().secret,null);
    db.prepare('UPDATE identities SET secret=?,lastStep=? WHERE account=?')
      .run('B'.repeat(32),Number.MAX_SAFE_INTEGER,metadata.account);
  });
  const auth = createPlatformAuth({origin,dir});
  for(const fields of [{password:undefined,code:'123456'},{password:'',code:'123456'},{password:'wrong',code:'123456'}])
    await assert.rejects(auth.handle(post,response(),'/login',loginBody(fields)),unauthorized);
  const user=await auth.handle(post,response(),'/login',loginBody());
  assert.equal(user.id,metadata.account);
  await changeIdentity({...metadata,action:'rotate',password:password+'new'},{dir});
  assert.equal(await withIdentityStore(dir,db=>db.prepare('SELECT secret FROM identities').get().secret),null);
});

test('开通要求具名、唯一且最小范围，目录不可被其他用户访问', async t => {
  const dir = authDir(t);
  for (const bad of [
    { account:'*' }, { actor:'' }, { name:'' }, { secret:'broken' }, { password:'short' },
    { tenants:[] }, { tenants:[...tenants,...tenants] },
    { tenants:[{ ...tenants[0], operatorId:'' }] },
    { tenants:[{ ...tenants[0], excludeAccountIds:[] }] },
    { tenants:[{ ...tenants[0], permissions:['read','admin'] }] },
  ]) await assert.rejects(changeIdentity({ ...grant,...bad }, {dir}), invalid);
  chmodSync(dir, 0o750);
  await assert.rejects(changeIdentity(grant, {dir}), { status:503 });
  chmodSync(dir, 0o700);
  await changeIdentity(grant, {dir});
  await assert.rejects(changeIdentity(grant, {dir}), invalid);
  await assert.rejects(changeIdentity({ ...grant,account:'duplicate' }, {dir}), invalid);
  chmodSync(join(dir,'platform-auth.sqlite'), 0o644);
  await assert.rejects(changeIdentity({ ...metadata,action:'revoke' }, {dir}), { status:503 });
});

test('独立账号密码，独立 Cookie，同源检查，账号停用立即生效', async t => {
  const dir = authDir(t);
  const time = Date.now();
  const auth = createPlatformAuth({ origin, dir, now:() => time });
  const body = loginBody();
  await assert.rejects(auth.handle(post,response(),'/login',body), { status:503 });
  await changeIdentity(grant, {dir});
  await assert.rejects(auth.handle({ method:'POST',headers:{ ...post.headers,origin:'https://evil.example.test' } },response(),'/login',body), { status:403 });
  await assert.rejects(auth.handle(post,response(),'/login',{ ...body,password:'wrong' }), unauthorized);
  await assert.rejects(auth.handle(post,response(),'/login',{ ...body,account:'tenant.admin' }), unauthorized);
  const r = response();
  const view = await auth.handle(post,r,'/login',body);
  assert.deepEqual(view,{ id:grant.account,name:grant.name,tenants:[{ id:'t1', permissions:tenants[0].permissions }] });
  assert.match(r.headers['Set-Cookie'],/^__Secure-rh_platform=.*Path=\/api\/platform; HttpOnly; SameSite=Strict; Max-Age=43200; Secure$/);
  assert.match(r.headers['Cache-Control'],/no-store/);
  const req = fakeRequest(r.cookie());
  assert.deepEqual((await auth.authenticate(req)).tenants,[{ ...tenants[0], excludeAccountIds:['op1','person1'] }]);
  await assert.rejects(auth.authenticate(fakeRequest('hub_session=' + r.cookie().split('=')[1])), unauthorized);
  await assert.rejects(auth.authenticate(fakeRequest(r.cookie() + '; ' + r.cookie())), unauthorized);
  await assert.rejects(auth.authenticate({headers:{ authorization:'Bearer ' + r.cookie().split('=')[1] }}), unauthorized);
  assert.equal((await auth.handle(post,response(),'/login',body)).id,metadata.account);
  await changeIdentity({ ...metadata,action:'revoke' }, {dir});
  await assert.rejects(auth.authenticate(req), unauthorized);
  const revoked = await withIdentityStore(dir,db => db.prepare('SELECT * FROM identities').get(), {write:false});
  assert.equal(revoked.active,0);
  assert.equal(revoked.secret,null);
  assert.equal(revoked.verifier,null);
});

test('重启保留限速，超过窗口后恢复，允许正常并发登录', async t => {
  const dir = authDir(t);
  await changeIdentity(grant,{dir});
  let time = Date.now();
  const factory = () => createPlatformAuth({origin,dir,now:() => time});
  const login = fields => factory().handle(post,response(),'/login',loginBody(fields));
  for (let i=0; i<5; ++i) await assert.rejects(login({password:'wrong'}), unauthorized);
  await assert.rejects(login(), {status:429});
  time += 301000;
  const results = await Promise.allSettled([login(),login()]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length,2);
});

test('仅活动续期，范围或密码更换撤销会话，注销后失效，审计无密码与会话值', async t => {
  const dir = authDir(t);
  await changeIdentity(grant,{dir});
  let time = Date.now();
  const auth = createPlatformAuth({ origin,dir,now:() => time });
  const login = async fields => {
    const r = response();
    await auth.handle(post,r,'/login',loginBody(fields));
    return r.cookie();
  };
  const cookie = await login();
  time += 43199000;
  const me = response();
  assert.equal((await auth.handle(fakeRequest(cookie),me,'/me')).id, grant.account);
  assert.equal(me.headers['Set-Cookie'], undefined);
  time += 1000;
  await assert.rejects(auth.handle(fakeRequest(cookie,'POST'),response(),'/activity'), unauthorized);
  const active = await login();
  time += 43199000;
  const renew = response();
  await auth.handle(fakeRequest(active,'POST'),renew,'/activity');
  assert.equal(renew.cookie(),active);
  time += 120000;
  assert.equal((await auth.authenticate(fakeRequest(active))).name, grant.name);
  const readOnly = [{id:'t1',operatorId:'op1',permissions:['read']}];
  await changeIdentity({ ...metadata,action:'scope',tenants:readOnly },{dir});
  await assert.rejects(auth.authenticate(fakeRequest(active)), unauthorized);
  const limited = await login();
  assert.deepEqual((await auth.authenticate(fakeRequest(limited))).tenants[0].permissions,['read']);
  await changeIdentity({ ...metadata,action:'rotate',password:password+'x' },{dir});
  await assert.rejects(auth.authenticate(fakeRequest(limited)), unauthorized);
  await assert.rejects(login(), unauthorized);
  const latest = await login({password:password+'x'});
  const exited = response();
  await auth.handle(fakeRequest(latest,'POST'),exited,'/logout');
  assert.match(exited.headers['Set-Cookie'],/Max-Age=0/);
  await assert.rejects(auth.authenticate(fakeRequest(latest)), unauthorized);
  const records = await withIdentityStore(dir,db => db.prepare('SELECT * FROM audit').all(),{write:false});
  assert.deepEqual(records.map(a=>a.event),['grant','login','login','scope','login','rotate','login_denied','login','logout']);
  for(const value of [password,cookie.split('=')[1]]) assert.equal(JSON.stringify(records).includes(value),false);
});

test('CLI 标准输入开通 → HTTP 登录、回读、撤销 → 旧会话失效', async t => {
  const dir = authDir(t);
  const cli = input => spawnSync(process.execPath,[fileURLToPath(new URL('../../ops/platform-identity.mjs',import.meta.url))],
    { input, encoding:'utf8', env:{ HUB_PLATFORM_AUTH_DIR:dir } });
  const failed = cli('{' + password);
  assert.equal(failed.status,1);
  assert.equal(failed.stderr.includes(password),false);
  const granted = cli(JSON.stringify(grant));
  assert.equal(granted.status,0,granted.stderr);
  assert.equal(granted.stdout.includes(password),false);
  let service;
  const server = createServer(async(req,res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    res.json = data => res.end(JSON.stringify(data));
    try { await service.handle(req,res,req.url.slice('/api/platform'.length),body ? JSON.parse(body) : {}); }
    catch(error) { res.writeHead(error.status ?? 500); res.end(); }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  const local = 'http://127.0.0.1:' + server.address().port;
  service = createPlatformAuth({origin:local,dir});
  const result = await fetch(local+'/api/platform/login',{ method:'POST',headers:{...post.headers,origin:local},body:JSON.stringify(loginBody()) });
  assert.equal(result.status,200);
  const cookie = result.headers.get('set-cookie').split(';')[0];
  const me = () => fetch(local+'/api/platform/me',{headers:{cookie}});
  assert.equal((await (await me()).json()).id, metadata.account);
  assert.equal(cli(JSON.stringify({...metadata,action:'revoke'})).status,0);
  assert.equal((await me()).status,401);
});
