import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {installHubOpenCode} from './install-opencode.mjs';
const digest=(v,algorithm='sha256',encoding='hex')=>createHash(algorithm).update(v).digest(encoding);
async function fixture(platform,extra=false){
 const root=await mkdtemp(join(tmpdir(),'hub-v2-install-test-')),pkg=platform==='linux-x64'?'cli-linux-x64-baseline':'cli-darwin-arm64',binary=Buffer.from('synthetic nonexecuted OpenCode binary');
 await mkdir(join(root,'package/bin'),{recursive:true});await writeFile(join(root,'package/bin/opencode'),binary);await writeFile(join(root,'package/package.json'),JSON.stringify({name:'@opencode/'+pkg,version:'2.4.3'}));
 if(extra)await writeFile(join(root,'package/unexpected'),'reject');
 execFileSync('tar',['-czf',join(root,'binary.tgz'),'-C',root,'package']);const bytes=await readFile(join(root,'binary.tgz'));
 return{root,binary,bytes,policy:{schema:'hub-opencode-binary.v1',version:'2.4.3',platforms:{[platform]:{tarball:'https://registry.npmjs.org/@opencode/'+pkg+'/-/'+pkg+'-2.4.3.tgz',archiveSha512:digest(bytes,'sha512','base64'),binarySha256:digest(binary)}}}};
}
test('installs the exact published scoped v2 archive on each supported platform',async()=>{
 for(const platform of ['darwin-arm64','linux-x64']){const f=await fixture(platform);try{const target=join(f.root,'target');let calls=0;const result=await installHubOpenCode(target,{platform,policy:f.policy,fetchImpl:async url=>{assert.equal(url,f.policy.platforms[platform].tarball);calls++;return new Response(f.bytes);}});assert.equal(result.version,'2.4.3');assert.deepEqual(await readFile(join(target,'opencode')),f.binary);assert.equal((await stat(join(target,'opencode'))).mode&0o111,0o111);assert.equal(calls,1);}finally{await rm(f.root,{recursive:true,force:true});}}
});
test('rejects untrusted host, wrong binary, changed archive and extra inventory without installing',async()=>{
 for(const kind of ['host','binary','archive','inventory']){const platform='linux-x64',f=await fixture(platform,kind==='inventory');try{const pin=f.policy.platforms[platform];if(kind==='host')pin.tarball=pin.tarball.replace('registry.npmjs.org','example.org');if(kind==='binary')pin.binarySha256='0'.repeat(64);if(kind==='archive')pin.archiveSha512='invalid';let calls=0;await assert.rejects(installHubOpenCode(join(f.root,'target'),{platform,policy:f.policy,fetchImpl:async()=>{calls++;return new Response(f.bytes);}}));if(kind==='host')assert.equal(calls,0);await assert.rejects(stat(join(f.root,'target/opencode')));}finally{await rm(f.root,{recursive:true,force:true});}}
});
