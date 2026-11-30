#!/usr/bin/env python3
"""Exact single-use Hub migration transport. Render constants before invoking."""
import base64,fcntl,hashlib,importlib.util,json,os,pathlib,re,shutil,subprocess,sys,tempfile,time,zlib
OPS=pathlib.Path('/srv/researchhub/ops')
MODE='apply'
NODE_B64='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'
SQL_SHA='76d43d4e2401d65e0e6d09f19f6fcc269b1945865ef61cb375447d28a1bda6c8'
EXPECTED_BEFORE='895dadbcc49134d4fde59ddaacedf242'
EXPECTED_AFTER='063c4645c92a84fc68b240a12d49c4a8'
EXPECTED_TAG='hub-runtime-68ad3ecf-46416354688001'
EXPECTED_MANIFEST='9d12a38ef1fa0d8a260238d37cff054c1d7acf9d7954916b08c439e91070e102'
MARKER='cb387f97078c6af304807b132a00d2400d7f10e6d2c39e050616e455542de523'
TENANT='rh-kb-local-b0e2af9d-tenant'
PG_CLIENT_IMAGE='sha256:4ea77c7055dec6a632156aa2cd9f1abaaedeba5f812f104f4e9e1ac37363469b'
PG_CLIENT_MANIFEST='postgres@sha256:68e33adb18d9962952f00d5e3b8644305e10e375f98dd652bf6ee6a1836314ba'
class Stop(Exception):pass
def need(ok,code):
 if not ok:raise Stop(code)
def digest(path):
 h=hashlib.sha256()
 with path.open('rb') as f:
  for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
 return h.hexdigest()
def run(args,stdin=None,env=None,timeout=100):
 try:r=subprocess.run(args,input=stdin,stdout=subprocess.PIPE,stderr=subprocess.PIPE,universal_newlines=True,env=env,timeout=timeout)
 except BaseException:raise Stop('OP_COMMAND_STATE_UNCONFIRMED')
 need(r.returncode==0,'OP_COMMAND_FAILED');return r.stdout.strip()
def save(path,value):
 fd=os.open(str(path),os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_NOFOLLOW',0),0o600)
 with os.fdopen(fd,'w') as f:json.dump(value,f,sort_keys=True);f.flush();os.fsync(f.fileno())
def pair_check(pair):
 need(pair.get('tag')==EXPECTED_TAG and pair.get('manifestSha256')==EXPECTED_MANIFEST,'OP_PAIR_CHANGED')
def controlled_file(path):
 need(path.is_file() and not path.is_symlink() and path.stat().st_uid==0 and path.stat().st_mode&0o022==0,'OP_FILE_NOT_CONTROLLED')
def controlled_directory(path):
 need(path.is_dir() and not path.is_symlink() and path.stat().st_uid==0 and path.stat().st_mode&0o022==0,'OP_DIRECTORY_NOT_CONTROLLED')
def control():
 candidates=[]
 for path in (OPS/'runtime-releases'/EXPECTED_TAG).glob('control-*/control-manifest.json'):
  controlled_file(path);need(not path.parent.is_symlink() and path.parent.resolve()==path.parent,'OP_CONTROL_PATH_REJECTED');sha=digest(path);need(path.parent.name=='control-'+sha[:16],'OP_CONTROL_HASH_MISMATCH');v=json.loads(path.read_text())
  if v.get('tag')==EXPECTED_TAG and v.get('imageManifestSha256')==EXPECTED_MANIFEST:candidates.append((path.parent,v))
 need(len(candidates)==1,'OP_CONTROL_NOT_UNIQUE');root,c=candidates[0]
 # Validate transitive imports before importing existing executable controls.
 for name in ('server.py','execution-profile.py','database-config.py','run-server.py','backend-compose.yml','runtime-release.json'):
  path=root/name;controlled_file(path);item=c.get('files',{}).get(name,{})
  need(digest(path)==item.get('sha256') and path.stat().st_size==item.get('bytes'),'OP_CONTROL_FILE_MISMATCH')
 need(digest(root/'runtime-release.json')==EXPECTED_MANIFEST,'OP_IMAGE_MANIFEST_MISMATCH')
 spec=importlib.util.spec_from_file_location('approved_hub_runtime',str(root/'server.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
 return root,m,m.helper_module(),json.loads((root/'runtime-release.json').read_text())
def select_pair(items,release,m,root):
 found={}
 for kind,project,service in [('backend','researchhub-backend','researchhub-api'),('frontend','researchhub','researchhub')]:
  rows=[x for x in items if (x['Config'].get('Labels') or {}).get('com.docker.compose.project')==project and (x['Config'].get('Labels') or {}).get('com.docker.compose.service')==service]
  need(len(rows)==1 and rows[0]['State'].get('Running'),'OP_PAIR_CONTAINER_NOT_UNIQUE');x=rows[0];reference=release[kind+'Image']
  need(x['Config']['Image']==reference,'OP_PAIR_IMAGE_REF_MISMATCH')
  expected=release.get('images',{}).get(kind,{}).get('configId')
  if expected is None:
   filename='backend-image.tar.gz' if kind=='backend' else 'researchhub.tar.gz'
   expected=m.canonical_image_id(root/filename,reference,release['files'][filename]['sha256'])
  need(x['Image']==expected,'OP_PAIR_IMAGE_ID_MISMATCH');found[kind]=x
 m.assert_frontend_environment(found['frontend']);return found

def config_check(saved,m):
 fixed={'HUB_DATABASE_NAME':'researchhub','HUB_DATABASE_APP_ROLE':'researchhub_demo_app','HUB_DATABASE_OWNER_ROLE':'researchhub_demo_owner','HUB_DATABASE_MARKER_SHA256':MARKER,'DEFAULT_TENANT_ID':TENANT,'ALLOWED_TENANT_IDS':TENANT,'DEPLOYMENT_PRODUCT':'researchhub','HUB_SCHEMA_FINGERPRINT':EXPECTED_BEFORE}
 need(all(m.unquote(saved.get(k,''))==v for k,v in fixed.items()),'OP_CONFIG_TARGET_MISMATCH')
 schemas=m.unquote(saved.get('HUB_MANAGED_SCHEMAS','')).split(',')
 need(len(schemas)==len(set(schemas)) and all(re.fullmatch('[a-z][a-z0-9_]*',s) for s in schemas) and 'rh_research'in schemas and 'rh_hub_discovery' not in schemas,'OP_MANAGED_SCHEMAS_REJECTED');return schemas

def node_result(api):
 try:source=zlib.decompress(base64.b64decode(NODE_B64,validate=True)).decode()
 except BaseException:raise Stop('OP_NODE_SOURCE_INVALID')
 need(len(source)<=100000,'OP_NODE_SOURCE_TOO_LARGE')
 raw=run(['docker','exec','-i','-e','DISCOVERY_ORIGIN_MODE='+MODE,api['Id'],'node','--input-type=module','-'],source,timeout=120)
 try:value=json.loads(raw.splitlines()[-1])
 except BaseException:raise Stop('OP_NODE_RESULT_UNCONFIRMED')
 expected='discovery-origin-predicted' if MODE=='predict' else 'discovery-origin-migrated'
 need(value.get('status')==expected and value.get('sqlSha256')==SQL_SHA and value.get('beforeFingerprint')==EXPECTED_BEFORE and re.fullmatch('[a-f0-9]{32}',value.get('afterFingerprint','')) and (not EXPECTED_AFTER or value.get('afterFingerprint')==EXPECTED_AFTER),'OP_NODE_BINDING_UNCONFIRMED')
 if MODE=='apply':need(value.get('databaseCommitted') is True,'OP_DATABASE_COMMIT_UNCONFIRMED')
 return value

def backup_client():
 need(re.fullmatch(r'sha256:[a-f0-9]{64}',PG_CLIENT_IMAGE) and re.fullmatch(r'postgres@sha256:[a-f0-9]{64}',PG_CLIENT_MANIFEST),'OP_BACKUP_IMAGE_NOT_PINNED')
 try:raw=run(['docker','image','inspect',PG_CLIENT_IMAGE])
 except Stop:raise Stop('OP_BACKUP_RESIDENT_IMAGE_MISSING')
 image=json.loads(raw);need(len(image)==1 and image[0].get('Id')==PG_CLIENT_IMAGE and image[0].get('Architecture')=='amd64' and image[0].get('Os')=='linux','OP_BACKUP_IMAGE_MISMATCH')
 version=run(['docker','run','--rm','--network','none','--read-only','--entrypoint','pg_dump',PG_CLIENT_IMAGE,'--version'])
 need(re.fullmatch(r'pg_dump \(PostgreSQL\) 18\.[0-9]+(?:[^\n]*)',version) is not None,'OP_BACKUP_CLIENT_VERSION_MISMATCH')
 return version

def private_backup(directory,saved,helper,m):
 cfg,password=helper.check_url(m.unquote(saved['DIRECT_URL']),'researchhub_demo_owner')
 state=helper.query('psql',cfg,'researchhub_demo_owner',password,"SELECT json_build_object('bytes',pg_database_size(current_database()),'serverVersion',current_setting('server_version_num'));")[0]
 size=state['bytes'];need(str(state['serverVersion']).startswith('18') and len(str(state['serverVersion']))==6,'OP_BACKUP_SERVER_VERSION_MISMATCH')
 need(isinstance(size,int) and size>0 and shutil.disk_usage(str(OPS)).free>max(8*1024**3,size+2*1024**3),'OP_BACKUP_DISK_LOW')
 version=backup_client();cfg.update(user='researchhub_demo_owner',password=password)
 dump_dir=directory/'dump';dump_dir.mkdir(mode=0o700);controlled_directory(dump_dir)
 with tempfile.TemporaryDirectory(prefix='pgpass-',dir=str(directory)) as tmp:
  helper.base.write_passfile(pathlib.Path(tmp),cfg)
  target=dump_dir/'before.dump'
  command=['docker','run','--rm','--network','host','--read-only','--mount','type=bind,src='+tmp+',dst=/pgpass,readonly','--mount','type=bind,src='+str(dump_dir)+',dst=/backup','--env','PGPASSFILE=/pgpass/pgpass','--env','PGSSLMODE=disable','--env','PGCONNECT_TIMEOUT=10','--env','PGAPPNAME=researchhub-discovery-origin-backup','--entrypoint','pg_dump',PG_CLIENT_IMAGE,'--no-password','--host',cfg['host'],'--port','5432','--username',cfg['user'],'--dbname','researchhub','--format=custom','--lock-wait-timeout=2s','--file','/backup/before.dump']
  run(command,timeout=300);os.chmod(str(target),0o600);need(target.is_file() and not target.is_symlink() and target.stat().st_size>0,'OP_BACKUP_INCOMPLETE')
 restore=['docker','run','--rm','--network','none','--read-only','--mount','type=bind,src='+str(dump_dir)+',dst=/backup,readonly','--entrypoint','pg_restore',PG_CLIENT_IMAGE]
 listing=run(restore+['--list','/backup/before.dump']);need(re.search(r'^;[ \t]+dbname: researchhub[ \t]*$',listing,re.M) and re.search(r'TABLE DATA rh_research project_intent\b',listing),'OP_BACKUP_INDEX_INVALID')
 run(restore+['--file=/dev/null','/backup/before.dump'],timeout=300)
 return {'sha256':digest(target),'bytes':target.stat().st_size,'clientImage':PG_CLIENT_IMAGE,'clientManifest':PG_CLIENT_MANIFEST,'clientVersion':version,'serverMajor':18,'readAllVerified':True}
def other_state(items,api_id):
 return sorted((x['Id'],x['Image'],x['State']['Status']) for x in items if x['Id']!=api_id)
def environment(item):
 rows=item['Config'].get('Env',[]);need(all('=' in row for row in rows),'OP_ENV_FORMAT_INVALID')
 values=dict(row.split('=',1) for row in rows);need(len(values)==len(rows),'OP_ENV_DUPLICATE_KEY');return values

def preserved_environment(before,after,schemas):
 old=environment(before);new=environment(after);changed={'HUB_SCHEMA_FINGERPRINT','HUB_MANAGED_SCHEMAS'}
 need(set(old)-changed==set(new)-changed and all(old[k]==new[k] for k in old if k not in changed),'OP_CONTAINER_ENV_UNEXPECTED_CHANGE')
 need(new.get('HUB_SCHEMA_FINGERPRINT')==EXPECTED_AFTER and new.get('HUB_MANAGED_SCHEMAS')==','.join(schemas+['rh_hub_discovery']),'OP_CONTAINER_SCHEMA_ENV_MISMATCH')

def verify_old_attempt(parent):
 old=parent/'discovery-origin-20261130';controlled_directory(old)
 need(old.resolve()==parent.resolve()/'discovery-origin-20261130','OP_OLD_ATTEMPT_PATH_REJECTED')
 files=list(old.iterdir());allowed={'intent.json','env.before','pair.before','before.dump'}
 need(all(x.name in allowed or re.fullmatch(r'failure-[0-9]+\.json',x.name) for x in files),'OP_OLD_ATTEMPT_STATE_UNKNOWN')
 for x in files:controlled_file(x)
 intent=json.loads((old/'intent.json').read_text());pair=json.loads((old/'pair.before').read_text());pair_check(pair)
 need(intent.get('sqlSha256')==SQL_SHA and intent.get('beforeFingerprint')==EXPECTED_BEFORE and intent.get('afterFingerprint')==EXPECTED_AFTER and intent.get('pair')==pair,'OP_OLD_ATTEMPT_BINDING_MISMATCH')
 need((old/'before.dump').stat().st_size==0,'OP_OLD_BACKUP_NOT_EMPTY')
 failures=[json.loads(x.read_text()) for x in files if x.name.startswith('failure-')]
 need(failures and all(x.get('phase')=='guard' and x.get('code')=='OP_COMMAND_FAILED' and x.get('frontendRecovery',{}).get('state')=='not-paused' for x in failures),'OP_OLD_ATTEMPT_NOT_ZERO_DDL')
 need(digest(old/'env.before')==digest(OPS/'.env.prod'),'OP_OLD_CONFIG_CHANGED')
 return old

def prepare_directory():
 parent=OPS/'migrations'
 if not parent.exists() and not parent.is_symlink():parent.mkdir(mode=0o700)
 controlled_directory(parent);need(parent.resolve()==OPS.resolve()/'migrations','OP_MIGRATION_PATH_ESCAPE')
 verify_old_attempt(parent)
 directory=parent/'discovery-origin-20261130-v2'
 need(not directory.exists() and not directory.is_symlink(),'OP_PREVIOUS_APPLY_MUST_BE_RECONCILED')
 directory.mkdir(mode=0o700);controlled_directory(directory);return directory

def recover_frontend(m,components,pair_path,phase):
 if m is None or components is None or phase=='guard':return {'state':'not-paused','paused':False}
 try:
  controlled_file(pair_path);pair_check(json.loads(pair_path.read_text()));items=m.containers();original=components['frontend']
  front=[x for x in items if (x['Config'].get('Labels') or {}).get('com.docker.compose.project')=='researchhub' and (x['Config'].get('Labels') or {}).get('com.docker.compose.service')=='researchhub']
  need(len(front)==1 and front[0]['Id']==original['Id'] and front[0]['Image']==original['Image'] and front[0]['Config']['Image']==original['Config']['Image'],'OP_FRONT_RECOVERY_OWNERSHIP_CHANGED')
  api=[x for x in items if (x['Config'].get('Labels') or {}).get('com.docker.compose.project')=='researchhub-backend' and (x['Config'].get('Labels') or {}).get('com.docker.compose.service')=='researchhub-api']
  need(len(api)==1 and api[0]['State'].get('Running') and api[0]['Image']==components['backend']['Image'] and api[0]['Config']['Image']==components['backend']['Config']['Image'],'OP_API_RECOVERY_OWNERSHIP_CHANGED')
  paused=not front[0]['State'].get('Running',False)
  if m.api_status()!='401':return {'state':'left-paused-api-unhealthy' if paused else 'left-running-api-unhealthy','paused':paused}
  if not paused:return {'state':'already-running','paused':False,'apiStatus':401}
  run(['docker','start',original['Id']],timeout=40)
  current=[x for x in m.containers() if x['Id']==original['Id']]
  need(len(current)==1 and current[0]['Image']==original['Image'] and current[0]['State'].get('Running'),'OP_FRONT_RECOVERY_NOT_RUNNING')
  return {'state':'restored-original','paused':False,'apiStatus':401}
 except BaseException:return {'state':'ownership-or-restore-unconfirmed','paused':None}

def reconcile_catalog(api):
 source="""import{readResearchRuntimeConfig}from'./server/research-runtime/config.mjs';import{runtimeDependencies}from'./server/research-runtime/dependencies.mjs';import{bindRuntimeTransactions,withDeploymentTransaction}from'./server/database/transactions.mjs';import{catalogFingerprintSql}from'./deploy/migration-plan.mjs';let p;try{const c=readResearchRuntimeConfig(process.env),{load}=runtimeDependencies(c.core);p=new(load('prisma/prisma.service','PrismaService'))();await p.app.$connect();await p.elevated.$connect();const env=bindRuntimeTransactions({prisma:p,expected:c.identity});const r=await withDeploymentTransaction(env,'direct',async t=>{await t.$executeRawUnsafe('SET LOCAL search_path=pg_catalog');const [f]=await t.$queryRawUnsafe('SELECT ('+catalogFingerprintSql(process.env.HUB_MANAGED_SCHEMAS.split(','))+') AS fingerprint');const [o]=await t.$queryRaw`SELECT to_regnamespace('rh_hub_discovery') IS NOT NULL AS has_schema,EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='rh_research' AND table_name='project_intent' AND column_name='opportunity_origin') AS has_origin,to_regprocedure('rh_research.keep_opportunity_origin()') IS NOT NULL AS has_function`;return{...f,...o,database:c.identity.database,marker:c.identity.markerDigest};},{readOnly:true});console.log(JSON.stringify(r));}finally{await p?.app?.$disconnect();await p?.elevated?.$disconnect();}"""
 value=json.loads(run(['docker','exec','-i',api['Id'],'node','--input-type=module','-'],source).splitlines()[-1])
 need(value=={'fingerprint':EXPECTED_BEFORE,'has_schema':False,'has_origin':False,'has_function':False,'database':'researchhub','marker':MARKER},'OP_LIVE_ZERO_DDL_NOT_CONFIRMED')

def main():
 need(os.geteuid()==0 and MODE in ('predict','apply'),'OP_MODE_REJECTED')
 need(re.fullmatch('[a-f0-9]{64}',SQL_SHA) and (MODE=='predict' and EXPECTED_AFTER=='' or re.fullmatch('[a-f0-9]{32}',EXPECTED_AFTER)),'OP_BINDING_REJECTED')
 locks=[];phase='guard';directory=None;m=None;components=None;pair_path=None
 try:
  for name in ('hub-runtime-release.lock','release.lock'):
   fd=os.open(str(OPS/name),os.O_WRONLY|os.O_CREAT|getattr(os,'O_NOFOLLOW',0),0o600);locks.append(fd);fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
  controlled_directory(OPS)
  pair_path=OPS/'paired-current.json';controlled_file(pair_path);pair=json.loads(pair_path.read_text());pair_check(pair)
  root,m,helper,release=control();before=m.containers();components=select_pair(before,release,m,root);saved=helper.read_config(OPS/'.env.prod');schemas=config_check(saved,m)
  need(m.unquote(saved.get('HUB_BACKEND_IMAGE',''))==release['backendImage'] and m.unquote(saved.get('HUB_CORE_MANIFEST_SHA256',''))==release['coreDigest'],'OP_RESTART_IMAGE_CONFIG_MISMATCH')
  # Running container must match the private config, not only its mutable image tag.
  live_env=dict(line.split('=',1) for line in components['backend']['Config'].get('Env',[]) if '='in line)
  need(all(live_env.get(k)==m.unquote(v) for k,v in saved.items() if k in ('HUB_SCHEMA_FINGERPRINT','HUB_MANAGED_SCHEMAS','DATABASE_URL','DIRECT_URL')),'OP_RUNNING_CONFIG_MISMATCH')
  if MODE=='predict':
   result=node_result(components['backend']);need(result.get('managedSchemasBefore')==schemas and result.get('managedSchemasAfter')==schemas+['rh_hub_discovery'],'OP_SCHEMA_LIST_CHANGED');need(other_state(m.containers(),components['backend']['Id'])==other_state(before,components['backend']['Id']),'OP_OTHER_SERVICES_CHANGED');print(json.dumps(result,sort_keys=True));return
  parent=OPS/'migrations';controlled_directory(parent);verify_old_attempt(parent);reconcile_catalog(components['backend'])
  directory=prepare_directory()
  save(directory/'intent.json',{'sqlSha256':SQL_SHA,'pair':pair,'beforeFingerprint':EXPECTED_BEFORE,'afterFingerprint':EXPECTED_AFTER})
  # Open backups exclusively; never overwrite a prior migration attempt.
  for source,name in [(OPS/'.env.prod','env.before'),(pair_path,'pair.before')]:
   fd=os.open(str(directory/name),os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
   with os.fdopen(fd,'wb') as f:f.write(source.read_bytes());f.flush();os.fsync(f.fileno())
  backup=private_backup(directory,saved,helper,m);save(directory/'backup.json',backup)
  task_before=m.task_snapshot(helper,saved);save(directory/'tasks.before.json',task_before)
  # Recheck immediately before the first state-changing operation.
  pair_check(json.loads(pair_path.read_text()));need(helper.read_config(OPS/'.env.prod')==saved,'OP_CONFIG_CHANGED')
  phase='frontend-paused';run(['docker','stop','--time','20',components['frontend']['Id']],timeout=40)
  phase='database-result-unconfirmed';save(directory/'database-attempt.json',{'sqlSha256':SQL_SHA})
  result=node_result(components['backend']);need(result.get('managedSchemasBefore')==schemas and result.get('managedSchemasAfter')==schemas+['rh_hub_discovery'],'OP_SCHEMA_LIST_CHANGED');save(directory/'database-committed.json',result);phase='database-committed'
  updates={'HUB_SCHEMA_FINGERPRINT':EXPECTED_AFTER,'HUB_MANAGED_SCHEMAS':','.join(schemas+['rh_hub_discovery'])}
  helper.save_config(OPS/'.env.prod',updates);after_config=helper.read_config(OPS/'.env.prod');need(after_config==dict(saved,**updates),'OP_CONFIG_UNEXPECTED_CHANGE');phase='configuration-updated'
  run(['docker','compose','--project-name','researchhub-backend','--env-file',str(OPS/'.env.prod'),'-f',str(root/'backend-compose.yml'),'up','-d','--no-deps','researchhub-api'],timeout=120)
  for _ in range(40):
   if m.api_status()=='401':break
   time.sleep(2)
  need(m.api_status()=='401','OP_API_NOT_READY');run(['docker','start',components['frontend']['Id']],timeout=40)
  code='unavailable'
  for _ in range(30):
   try:
    code=run(['curl','--silent','--show-error','--max-time','3','--output','/dev/null','--write-out','%{http_code}','http://127.0.0.1:8083/health'],timeout=5)
    if code=='200':break
   except Stop:pass
   time.sleep(2)
  need(code=='200','OP_FRONT_NOT_READY');after=m.containers();api_rows=[x for x in after if (x['Config'].get('Labels') or {}).get('com.docker.compose.project')=='researchhub-backend' and (x['Config'].get('Labels') or {}).get('com.docker.compose.service')=='researchhub-api'];need(len(api_rows)==1,'OP_API_NOT_UNIQUE');api=api_rows[0]
  need(api['Image']==components['backend']['Image'] and api['Config']['Image']==components['backend']['Config']['Image'],'OP_OLD_IMAGE_CHANGED');preserved_environment(components['backend'],api,schemas)
  need(other_state(after,api['Id'])==other_state(before,components['backend']['Id']),'OP_OTHER_SERVICES_CHANGED')
  need(helper.read_config(OPS/'.env.prod')==after_config,'OP_CONFIG_CHANGED');m.assert_task_snapshot(task_before,m.task_snapshot(helper,after_config),standard=m.unquote(saved.get('HUB_EXECUTION_PROFILE',''))=='standard')
  pair_check(json.loads(pair_path.read_text()));phase='complete'
  receipt={'status':'discovery-origin-migration-ready','sqlSha256':SQL_SHA,'beforeFingerprint':EXPECTED_BEFORE,'afterFingerprint':EXPECTED_AFTER,'backup':backup,'apiStatus':401,'frontendStatus':200,'oldImageRetained':True,'otherContainersUnchanged':True,'historicalTasksChecked':True}
  save(directory/'receipt.json',receipt);print(json.dumps(receipt,sort_keys=True))
 except BaseException as e:
  code=str(e) if isinstance(e,Stop) else 'OP_FAILED_RECHECK_STATE'
  frontend_recovery=recover_frontend(m,components,pair_path,phase)
  if directory is not None and directory.is_dir():
   try:save(directory/('failure-'+str(int(time.time()))+'.json'),{'status':'stopped','phase':phase,'code':code,'sqlSha256':SQL_SHA,'automaticRetry':False,'frontendRecovery':frontend_recovery})
   except BaseException:pass
  print(json.dumps({'status':'stopped','phase':phase,'code':code,'automaticRetry':False,'frontendRecovery':frontend_recovery,'recovery':'Read private intent/database-committed/receipt and current catalog; do not rerun DDL or restore the old fingerprint.'}));raise SystemExit(1)
 finally:
  for fd in locks:os.close(fd)
if __name__=='__main__':main()
