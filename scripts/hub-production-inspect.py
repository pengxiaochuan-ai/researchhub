#!/usr/bin/env python3
import base64,hashlib,importlib.util,json,os,pathlib,re,subprocess,zlib
OPS=pathlib.Path('/srv/researchhub/ops')
EXPECTED_TAG='hub-runtime-076a6f74-46438767577001'
EXPECTED_MANIFEST='88b0afbf73f69703ed7c2bd2458df5ef5470ac6decab1313d6d8db3d14443491'
EXPECTED_CONTROL='36abf99edb8d1e897ae1d65d147130b3896ff82371cab8f5a65941b166fa7706'
NODE_B64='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'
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
 if r.returncode!=0:
  try:
   value=json.loads(r.stdout.strip().splitlines()[-1]);check=value.get('check','UNKNOWN');stage=value.get('stage','unknown');need(re.fullmatch('[A-Z_]+',check) and re.fullmatch('[a-z]+',stage),'OP_COMMAND_FAILED');raise Stop('OP_NODE_'+stage.upper()+'_'+check)
  except Stop:raise
  except BaseException:raise Stop('OP_COMMAND_FAILED')
 return r.stdout.strip()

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

def environment(item):
 rows=item['Config'].get('Env',[]);need(all('=' in row for row in rows),'OP_ENV_FORMAT_INVALID')
 values=dict(row.split('=',1) for row in rows);need(len(values)==len(rows),'OP_ENV_DUPLICATE_KEY');return values

def main():
 need(os.geteuid()==0,'OP_ROOT_REQUIRED');controlled_directory(OPS)
 pair_path=OPS/'paired-current.json';controlled_file(pair_path);pair_raw=pair_path.read_bytes();pair=json.loads(pair_raw)
 need(pair.get('tag')==EXPECTED_TAG and pair.get('manifestSha256')==EXPECTED_MANIFEST,'OP_PAIR_CHANGED')
 root,m,helper,release=control();need(digest(root/'control-manifest.json')==EXPECTED_CONTROL,'OP_CONTROL_CHANGED')
 before=m.containers();components=select_pair(before,release,m,root)
 saved=helper.read_config(OPS/'.env.prod');old_path=OPS/'migrations'/'discovery-origin-20261130'/'env.before';controlled_file(old_path);old=helper.read_config(old_path)
 keys=('HUB_EXECUTION_PROFILE','HUB_PAID_AI_ENABLED','ENABLED_WORKER_KINDS','HUB_EMBEDDING_MODE','HUB_MAIL_MODE')
 allowed={k:m.unquote(saved[k]) if k in saved else None for k in keys};need(all((k in saved)==(k in old) and saved.get(k)==old.get(k) for k in keys),'OP_ACTIVATION_CONFIG_CHANGED')
 live=environment(components['backend']);running={k:live.get(k) for k in keys}
 need(m.unquote(saved.get('HUB_SCHEMA_FINGERPRINT',''))=='063c4645c92a84fc68b240a12d49c4a8' and live.get('HUB_SCHEMA_FINGERPRINT')=='063c4645c92a84fc68b240a12d49c4a8','OP_CONFIG_FP_CHANGED')
 need(m.unquote(saved.get('HUB_BACKEND_IMAGE',''))==release['backendImage'] and m.unquote(saved.get('HUB_CORE_MANIFEST_SHA256',''))==release['coreDigest'],'OP_IMAGE_CONFIG_MISMATCH')
 value=json.loads(run(['docker','exec','-i',components['backend']['Id'],'node','--input-type=module','-'],zlib.decompress(base64.b64decode(NODE_B64)).decode(),timeout=150).splitlines()[-1]);need(value.get('status')=='discovery-origin-post-release-verified','OP_DB_CHECK_FAILED')
 need(pair_path.read_bytes()==pair_raw and helper.read_config(OPS/'.env.prod')==saved,'OP_CONFIG_OR_PAIR_CHANGED')
 after=m.containers();need(sorted((x['Id'],x['Image'],x['State']['Status']) for x in before)==sorted((x['Id'],x['Image'],x['State']['Status']) for x in after),'OP_CONTAINERS_CHANGED')
 need(m.api_status()=='401','OP_API_UNHEALTHY')
 value.update(pair={'tag':pair['tag'],'manifestSha256':pair['manifestSha256']},activationConfig=allowed,activationConfigEqualsOriginal=True,runningActivation=running,apiStatus=401,containerIdentitiesUnchanged=True,coreDigest=release['coreDigest'],manifestDefaultFlags={k:release[k] for k in ('workersEnabled','modelsEnabled','mailEnabled')})
 print(json.dumps(value,sort_keys=True))
if __name__=='__main__':
 try:main()
 except BaseException as e:
  print(json.dumps({'status':'stopped','code':str(e) if isinstance(e,Stop) else 'OP_POST_RELEASE_READ_FAILED','databaseWrites':0,'automaticRetry':False}));raise SystemExit(1)
