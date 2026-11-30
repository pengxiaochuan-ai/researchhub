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
 need(r.returncode==0,'OP_COMMAND_FAILED');return r.stdout.strip()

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
