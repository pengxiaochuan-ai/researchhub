#!/usr/bin/env python3
"""Bounded paired replacement of Hub only. Never run a migration or old worker."""
import argparse,fcntl,hashlib,importlib.util,json,os,pathlib,re,signal,subprocess,sys,tempfile,time
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('runtime',str(HERE/('server.py' if (HERE/'server.py').exists() else 'hub-runtime-server.py')));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
need=m.need

def save(path,body):
 with tempfile.NamedTemporaryFile(mode='w',dir=str(path.parent),prefix='.pair-',delete=False) as f:
  temporary=pathlib.Path(f.name);f.write(json.dumps(body,indent=2)+'\n');f.flush();os.fsync(f.fileno())
 try:os.replace(str(temporary),str(path))
 finally:
  if temporary.exists():temporary.unlink()

def identities(release):
 for kind,name in [('backend','backend-image.tar.gz'),('frontend','researchhub.tar.gz')]:
  value=release['images'][kind].get('configId')
  if value is None:
   choices=sorted((m.OPS/'runtime-releases'/release['tag']).glob('control-*/'+name));need(0<len(choices)<=20,'HUB_PAIR_BASELINE_ARCHIVE_REQUIRED')
   for archive in choices:
    if not archive.is_symlink() and m.file_sha(archive)==release['files'][name]['sha256']:
     value=m.canonical_image_id(archive,release[kind+'Image'],release['files'][name]['sha256']);break
  need(re.fullmatch('sha256:[a-f0-9]{64}',value or ''),'HUB_PAIR_CANONICAL_ID_REQUIRED');release['images'][kind]['id']=value
 return release

def pair_matches(items,release,target):
 api=m.live_api(items,release,target);front=m.frontend_container(items,release['images']['frontend']['id']);m.assert_frontend_environment(front)
 need(api['Config']['Image']==release['backendImage'] and front['Config']['Image']==release['frontendImage'],'HUB_PAIR_IMAGE_TAG_MISMATCH')
 return api,front

def ensure_rollback_frontend(previous,front):
 """Under the pair lock, repair only a missing local name for the live image."""
 ref=previous['frontendImage'];expected=previous['images']['frontend']['id']
 labels=front['Config'].get('Labels') or {}
 need(re.fullmatch('hub-runtime-[a-f0-9]{8}-[0-9]+',previous['tag']) and
      ref=='ghcr.io/pengxiaochuan-ai/pengxc-researchhub:'+previous['tag'] and
      re.fullmatch('sha256:[a-f0-9]{64}',expected) and front['State']['Running'] and
      labels.get('com.docker.compose.project')=='researchhub' and labels.get('com.docker.compose.service')=='researchhub' and
      front['Image']==expected and front['Config']['Image']==ref,'HUB_PAIR_ROLLBACK_FRONTEND_IDENTITY')
 # A failed listing is not evidence of an absent tag. Never replace a conflicting tag.
 ids=m.command(['docker','image','ls','--no-trunc','--quiet',ref]).split()
 need(not ids or ids==[expected],'HUB_PAIR_ROLLBACK_FRONTEND_TAG_CONFLICT')
 def verify(name):
  image=json.loads(m.command(['docker','image','inspect',name]))[0]
  need(image['Id']==expected and image['Architecture']=='amd64','HUB_PAIR_ROLLBACK_FRONTEND_IMAGE_MISMATCH')
  m.assert_frontend_environment(image)
 if not ids:
  verify(expected)
  m.command(['docker','tag',expected,ref])
 verify(ref)
 if not ids:print(json.dumps({'status':'paired-frontend-tag-restored','tag':previous['tag']}))

def backend_unchanged(previous,release):
 def field(value,*path):
  for key in path:
   if not isinstance(value,dict):return None
   value=value.get(key)
  return value
 paths=[('backendImage',),('coreDigest',),('hubDigest',),('images','backend','configId'),('files','backend-image.tar.gz'),('files','backend-compose.yml')]
 same=all(field(previous,*path) is not None and field(previous,*path)==field(release,*path) for path in paths)
 same=same and (field(previous,'components','backend','sourceGit') or previous.get('controlGit'))==(field(release,'components','backend','sourceGit') or release.get('controlGit'))
 same=same and previous.get('supportedBudgetExtensions',[])==release.get('supportedBudgetExtensions',[])
 same=same and previous.get('supportedExecutionProfiles',['disabled'])==release.get('supportedExecutionProfiles',['disabled'])
 need(field(release,'components','backend','built') is not False or same,'HUB_PAIR_REUSED_BACKEND_IDENTITY_CHANGED')
 return bool(same)

def backend_snapshot(items,release,target):
 api=m.live_api(items,release,target)
 return {'containerId':api['Id'],'imageId':api['Image'],'imageRef':api['Config']['Image'],
  'configSha256':hashlib.sha256(json.dumps(api['Config'],sort_keys=True,separators=(',',':')).encode()).hexdigest(),
  'startedAt':api['State']['StartedAt'],'restartCount':api.get('RestartCount',0),'envProdSha256':m.file_sha(m.OPS/'.env.prod')}

EXECUTION_KEYS=('HUB_EXECUTION_PROFILE','HUB_PAID_AI_ENABLED','ENABLED_WORKER_KINDS','CONTROL_PLANE_ENABLED','OFFICIAL_JOB_KINDS','HUB_EMBEDDING_MODE','HUB_MAIL_MODE','HUB_CHAT_ADMISSION_SHA256','HUB_CHAT_ADMISSION_FILE','HUB_CHAT_LEDGER_DIR','HUB_CHAT_BUDGET_EXTENSION','KB_DOC_PARSER_URL','KB_EMBED_URL','HUB_KNOWLEDGE_PARSER_IMAGE','HUB_KNOWLEDGE_EMBED_IMAGE')
DEPENDENCIES={'researchhub-doc-parser':'HUB_KNOWLEDGE_PARSER_IMAGE','researchhub-embed':'HUB_KNOWLEDGE_EMBED_IMAGE'}

def execution_snapshot(saved):
 return {'values':{key:saved[key] for key in EXECUTION_KEYS if key in saved},'absent':[key for key in EXECUTION_KEYS if key not in saved]}

def can_keep_backend(same,release,saved):
 policy=release.get('executionPolicy',{})
 profile=saved.get('HUB_EXECUTION_PROFILE','disabled')
 mail=saved.get('HUB_MAIL_MODE','disabled')
 return same and policy.get('profile',profile)==profile and policy.get('mailMode',mail)==mail

def knowledge_snapshot(items):
 rows=[]
 for item in items:
  labels=item['Config'].get('Labels') or {};service=labels.get('com.docker.compose.service')
  if labels.get('com.docker.compose.project')=='researchhub-backend' and service in DEPENDENCIES:
   rows.append({'id':item['Id'],'service':service,'imageId':item['Image'],'imageRef':item['Config']['Image'],'running':item['State'].get('Running',False)})
 need(len({row['service'] for row in rows})==len(rows),'HUB_KNOWLEDGE_DUPLICATE_SERVICE')
 return rows

def restore_knowledge(previous):
 old={row['service']:row for row in previous};current=knowledge_snapshot(m.containers())
 for row in current:
  if row['service'] not in old:m.command(['docker','rm','-f',row['id']])
 for service,row in old.items():
  image=json.loads(m.command(['docker','image','inspect',row['imageRef']]))[0]
  need(image['Id']==row['imageId'],'HUB_KNOWLEDGE_ROLLBACK_IMAGE_CHANGED')
  m.command(back_args()+['up','-d','--no-deps',service],120)
  if not row['running']:m.command(back_args()+['stop',service],60)
 restored=knowledge_snapshot(m.containers());need({row['service'] for row in restored}==set(old),'HUB_KNOWLEDGE_ROLLBACK_MISMATCH')
 for row in restored:
  expected=old.get(row['service']);need(expected is not None and all(row[k]==expected[k] for k in ('imageId','imageRef','running')),'HUB_KNOWLEDGE_ROLLBACK_MISMATCH')
 if len(old)==2 and all(row['running'] for row in old.values()):wait_knowledge({DEPENDENCIES[service]:row['imageRef'] for service,row in old.items()})

def backend_configuration_context(previous,release,saved,keep_backend):
 if not keep_backend:return release
 # This validates the running backend, not a proposed execution-policy change.
 # support still rejects unknown profiles, inconsistent workers and unsupported
 # cores; the sealed admission/ledger and immutable runtime are checked below.
 state=m.execution.support(previous,saved)
 match=re.fullmatch(r'researchhub-backend:(hub-runtime-[a-f0-9]{8}-[0-9]+)',previous.get('backendImage',''))
 need(match is not None,'HUB_RUNTIME_IMAGE_REJECTED')
 context=dict(previous,tag=match.group(1))
 context['executionPolicy']={'profile':state['HUB_EXECUTION_PROFILE']}
 if state['HUB_EXECUTION_PROFILE'] not in ('disabled',m.execution.STANDARD_PROFILE):context['executionPolicy']['admissionSha256']=state['HUB_CHAT_ADMISSION_SHA256']
 return context

FRONT_TEMPLATE=HERE/'frontend-compose.yml';BACK_TEMPLATE=HERE/'backend-compose.yml'

def owned_pair(items,release):
 # Recovery accepts our own exited components, never an unknown project/image.
 for kind,project,service in [('backend','researchhub-backend','researchhub-api'),('frontend','researchhub','researchhub')]:
  rows=[x for x in items if (x['Config'].get('Labels') or {}).get('com.docker.compose.project')==project and (x['Config'].get('Labels') or {}).get('com.docker.compose.service')==service]
  need(len(rows)==1 and (rows[0]['Config'].get('Labels') or {}).get('com.docker.compose.service')==service and rows[0]['Image']==release['images'][kind]['id'] and rows[0]['Config']['Image']==release[kind+'Image'],'HUB_PAIR_RECOVERY_OWNERSHIP_REJECTED')
  if kind=='frontend':m.assert_frontend_environment(rows[0])

def front_args():return ['docker','compose','--project-name','researchhub','--env-file',str(m.OPS/'current.env'),'-f',str(FRONT_TEMPLATE)]

def back_args():return ['docker','compose','--project-name','researchhub-backend','--env-file',str(m.OPS/'.env.prod'),'-f',str(BACK_TEMPLATE)]


def check_environments(front,back,saved):
 allowed={'NODE_ENV','HOST','PORT','HUB_API_UPSTREAM','HUB_API_AUTHORITY'}
 need(set(front)<=allowed,'HUB_PAIR_FRONTEND_ENVIRONMENT_REJECTED')
 fixed=m.execution.values(saved)
 need(all(back.get(k,'disabled' if k=='HUB_EXECUTION_PROFILE' else None)==v for k,v in fixed.items()),'HUB_PAIR_UNADMITTED_CONSUMER_REJECTED')
 keys=('DATABASE_URL','DIRECT_URL','DEPLOYMENT_PRODUCT','DEFAULT_TENANT_ID','ALLOWED_TENANT_IDS','HUB_DATABASE_NAME','HUB_DATABASE_APP_ROLE','HUB_DATABASE_OWNER_ROLE','HUB_DATABASE_MARKER_SHA256','HUB_SCHEMA_FINGERPRINT','HUB_CORE_MANIFEST_SHA256')
 need(all(back.get(k)==m.unquote(saved[k]) for k in keys if k in saved),'HUB_PAIR_BACKEND_ENV_BINDING_REJECTED')

def validate_templates(saved,mail_mode=None):
 front=json.loads(m.command(front_args()+['config','--format','json']))['services']['researchhub'].get('environment',{})
 args=back_args()+['config','--format','json']
 if mail_mode is not None:
  saved=dict(saved,HUB_MAIL_MODE=mail_mode)
  service=json.loads(m.command(args,env=dict(os.environ,HUB_MAIL_MODE=mail_mode)))['services']['researchhub-api']
 else:service=json.loads(m.command(args))['services']['researchhub-api']
 check_environments(front,service.get('environment',{}),saved)
 if saved.get('HUB_EXECUTION_PROFILE') in (m.execution.PROFILE,m.execution.KNOWLEDGE_PROFILE):m.execution.mounts(service,saved,BACK_TEMPLATE.read_text())

def wait_api():
 for _ in range(40):
  if m.api_status()=='401':return
  time.sleep(2)
 raise m.Stop('HUB_PAIR_API_NOT_READY')

def healthy():
 wait_api()
 for _ in range(30):
  if m.frontend_status('/health')=='200' and m.frontend_status('/api/auth/me')=='401' and m.frontend_status('/api/hubs/lingshu-xinyu/overview')=='200':return
  time.sleep(2)
 raise m.Stop('HUB_PAIR_FRONTEND_OR_DATA_NOT_READY')

def load_image(path,reference,expected,architecture='amd64'):
 try:
  resident=json.loads(m.command(['docker','image','inspect',reference]))[0]
  if resident['Architecture']==architecture and resident['Id']==expected:return resident
 except m.Stop:pass
 producer=subprocess.Popen(['gzip','-dc',str(path)],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
 try:
  r=subprocess.run(['docker','load'],stdin=producer.stdout,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=300);producer.stdout.close();need(producer.wait(timeout=30)==0 and r.returncode==0,'HUB_PAIR_LOAD_FAILED')
 finally:
  if producer.poll() is None:producer.kill();producer.wait()
 image=json.loads(m.command(['docker','image','inspect',reference]))[0];need(image['Architecture']==architecture and image['Id']==expected,'HUB_PAIR_LOADED_IMAGE_MISMATCH')
 return image

def prepare_knowledge_images(release):
 """Build owned services from sealed API sources and resident immutable bases."""
 need('standard' in release.get('supportedExecutionProfiles',[]),'HUB_KNOWLEDGE_IMAGE_CAPABILITY_REQUIRED')
 container=m.command(['docker','create','--network','none','--entrypoint','true',release['backendImage']]).strip()
 need(re.fullmatch('[a-f0-9]{64}',container),'HUB_KNOWLEDGE_ARTIFACT_CONTAINER_REJECTED')
 try:
  with tempfile.TemporaryDirectory(prefix='hub-knowledge-build-',dir=str(HERE)) as directory:
   root=pathlib.Path(directory)
   m.command(['docker','cp',container+':/opt/researchhub/hub/services/knowledge/.',str(root)])
   manifest=json.loads((root/'dependencies.json').read_text())
   need(manifest.get('schema')=='researchhub-knowledge-dependencies.v1' and set(manifest.get('bases',{}))=={'parser','embedding'},'HUB_KNOWLEDGE_DEPENDENCIES_REJECTED')
   required=('parser.py','embedding.py','run.py','verify_model.py','model.json','parser.Dockerfile','embedding.Dockerfile','dependencies.json')
   source=hashlib.sha256(''.join(name+':'+hashlib.sha256((root/name).read_bytes()).hexdigest()+'\n' for name in required).encode()).hexdigest()
   updates={}
   for kind,key in [('parser','HUB_KNOWLEDGE_PARSER_IMAGE'),('embedding','HUB_KNOWLEDGE_EMBED_IMAGE')]:
    base=manifest['bases'][kind]['id'];need(re.fullmatch('sha256:[a-f0-9]{64}',base),'HUB_KNOWLEDGE_BASE_REJECTED')
    image=json.loads(m.command(['docker','image','inspect',base]))[0]
    need(image.get('Id')==base and image.get('Architecture')=='amd64','HUB_KNOWLEDGE_RESIDENT_BASE_MISMATCH')
    alias='researchhub-knowledge-base:'+kind+'-'+base[7:23]
    m.command(['docker','tag',base,alias])
    reference='researchhub-knowledge-'+kind+':src-'+source
    try:existing=json.loads(m.command(['docker','image','inspect',reference]))[0]
    except m.Stop:existing=None
    if existing is None:
     m.command(['docker','build','--pull=false','--network=none','--build-arg','KNOWLEDGE_BASE_IMAGE='+alias,'--label','researchhub.knowledge.source='+source,'--label','researchhub.knowledge.base='+base,'-f',str(root/(kind+'.Dockerfile')),'-t',reference,str(root)],300,env=dict(os.environ,DOCKER_BUILDKIT='0'))
     existing=json.loads(m.command(['docker','image','inspect',reference]))[0]
    labels=existing.get('Config',{}).get('Labels') or {}
    need(existing.get('Architecture')=='amd64' and labels.get('researchhub.knowledge.source')==source and labels.get('researchhub.knowledge.base')==base,'HUB_KNOWLEDGE_BUILT_IMAGE_MISMATCH')
    updates[key]=reference
   return updates
 finally:m.command(['docker','rm',container])

def wait_knowledge(refs):
 expected={service:(refs[key],json.loads(m.command(['docker','image','inspect',refs[key]]))[0]['Id']) for service,key in DEPENDENCIES.items()}
 for _ in range(30):
  items=[x for x in m.containers() if (x['Config'].get('Labels') or {}).get('com.docker.compose.project')=='researchhub-backend' and (x['Config'].get('Labels') or {}).get('com.docker.compose.service') in ('researchhub-doc-parser','researchhub-embed')]
  if len(items)==2 and all(x['State'].get('Running') and x['State'].get('Health',{}).get('Status')=='healthy' and (x['Config']['Image'],x['Image'])==expected[x['Config']['Labels']['com.docker.compose.service']] for x in items):return
  time.sleep(2)
 raise m.Stop('HUB_KNOWLEDGE_DEPENDENCY_NOT_READY')

ENTRY_SCRIPT=pathlib.Path(__file__).with_name('hub-entry.mjs')
ENTRY_CLIENT="""
const op=process.argv[1],http=require('node:http')
const q=http.request({socketPath:'/tmp/hub-entry.sock',path:'/'+op,method:op==='status'?'GET':'POST'},r=>r.pipe(process.stdout))
q.setTimeout(3000,()=>q.destroy());q.end()
"""
FRONT_PROBE="""
const host=process.argv[1],full=process.argv[2]==='full'
const checks=[['/health',200],['/',200]]
if(full)checks.push(['/api/auth/me',401],['/api/hubs/lingshu-xinyu/overview',200])
Promise.all(checks.map(async ([path,status])=>{
 const r=await fetch('http://'+host+':3000'+path,{redirect:'manual',signal:AbortSignal.timeout(4500)})
 await r.arrayBuffer();if(r.status!==status)throw Error('not ready')
})).catch(()=>process.exit(1))
"""

# Only the separate, loopback-only backend receives these values. Docker
# takes names on argv and inherits the values directly from the child env.
SESSION_KEYS=('DATABASE_URL','DIRECT_URL','JWT_SECRET','AUTH_COOKIE_NAME','DEPLOYMENT_PRODUCT','DEPLOYMENT_ID',
 'DEFAULT_TENANT_ID','ALLOWED_TENANT_IDS','HUB_DATABASE_NAME','HUB_DATABASE_APP_ROLE','HUB_DATABASE_OWNER_ROLE',
 'HUB_DATABASE_MARKER_SHA256','HUB_SCHEMA_FINGERPRINT','HUB_MANAGED_SCHEMAS','HUB_APP_ORIGIN','HUB_AUTH_COOKIE_SECURE','HUB_API_AUTHORITY')
SESSION_PROBE="""
(async()=>{
 for(const headers of [{},{authorization:'Bearer invalid'}]){
  const r=await fetch('http://127.0.0.1:3000/api/auth/me',{redirect:'manual',headers,signal:AbortSignal.timeout(2500)})
  if(r.status!==401||r.headers.get('cache-control')!=='no-store'||(await r.json()).code!=='AUTH_SESSION_EXPIRED')throw Error('session')
 }
})().catch(()=>process.exit(1))
"""

class Handoff:
 """Keep the public listener and all frontend containers credential-free."""
 network='researchhub_default'
 name='researchhub-entry'
 backup='researchhub-handoff'
 session_name='researchhub-session-handoff'
 public='8083:3000'
 extra=[]
 def __init__(self):
  self.js=ENTRY_SCRIPT.read_text()+'\nawait startEntry();'
  self.digest=hashlib.sha256(self.js.encode()).hexdigest()
  self.entry=None
  self.bridge=None
  self.started=False
  self.session=None
  self.session_image=None
  self.session_env=None
  self.preflight_reads=0
 def prepare_sessions(self,items,previous,release):
  # For a rollback to a pre-handoff image the currently deployed backend
  # can still run the helper. Never boot a second business API or worker.
  api=[r for r in items if (r['Config'].get('Labels') or {}).get('com.docker.compose.service')=='researchhub-api'
       and r['Config']['Labels'].get('com.docker.compose.project')=='researchhub-backend']
  need(len(api)==1 and api[0]['State']['Running'] and api[0]['Image'] in
       (previous['images']['backend']['id'],release['images']['backend']['id']),'HUB_SESSION_SOURCE_MISMATCH')
  values=dict(line.split('=',1) for line in api[0]['Config']['Env'] if '=' in line)
  need(all(values.get(k) for k in SESSION_KEYS),'HUB_SESSION_CONFIGURATION_MISSING')
  self.session_env={k:values[k] for k in SESSION_KEYS}
  for candidate in (release,previous):
   image=candidate['images']['backend']['id']
   row=json.loads(m.command(['docker','image','inspect',image]))[0]
   if row['Id']==image and (row['Config'].get('Labels') or {}).get('researchhub.session-handoff')=='1':
    # As for the primary API, verify the packaged core against the
    # selected pair manifest. The build-time default can predate adaptation.
    digest=candidate.get('coreDigest')
    need(isinstance(digest,str) and re.fullmatch('[0-9a-f]{64}',digest),'HUB_SESSION_CORE_DIGEST_REQUIRED')
    self.session_env['HUB_CORE_MANIFEST_SHA256']=digest
    self.session_image=image
    return
  raise m.Stop('HUB_SESSION_IMAGE_REQUIRED')
 def session_control(self,op):
  return json.loads(m.command(['docker','exec',self.session,'node','-e',ENTRY_CLIENT,op],8))
 def start_sessions(self):
  # Join only the standby network namespace. Both containers have distinct
  # private filesystems; no socket, DB or signing secret enters the frontend.
  args=['docker','create','--name',self.session_name,'--network','container:'+self.bridge,
   '--user','node','--init','--read-only','--tmpfs','/tmp:size=32m,mode=1777','--cap-drop','ALL',
   '--security-opt','no-new-privileges:true','--memory','512m','--pids-limit','128','--cpus','0.5',
   '--label','researchhub.entry=session','--label','researchhub.entry.digest='+self.digest,
   '--log-opt','max-size=2m','--log-opt','max-file=1','--entrypoint','node',
   '-e','HUB_RUNTIME_PROFILE=full','-e','HUB_EXECUTION_PROFILE=disabled','-e','HUB_PAID_AI_ENABLED=false',
   '-e','CONTROL_PLANE_ENABLED=false','-e','ENABLED_WORKER_KINDS=','-e','OFFICIAL_JOB_KINDS=']
  for key in SESSION_KEYS+('HUB_CORE_MANIFEST_SHA256',):args+=['-e',key]
  # Do not surface raw module or database errors through container logs.
  program=ENTRY_SCRIPT.read_text()+"""
try {
 await (await import('./server/research-runtime/session-handoff.mjs')).startSessionHandoff(createEntry);
} catch(error) {
 if(error?.message==='CORE_MANIFEST_MISMATCH')process.exit(78);
 if(error?.message?.startsWith('Invalid research runtime configuration:'))process.exit(79);
 process.exit(1);
}
"""
  cid=m.command(args+[self.session_image,'--input-type=module','-e',program],env=dict(os.environ,**self.session_env)).strip()
  need(re.fullmatch('[a-f0-9]{64}',cid),'HUB_SESSION_CREATE_FAILED')
  self.session=cid
  m.command(['docker','start',cid])
  for _ in range(36):
   try:
    m.command(['docker','exec',self.bridge,'node','-e',SESSION_PROBE],7)
    state=self.session_control('status')
    need(state['mode']=='drain' and state['reads']>=2,'HUB_SESSION_ROUTE_MISMATCH')
    self.preflight_reads=state['reads']
    print(json.dumps({'status':'hub-session-ready','at':time.time()}))
    return
   except (m.Stop,subprocess.TimeoutExpired):
    state=json.loads(m.command(['docker','inspect','-f','{{json .State}}',cid]))
    if not state.get('Running'):
     need(not state.get('OOMKilled'),'HUB_SESSION_START_OOM')
     raise m.Stop({78:'HUB_SESSION_CORE_MISMATCH',79:'HUB_SESSION_CONFIG_INVALID'}.get(state.get('ExitCode'),'HUB_SESSION_START_FAILED'))
    time.sleep(.5)
  raise m.Stop('HUB_SESSION_NOT_READY')
 def redirect(self,keep_backend):
  if self.session:self.session_control('drain')
  self.control('bridge' if keep_backend or self.session else 'drain')
  if self.session:print(json.dumps({'status':'hub-session-routed','at':time.time()}))
  self.wait_empty('primary')
  if self.session:
   for _ in range(48):
    if self.session_control('status')['primary']==0:return
    time.sleep(.4)
   raise m.Stop('HUB_SESSION_DRAIN_TIMEOUT')
 def resume(self):
  self.control('live')
  switched=time.time()
  if self.session:
   try:self.session_control('live')
   except (m.Stop,subprocess.TimeoutExpired):
    # The primary is already serving. A terminated helper has no requests
    # left to release. Do not stop the primary again to replace that helper.
    if m.command(['docker','inspect','-f','{{.State.Running}}',self.session]).strip()!='false':raise
    print(json.dumps({'status':'hub-session-exited','at':switched}))
    self.wait_empty('standby')
    return
  self.wait_empty('standby')
  if self.session:
   state=self.session_control('status')
   need(state['mode']=='live' and state['waiting']==0,'HUB_SESSION_NOT_DRAINED')
   print(json.dumps({'status':'hub-session-served','reads':state['reads']-self.preflight_reads,'renewals':state['renewals'],'at':switched}))
 def args(self,role,image):
  base=['docker','create','--pull=never','--name',self.name if role=='entry' else self.backup,'--network',self.network,
   '--label','researchhub.entry='+role,'--label','researchhub.entry.digest='+self.digest,
   '--user','node','--init','--read-only','--tmpfs','/tmp:size=16m,mode=1777','--cap-drop','ALL',
   '--security-opt','no-new-privileges:true','--pids-limit','128','--memory','256m','--cpus','1',
   '--log-opt','max-size=5m','--log-opt','max-file=2']+self.extra
  if role=='entry':
   return base+['--restart','unless-stopped','-p',self.public,'--entrypoint','node',image,'--input-type=module','-e',self.js]
  return base+['--network-alias','researchhub-handoff','-e','HOST=0.0.0.0','-e','PORT=3000',
    '-e','HUB_API_UPSTREAM=http://'+('127.0.0.1' if self.session_image else 'researchhub-api')+':19612','-e','HUB_API_AUTHORITY=hub.pengxc.com',image]
 def owned(self,row,role):
  cfg=row['Config'];labels=cfg.get('Labels') or {}
  need(labels.get('researchhub.entry')==role and labels.get('researchhub.entry.digest')==self.digest
       and self.network in row['NetworkSettings']['Networks'] and row['State']['Running'],'HUB_ENTRY_OWNER_MISMATCH')
  m.assert_frontend_environment(row)
  if role=='entry':
   need(cfg.get('Cmd')==['--input-type=module','-e',self.js] and cfg.get('Entrypoint')==['node']
     and row['HostConfig'].get('ReadonlyRootfs') is True,'HUB_ENTRY_PROGRAM_MISMATCH')
   self.verify_port(row)
  return row['Id']
 def verify_port(self,row):
  ports=row['NetworkSettings']['Ports'].get('3000/tcp') or []
  target=self.public.split(':')[-2]
  need(ports and all(x['HostPort']==target for x in ports),'HUB_ENTRY_PORT_MISMATCH')
 def control(self,op):
  return json.loads(m.command(['docker','exec',self.entry,'node','-e',ENTRY_CLIENT,op],8))
 def wait_empty(self,name):
  for _ in range(48):
   if self.control('status')[name]==0:return
   time.sleep(.4)
  raise m.Stop('HUB_ENTRY_DRAIN_TIMEOUT')
 def probe(self,container,host,full):
  for _ in range(10):
   try:
    m.command(['docker','exec',container,'node','-e',FRONT_PROBE,host,'full' if full else 'static'],8)
    return
   except (m.Stop,subprocess.TimeoutExpired):time.sleep(.35)
  raise m.Stop('HUB_ENTRY_TARGET_NOT_READY')
 def create(self,role,image):
  cid=m.command(self.args(role,image)).strip()
  need(re.fullmatch('[a-f0-9]{64}',cid),'HUB_ENTRY_CREATE_FAILED')
  return cid
 def adopt(self,current,image):
  # First installation only. Docker must relinquish the original host binding
  # before it can start the already-created entry. Never change host NAT rules.
  self.verify_port(current)
  cid=self.create('entry',image)
  try:
   m.command(['docker','stop','--time','20',current['Id']],30)
   m.command(['docker','start',cid],20)
   self.entry=cid
   self.probe(cid,'127.0.0.1',False)
   need(self.control('status')['mode']=='drain','HUB_ENTRY_INITIAL_ROUTE_MISMATCH')
   print(json.dumps({'status':'hub-entry-adopted','port':8083}))
  except BaseException:
   m.command(['docker','rm','-f',cid])
   self.entry=None
   m.command(['docker','start',current['Id']])
   raise
 def begin(self,current,image,keep_backend):
  rows={r['Name']:r for r in m.containers()}
  if self.started:
   # A failure after switching live (e.g. draining a long static download)
   # must re-establish the maintenance route before restoring the old pair.
   backup=rows.get('/'+self.backup)
   need(backup is not None and self.owned(backup,'standby')==self.bridge,'HUB_ENTRY_BACKUP_CHANGED')
   self.redirect(keep_backend)
   return
  entry=rows.get('/'+self.name);backup=rows.get('/'+self.backup)
  if entry:self.entry=self.owned(entry,'entry')
  need(not backup and '/'+self.session_name not in rows,'HUB_ENTRY_PREVIOUS_TRANSITION_NEEDS_REVIEW')
  # Never stop a good listener unless its replacement already serves real assets.
  routed=False
  self.bridge=self.create('standby',image)
  try:
   m.command(['docker','start',self.bridge])
   self.probe(self.bridge,'127.0.0.1',False)
   if self.session_image:self.start_sessions()
   if not self.entry:self.adopt(current,image)
   routed=True
   self.redirect(keep_backend)
   self.started=True
  except BaseException:
   if self.entry and routed:
    if not entry:
     # Bootstrap succeeded. Preserve the only ready route for the restore.
     self.started=True
     raise
    self.resume()
   self.remove_bridge()
   raise
 def remove_bridge(self):
  if self.session:
   m.command(['docker','rm','-f',self.session])
   self.session=None
  if self.bridge:
   m.command(['docker','rm','-f',self.bridge])
   self.bridge=None
 def finish(self):
  self.probe(self.entry,'researchhub',True)
  self.resume()
  self.remove_bridge()
  self.started=False
  print(json.dumps({'status':'hub-entry-live','drained':True}))
 def verify(self,items):
  entry=next((r for r in items if r['Name']=='/'+self.name),None)
  need(entry is not None and not any(r['Name'] in ('/'+self.backup,'/'+self.session_name) for r in items),'HUB_ENTRY_NOT_STABLE')
  self.entry=self.owned(entry,'entry')
  need(self.control('status')['mode']=='live','HUB_ENTRY_NOT_LIVE')


def apply_images(helper,release,template=None,backend_template=None,keep_backend=False,restore_execution=None,restore_dependencies=None,entry=None):
 global FRONT_TEMPLATE,BACK_TEMPLATE
 FRONT_TEMPLATE=template or HERE/'frontend-compose.yml';BACK_TEMPLATE=backend_template or HERE/'backend-compose.yml'
 standard=release.get('executionPolicy',{}).get('profile')==m.execution.STANDARD_PROFILE
 dependencies=prepare_knowledge_images(release) if standard and not keep_backend and restore_execution is None else {}
 if entry:entry()
 m.command(front_args()+['stop','researchhub'],60)
 if not keep_backend:
  m.command(back_args()+['stop','researchhub-api'],60)
  updates={'HUB_BACKEND_IMAGE':release['backendImage'],'HUB_CORE_MANIFEST_SHA256':release['coreDigest']}
  if standard or restore_execution is not None:
   saved=helper.read_config(m.OPS/'.env.prod')
   desired=m.execution.proposed(release,saved) if restore_execution is None else restore_execution.get('values',restore_execution)
   updates.update(m.execution.support(release,desired));updates.update(dependencies)
   if restore_execution is not None:
    updates.update(desired)
    for key in restore_execution.get('absent',[]):updates.pop(key,None)
   helper.save_config(m.OPS/'.env.prod',updates,remove_keys=restore_execution.get('absent',[]) if restore_execution else ());m.EXECUTION_SAVED=dict(saved,**updates)
   for key in restore_execution.get('absent',[]) if restore_execution else ():m.EXECUTION_SAVED.pop(key,None)
  else:helper.save_config(m.OPS/'.env.prod',updates)
 helper.save_config(m.OPS/'current.env',{'RESEARCHHUB_IMAGE':release['frontendImage'],'RESEARCHHUB_PORT':'127.0.0.1:' if entry else '8083'})
 if not keep_backend:
  if restore_dependencies is not None:restore_knowledge(restore_dependencies)
  elif standard:m.command(back_args()+['up','-d','--no-deps','researchhub-doc-parser','researchhub-embed'],120);wait_knowledge(dependencies)
  m.command(back_args()+['up','-d','--no-deps','researchhub-api'],120);wait_api()
 m.command(front_args()+['up','-d','--no-deps','researchhub'],120)
 if not entry:healthy()


def release_storage():
 import oss2
 values={}
 for line in (m.OPS/'.env.release').read_text().splitlines():
  key,sep,value=line.partition('=')
  if sep and key in ('S3_ACCESS_KEY','S3_SECRET_KEY','S3_ENDPOINT','S3_BUCKET'):
   need(key not in values,'HUB_PAIR_STORAGE_DUPLICATE');values[key]=m.unquote(value)
 need(len(values)==4,'HUB_PAIR_STORAGE_REQUIRED')
 return oss2.Bucket(oss2.Auth(values['S3_ACCESS_KEY'],values['S3_SECRET_KEY']),values['S3_ENDPOINT'],values['S3_BUCKET'],connect_timeout=15)

def preflight_pointer(control,release,previous):
 store=release_storage()
 try:current=json.loads(store.get_object('releases/researchhub/current-release.json').read())
 except Exception as error:
  if getattr(error,'status',None)!=404:raise
  current=None
 need(current is None and previous['tag']=='hub-runtime-1e0d7087-44502950789' or current and current.get('tag')==previous['tag'] and current.get('manifestSha256')==control['previousManifestSha256'],'HUB_PAIR_SUCCESS_POINTER_CHANGED')
 key='releases/researchhub/'+release['tag']+'/storage-preflight-'+control['imageManifestSha256'][:16]+'.json';raw=json.dumps({'syntheticDeploymentProbe':True,'tag':release['tag']}).encode()
 try:
  store.put_object(key,raw,headers={'x-oss-object-acl':'private'});need(store.get_object(key).read()==raw,'HUB_PAIR_STORAGE_PROBE_MISMATCH')
 except Exception as error:
  if getattr(error,'status',None)==403:raise m.Stop('HUB_PAIR_STORAGE_WRITE_NOT_AUTHORIZED')
  raise

def publish_pointer(control,release,previous):
 store=release_storage();key='releases/researchhub/current-release.json'
 desired={'schema':'researchhub-release-pointer.v1','tag':release['tag'],'manifestSha256':control['imageManifestSha256'],'releaseGit':release.get('releaseGit',release['controlGit']),'components':release.get('components',{}),'rollback':{'tag':previous['tag'],'manifestSha256':control['previousManifestSha256']}}
 try:current=json.loads(store.get_object(key).read())
 except Exception as error:
  if getattr(error,'status',None)!=404:raise
  current=None
 if current and current.get('manifestSha256')==desired['manifestSha256']:save(m.OPS/'paired-current.json',current);return
 need(current is None and previous['tag']=='hub-runtime-1e0d7087-44502950789' or current and current.get('tag')==previous['tag'] and current.get('manifestSha256')==control['previousManifestSha256'],'HUB_PAIR_SUCCESS_POINTER_CHANGED')
 raw=(json.dumps(desired,indent=2)+'\n').encode()
 try:store.put_object(key,raw,headers={'x-oss-object-acl':'private'})
 except Exception:
  # A timed-out response does not prove the object write failed.
  need(store.get_object(key).read()==raw,'HUB_PAIR_POINTER_WRITE_STATE_UNKNOWN')
 need(store.get_object(key).read()==raw,'HUB_PAIR_POINTER_READBACK_MISMATCH');save(m.OPS/'paired-current.json',desired)

def run(action,sha):
 need(os.geteuid()==0,'HUB_PAIR_ROOT_REQUIRED');control,release=m.load_release(sha)
 need(control.get('paired') is True,'HUB_PAIR_CONTROL_REQUIRED')
 raw=(HERE/'previous-release.json').read_bytes();need(hashlib.sha256(raw).hexdigest()==control.get('previousManifestSha256'),'HUB_PAIR_BASELINE_DIGEST_MISMATCH');previous=identities(json.loads(raw))
 keep_backend=backend_unchanged(previous,release)
 release['images']['frontend']['id']=m.canonical_image_id(HERE/'researchhub.tar.gz',release['frontendImage'],release['files']['researchhub.tar.gz']['sha256'])
 for kind in ('frontend','backend'):
  if release['images'][kind].get('configId'):need(release['images'][kind]['configId']==release['images'][kind]['id'],'HUB_PAIR_MANIFEST_CANONICAL_MISMATCH')
 helper=m.helper_module();saved=helper.read_config(m.OPS/'.env.prod');prior_receipt=HERE/'pair-baseline.json';prior_state=json.loads(prior_receipt.read_text()).get('previousExecution',execution_snapshot(saved)) if prior_receipt.is_file() else execution_snapshot(saved);prior_execution=prior_state.get('values',prior_state);keep_backend=can_keep_backend(keep_backend,release,prior_execution);previous['executionPolicy']={'profile':prior_execution.get('HUB_EXECUTION_PROFILE','disabled')};backend_plan=backend_configuration_context(previous,release,saved,keep_backend);m.plan_configuration(saved,backend_plan,control['target'],{})
 m.execution.core_transition(previous,release,saved,control.get('pdfUploadCoreUpgrade') or control.get('privateCoreUpgrade') or control.get('articleCoreUpgrade') or control.get('coreUpgrade'))
 m.execution.support(previous,prior_execution)
 if saved.get('HUB_EXECUTION_PROFILE')==prior_execution.get('HUB_EXECUTION_PROFILE') and saved.get('HUB_EXECUTION_PROFILE') in (m.execution.PROFILE,m.execution.KNOWLEDGE_PROFILE):
  BACK_TEMPLATE_CHECK=HERE/'previous-backend-compose.yml'
  previous_args=['docker','compose','--project-name','researchhub-backend','--env-file',str(m.OPS/'.env.prod'),'-f',str(BACK_TEMPLATE_CHECK),'config','--format','json']
  old_service=json.loads(m.command(previous_args))['services']['researchhub-api'];check_environments({},old_service.get('environment',{}),saved);m.execution.mounts(old_service,saved,BACK_TEMPLATE_CHECK.read_text())
 standard_snapshot=release.get('executionPolicy',{}).get('profile')==m.execution.STANDARD_PROFILE or prior_execution.get('HUB_EXECUTION_PROFILE')==m.execution.STANDARD_PROFILE
 def check_tasks(before,after):m.assert_task_snapshot(before,after,standard=standard_snapshot)
 items=m.containers();old_services=m.baseline(items);states=m.task_snapshot(helper,saved)
 need(not re.search(r'^\s*env_file:',(HERE/'frontend-compose.yml').read_text(),re.M),'HUB_PAIR_FRONTEND_ENV_FILE_REJECTED')
 need(m.command(front_args()+['config','--services']).split()==['researchhub'],'HUB_PAIR_FRONTEND_SCOPE_REJECTED');need(set(m.command(back_args()+['config','--services']).split())==({'researchhub-api','researchhub-doc-parser','researchhub-embed'} if 'standard' in release.get('supportedExecutionProfiles',[]) else {'researchhub-api'}),'HUB_PAIR_BACKEND_SCOPE_REJECTED')
 validate_templates(saved,release.get('executionPolicy',{}).get('mailMode'))
 target=control['target'];journal=HERE/'pair-receipt.json';baseline_file=HERE/'pair-baseline.json';previous_template=HERE/'previous-frontend-compose.yml';previous_backend=HERE/'previous-backend-compose.yml'
 preserved=backend_snapshot(items,release,target) if keep_backend else None
 def check_backend():
  if keep_backend:need(backend_snapshot(m.containers(),release,target)==preserved,'HUB_PAIR_REUSED_BACKEND_CHANGED')
 gate=Handoff()
 def replace(replacement,template=None,backend_template=None):
  if standard_snapshot and not keep_backend and not gate.session_image:
   gate.prepare_sessions(items,previous,release)
  def prepare_entry():
   if gate.started:
    gate.begin(None,previous['frontendImage'],keep_backend)
    return
   rows=m.containers()
   fronts=[r for r in rows if (r['Config'].get('Labels') or {}).get('com.docker.compose.project')=='researchhub']
   need(len(fronts)==1 and fronts[0]['Image'] in (previous['images']['frontend']['id'],release['images']['frontend']['id']),'HUB_ENTRY_FRONTEND_CHANGED')
   front=fronts[0]
   gate.begin(front,previous['frontendImage'],keep_backend)
  if keep_backend:apply_images(helper,replacement,template,backend_template,keep_backend=True,entry=prepare_entry)
  elif release.get('executionPolicy',{}).get('profile')==m.execution.STANDARD_PROFILE and replacement['tag']==previous['tag']:apply_images(helper,replacement,template,backend_template,restore_execution=prior_state,restore_dependencies=json.loads(prior_receipt.read_text()).get('previousDependencies',[]),entry=prepare_entry)
  else:apply_images(helper,replacement,template,backend_template,entry=prepare_entry)
  pair_matches(m.containers(),replacement,target)
  check_backend()
  gate.finish();gate.verify(m.containers());healthy()
 if keep_backend and baseline_file.exists():need(json.loads(baseline_file.read_text()).get('backendPreserved')==preserved,'HUB_PAIR_REUSED_BACKEND_BASELINE_CHANGED')
 if action=='pair-finalize':
  gate.verify(items);pair_matches(items,release,target);healthy();need(baseline_file.is_file(),'HUB_PAIR_BASELINE_RECEIPT_REQUIRED');baseline=json.loads(baseline_file.read_text());need(m.baseline(m.containers())==baseline['services'],'HUB_OTHER_SERVICES_CHANGED');check_tasks(baseline['tasks'],m.task_snapshot(helper,saved));need(journal.is_file() and json.loads(journal.read_text()).get('status') in ('applied','promoted'),'HUB_PAIR_APPLIED_RECEIPT_REQUIRED');check_backend();publish_pointer(control,release,previous);save(journal,{'status':'promoted','tag':release['tag'],**({'backendPreserved':preserved} if keep_backend else {})});print(json.dumps({'status':'paired-release-complete','tag':release['tag'],'databaseMigrationExecuted':False}));return
 if action=='pair-verify':gate.verify(items);pair_matches(items,release,target);healthy();check_backend();print(json.dumps({'status':'paired-release-verified','tag':release['tag']}));return
 need(previous_backend.is_file() and m.file_sha(previous_backend)==control['previousBackendComposeSha256'],'HUB_PAIR_PREVIOUS_BACKEND_TEMPLATE_MISMATCH')
 if action=='pair-rollback':
  try:pair_matches(items,previous,target);healthy();print(json.dumps({'status':'paired-rollback-complete','tag':previous['tag'],'alreadyRestored':True}));return
  except m.Stop:pass
  owned_pair(items,release);need(previous_template.is_file() and m.file_sha(previous_template)==previous['files']['docker-compose.ecs.yml']['sha256'],'HUB_PAIR_ROLLBACK_TEMPLATE_REQUIRED');replace(previous,previous_template,previous_backend);(m.OPS/'docker-compose.ecs.yml').write_bytes(previous_template.read_bytes());pair_matches(m.containers(),previous,target)
  need(m.baseline(m.containers())==old_services,'HUB_OTHER_SERVICES_CHANGED');check_tasks(states,m.task_snapshot(helper,saved));save(journal,{'status':'rolled-back','tag':previous['tag'],**({'backendPreserved':preserved} if keep_backend else {})});print(json.dumps({'status':'paired-rollback-complete','tag':previous['tag']}));return
 _,front=pair_matches(items,previous,target)
 preflight_pointer(control,release,previous)
 recorded=helper.read_config(m.OPS/'current.env');need(recorded.get('RESEARCHHUB_IMAGE')==previous['frontendImage'] and saved.get('HUB_BACKEND_IMAGE')==previous['backendImage'],'HUB_PAIR_CURRENT_REFERENCE_MISMATCH')
 compose=m.OPS/'docker-compose.ecs.yml';need(compose.is_file() and not compose.is_symlink() and m.file_sha(compose)==previous['files']['docker-compose.ecs.yml']['sha256'],'HUB_PAIR_PREVIOUS_FRONTEND_TEMPLATE_MISMATCH')
 need(previous_template.is_file() and m.file_sha(previous_template)==previous['files']['docker-compose.ecs.yml']['sha256'],'HUB_PAIR_PREVIOUS_FRONTEND_TEMPLATE_MISMATCH')
 need(m.file_sha(HERE/'frontend-compose.yml')==release['files']['docker-compose.ecs.yml']['sha256'],'HUB_PAIR_FRONTEND_TEMPLATE_DIGEST_MISMATCH')
 ensure_rollback_frontend(previous,front)
 for kind,name in [('backend','backend-image.tar.gz'),('frontend','researchhub.tar.gz')]:
  if kind=='backend' and keep_backend:continue
  image=load_image(HERE/name,release[kind+'Image'],release['images'][kind]['id'])
  if kind=='frontend':m.assert_frontend_environment(image)
 if baseline_file.exists():
  baseline=json.loads(baseline_file.read_text());need(baseline['services']==old_services,'HUB_OTHER_SERVICES_CHANGED');check_tasks(baseline['tasks'],states)
 else:save(baseline_file,{'services':old_services,'tasks':states,'previousExecution':execution_snapshot(saved),'previousDependencies':knowledge_snapshot(items),**({'backendPreserved':preserved} if keep_backend else {})})
 save(journal,{'status':'prepared','tag':release['tag'],'previousTag':previous['tag'],'manifestSha256':control['imageManifestSha256']})
 accepted=False
 try:
  replace(release);pair_matches(m.containers(),release,target)
  need(m.baseline(m.containers())==old_services,'HUB_OTHER_SERVICES_CHANGED');check_tasks(states,m.task_snapshot(helper,saved))
  # Keep the established operator-facing Compose path aligned without secrets.
  with tempfile.NamedTemporaryFile(dir=str(m.OPS),prefix='.front-compose-',delete=False) as f:f.write((HERE/'frontend-compose.yml').read_bytes());temporary=pathlib.Path(f.name)
  os.replace(str(temporary),str(compose));save(journal,{'status':'applied','tag':release['tag'],'previousTag':previous['tag'],'oldServicesUnchanged':True,'historicalTasksUnchanged':True,'databaseMigrationExecuted':False,**({'backendPreserved':preserved} if keep_backend else {})})
  accepted=True;print(json.dumps({'status':'paired-release-applied','tag':release['tag'],'frontendStatus':200,'apiStatus':401,'publicDataStatus':200,'oldServicesUnchanged':True,'historicalTasksUnchanged':True,'databaseMigrationExecuted':False,**({'backendPreserved':preserved} if keep_backend else {})}))
 finally:
  if not accepted:
   try:
    # Preparation or drain can fail without any change to the running pair.
    untouched=False
    if not gate.started and not gate.bridge:
     try:pair_matches(m.containers(),previous,target);untouched=True
     except m.Stop:pass
    if not untouched:replace(previous,previous_template,previous_backend)
    else:healthy()
    compose.write_bytes(previous_template.read_bytes());pair_matches(m.containers(),previous,target);need(m.baseline(m.containers())==old_services,'HUB_OTHER_SERVICES_CHANGED');check_tasks(states,m.task_snapshot(helper,saved));save(journal,{'status':'rolled-back','tag':previous['tag'],**({'backendPreserved':preserved} if keep_backend else {})});print(json.dumps({'status':'paired-rollback-complete','tag':previous['tag']}))
   except BaseException:save(journal,{'status':'unknown','tag':release['tag'],'previousTag':previous['tag']});raise m.Stop('HUB_PAIR_ROLLBACK_STATE_UNKNOWN_RECHECK_REQUIRED')

def main():
 signal.signal(signal.SIGTERM,lambda *_:sys.exit(130));p=argparse.ArgumentParser();p.add_argument('action',choices=['pair-release','pair-rollback','pair-verify','pair-finalize']);p.add_argument('--control-sha',required=True);a=p.parse_args()
 locks=[]
 try:
  for name in ('hub-runtime-release.lock','release.lock'):
   fd=os.open(str(m.OPS/name),os.O_WRONLY|os.O_CREAT|getattr(os,'O_NOFOLLOW',0),0o600);locks.append(fd);fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
  run(a.action,a.control_sha)
 finally:
  for fd in locks:os.close(fd)
if __name__=='__main__':
 try:main()
 except BaseException as e:
  print(json.dumps({'status':'stopped','code':str(e) if isinstance(e,m.Stop) else 'HUB_PAIR_FAILED_RECHECK_STATE','kind':type(e).__name__,'automaticRetry':False}));raise SystemExit(1)
