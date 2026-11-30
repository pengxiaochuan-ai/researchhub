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
