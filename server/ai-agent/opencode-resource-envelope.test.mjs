// Offline capacity probe; public synthetic material, no DB connection or real Provider.
import test from'node:test';import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{fileURLToPath}from'node:url';
import{runtimeDependencies}from'../research-runtime/dependencies.mjs';import{runOpenCodeSynthesis}from'./opencode-synthesis.mjs';
const read=paths=>{for(const path of paths)try{return readFileSync(path,'utf8').trim()}catch{}return null};
function resources(){return{limit:read(['/sys/fs/cgroup/memory.max','/sys/fs/cgroup/memory/memory.limit_in_bytes']),peak:read(['/sys/fs/cgroup/memory.peak','/sys/fs/cgroup/memory/memory.max_usage_in_bytes']),oom:read(['/sys/fs/cgroup/memory.events','/sys/fs/cgroup/memory/memory.oom_control'])};}
test('one native synthesis fits the declared production envelope with a representative API parent footprint',{timeout:120000},async()=>{
 const before=resources(),release=JSON.parse(readFileSync('/opt/researchhub/release.json','utf8')),policy=JSON.parse(readFileSync(new URL('../../deploy/release-policy.json',import.meta.url),'utf8'));assert.equal(release.coreDigest,policy.coreDigest);const dep=runtimeDependencies({coreRoot:process.env.HUB_CORE_DIR,digest:release.coreDigest,requirePrivate:true});
 // Import the real frozen classes without constructing services or connecting a DB.
 dep.load('sessions/sessions.service','SessionsService');dep.load('orchestrator/orchestrator.service','OrchestratorService');
 // Observed production idle cgroup was 355807232 bytes. This explicit 384MiB
 // parent RSS floor adds conservative headroom; it is a synthetic load, not a
 // claim to reproduce every production API allocation or multi-user traffic.
 const target=384*1024*1024,pressure=Buffer.alloc(Math.max(0,target-process.memoryUsage().rss),1);let calls=0;
 const text=JSON.stringify({结论:'此合成材料是研究方案，尚无疗效结果。',局限:'只核对所给材料。'});
 try{const result=await runOpenCodeSynthesis({root:fileURLToPath(new URL('../../',import.meta.url)),tenantId:'synthetic-production-envelope',instruction:'Explain only bound synthetic public evidence. Return the supplied qualitative JSON. No tools.',text:'SYNTHETIC_PROTOCOL_CAPACITY_ONLY',authorize:async()=>true,signal:AbortSignal.timeout(80000),completionMode:'persisted-final',providerCall:async()=>{calls++;await new Promise(r=>setTimeout(r,14000));return{text,usedMock:false,usage:{model:'deepseek-v4-pro',promptTokens:10,completionTokens:10,totalTokens:20},route:{model:'deepseek-v4-pro',fallbackIndex:0}};}});assert.equal(result.text,text);assert.equal(calls,1);assert.equal(result.runtimeEvidence.providerCalls,1);}
 catch(error){console.error(JSON.stringify({event:'synthetic-envelope-failure',code:error.code??error.name,diagnostic:error.opencodeDiagnostic,callbackCalls:calls,resources:resources()}));throw error;}
 finally{console.log(JSON.stringify({event:'synthetic-envelope-measurement',before,after:resources(),parentTargetBytes:target,parentRssBytes:process.memoryUsage().rss,pressureBytes:pressure.length,syntheticCallbackCalls:calls,realProviderCalls:0,dbConnections:0}));assert.equal(pressure.length===0||pressure[0]===1,true);}
});
