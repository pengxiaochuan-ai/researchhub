#!/usr/bin/env python3
"""Exact single-use Hub migration transport. Render constants before invoking."""
import base64,fcntl,hashlib,importlib.util,json,os,pathlib,re,shutil,subprocess,sys,tempfile,time,zlib
OPS=pathlib.Path('/srv/researchhub/ops')
MODE='apply'
NODE_B64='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'
SQL_SHA='3411da9b43212262c5b92cada9b4bba5ffb04127673f53da8404a458594a16e0'
EXPECTED_BEFORE='063c4645c92a84fc68b240a12d49c4a8'
EXPECTED_AFTER='7837daa980c6193c4eec9d270d77af0b'
EXPECTED_TAG='hub-runtime-1f7c4b42-47151929235001'
EXPECTED_MANIFEST='0c8f2f8923b9fcebf947262cf008967dd671a3af01255702dd8bbe2dde3572ff'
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
 need(len(schemas)==len(set(schemas)) and all(re.fullmatch('[a-z][a-z0-9_]*',s) for s in schemas) and 'rh_research'in schemas and 'rh_hub_discovery' in schemas,'OP_MANAGED_SCHEMAS_REJECTED');return schemas

def node_result(api):
 try:source=zlib.decompress(base64.b64decode(NODE_B64,validate=True)).decode()
 except BaseException:raise Stop('OP_NODE_SOURCE_INVALID')
 need(len(source)<=100000,'OP_NODE_SOURCE_TOO_LARGE')
 raw=run(['docker','exec','-i',api['Id'],'node','-'],source,timeout=120)
 try:value=json.loads(raw.splitlines()[-1])
 except BaseException:raise Stop('OP_NODE_RESULT_UNCONFIRMED')
 expected='quota-migrated'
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
  command=['docker','run','--rm','--network','host','--read-only','--mount','type=bind,src='+tmp+',dst=/pgpass,readonly','--mount','type=bind,src='+str(dump_dir)+',dst=/backup','--env','PGPASSFILE=/pgpass/pgpass','--env','PGSSLMODE=disable','--env','PGCONNECT_TIMEOUT=10','--env','PGAPPNAME=researchhub-account-quota-backup','--entrypoint','pg_dump',PG_CLIENT_IMAGE,'--no-password','--host',cfg['host'],'--port','5432','--username',cfg['user'],'--dbname','researchhub','--format=custom','--lock-wait-timeout=2s','--file','/backup/before.dump']
  run(command,timeout=300);os.chmod(str(target),0o600);need(target.is_file() and not target.is_symlink() and target.stat().st_size>0,'OP_BACKUP_INCOMPLETE')
 restore=['docker','run','--rm','--network','none','--read-only','--mount','type=bind,src='+str(dump_dir)+',dst=/backup,readonly','--entrypoint','pg_restore',PG_CLIENT_IMAGE]
 listing=run(restore+['--list','/backup/before.dump']);need(re.search(r'^;[ \t]+dbname: researchhub[ \t]*$',listing,re.M) and re.search(r'TABLE DATA public token_quota_grant\b',listing),'OP_BACKUP_INDEX_INVALID')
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
 need(new.get('HUB_SCHEMA_FINGERPRINT')==EXPECTED_AFTER and new.get('HUB_MANAGED_SCHEMAS')==','.join(schemas),'OP_CONTAINER_SCHEMA_ENV_MISMATCH')

def prepare_directory():
 parent=OPS/'migrations'
 if not parent.exists() and not parent.is_symlink():parent.mkdir(mode=0o700)
 controlled_directory(parent);need(parent.resolve()==OPS.resolve()/'migrations','OP_MIGRATION_PATH_ESCAPE')
 directory=parent/'account-token-quota-20261204'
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
  result=node_result(components['backend']);save(directory/'database-committed.json',result);phase='database-committed'
  updates={'HUB_SCHEMA_FINGERPRINT':EXPECTED_AFTER}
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
  receipt={'status':'account-token-quota-migration-ready','sqlSha256':SQL_SHA,'beforeFingerprint':EXPECTED_BEFORE,'afterFingerprint':EXPECTED_AFTER,'backup':backup,'apiStatus':401,'frontendStatus':200,'oldImageRetained':True,'otherContainersUnchanged':True,'historicalTasksChecked':True}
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
