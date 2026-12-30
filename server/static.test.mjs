import{test}from'node:test';import assert from'node:assert/strict';import{createServer}from'node:http';import{once}from'node:events';import{spawn}from'node:child_process';import{mkdtemp,mkdir,writeFile,rm}from'node:fs/promises';import{tmpdir}from'node:os';import{join}from'node:path';import{fileURLToPath}from'node:url';
const listen=async server=>{server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port;};const close=server=>new Promise(r=>server.close(r));
test('actual static process serves the original page and forwards API without a demo fallback',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'rh-static-'));await mkdir(join(dir,'dist'));await writeFile(join(dir,'dist/index.html'),'<html><body>original static sentinel</body></html>');
 const upstream=createServer((req,res)=>{res.writeHead(401,{'content-type':'application/json'});res.end('{"code":"AUTH_SESSION_EXPIRED"}');});const up=await listen(upstream);const reserve=createServer();const port=await listen(reserve);await close(reserve);
 const child=spawn(process.execPath,[fileURLToPath(new URL('./static.mjs',import.meta.url))],{cwd:dir,env:{PATH:process.env.PATH,HOST:'127.0.0.1',PORT:String(port),HUB_API_UPSTREAM:`http://127.0.0.1:${up}`,HUB_API_AUTHORITY:'hub.pengxc.com'},stdio:['ignore','pipe','pipe']});let error='';child.stderr.on('data',c=>error+=c);let upstreamClosed=false;
 try{await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error(error||'static process exited');})]);const origin=`http://127.0.0.1:${port}`;assert.match(await(await fetch(origin+'/')).text(),/original static sentinel/);assert.deepEqual(await(await fetch(origin+'/health')).json(),{ok:true});const api=await fetch(origin+'/api/auth/me');assert.equal(api.status,401);assert.equal((await api.json()).code,'AUTH_SESSION_EXPIRED');assert.equal((await fetch(origin+'/apiary')).status,404);const headers={accept:'text/html'};
 const missing=await fetch(origin+'/pages/missing/?study=do-not-reflect',{headers});
 assert.equal(missing.status,404);
 const html=await missing.text();assert.match(html,/返回首页/);assert.doesNotMatch(html,/do-not-reflect/);
 assert.equal(await (await fetch(origin+'/missing.js',{headers})).text(),'Not Found');
 assert.equal((await fetch(origin+'/api/missing',{headers})).status,401);
 await close(upstream);upstreamClosed=true;assert.equal((await fetch(origin+'/api/auth/me')).status,502);}finally{child.kill('SIGTERM');await once(child,'exit');if(!upstreamClosed)await close(upstream);await rm(dir,{recursive:true,force:true});}
});
