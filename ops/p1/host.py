"""Single paired-release preflight. No credentials, private URLs or SQL errors in output."""
import base64,fcntl,gzip,json,os,pathlib,re,shutil,subprocess,tempfile
mode='__MODE__'
before='2a73c8d96a158b363608d6c099c8223b'
after='__TARGET__'
def run(args,data=None):
 p=subprocess.run(args,input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=65)
 if p.returncode:raise ValueError('P1_OP_FAILED')
 return p.stdout.decode().strip()
ops=pathlib.Path('/srv/researchhub/ops')
locks=[]
for name in ('hub-runtime-release.lock','release.lock'):
 fd=os.open(str(ops/name),os.O_WRONLY|os.O_CREAT|os.O_NOFOLLOW,0o600)
 locks.append(fd)
 fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
pair=json.loads((ops/'paired-current.json').read_text())
assert pair['releaseGit']=='3bc0634ae26963aea5ca9183a3e73bda9f3bcf2c' and pair['tag']=='hub-runtime-3bc0634a-51582289177001'
env=ops/'.env.prod'
assert env.is_file() and not env.is_symlink()
raw=env.read_bytes()
old=b'HUB_SCHEMA_FINGERPRINT='+before.encode()
assert raw.splitlines().count(old)==1
cid=run(['docker','ps','-q','--filter','label=com.docker.compose.project=researchhub-backend','--filter','label=com.docker.compose.service=researchhub-api'])
assert re.fullmatch('[0-9a-f]{12,64}',cid)
assert run(['docker','inspect','--format','{{index .Config.Labels "org.opencontainers.image.revision"}}',cid])==pair['releaseGit']
assert run(['docker','inspect','--format','{{.State.Health.Status}}',cid])=='healthy'
print('P1_CAPACITY',shutil.disk_usage(ops).free,shutil.disk_usage('/var/lib/docker').free)
print('P1_DUMP_IMAGE',subprocess.run(['docker','image','inspect','sha256:4ea77c7055dec6a632156aa2cd9f1abaaedeba5f812f104f4e9e1ac37363469b'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0)
import hashlib,importlib.util,time
assert mode=='apply' and after=='fdfa57d3e7c1fcb0fb33f23e784c5637'
folder=ops/'runtime-releases'/pair['tag']
pins={'pair.py': '2d998a5a43a29ea5ebb872ff882e047e994960a8591fc3b011a008cac0c1fb70', 'server.py': '9ecc82ff682aa043818ac85b2b8d2b52ee9b4157ce772b1e4f87685b6d18a329', 'execution-profile.py': '0d5d1d174ecd81ef5a67947fdfde94e532fab4b7a100637d2527f5b77a24ffe6', 'hub-entry.mjs': 'fd17cd44d5c7a68a3fedb33073fc22787e65ef737273bf919462c811e6de960a', 'backend-compose.yml': 'b5ab1e2697aedc533b344eaf10ffd2a32c3b26777dfe2b47e9671436eaf4cf7b'}
def valid(d):
 return d.resolve()==d and all((d/k).is_file() and not (d/k).is_symlink() and hashlib.sha256((d/k).read_bytes()).hexdigest()==h for k,h in pins.items())
dirs=[d for d in folder.glob('control-*') if valid(d)]
assert dirs,'P1_CONTROLS'
d=sorted(dirs)[-1]
spec=importlib.util.spec_from_file_location('p1_release_pair',str(d/'pair.py'))
lib=importlib.util.module_from_spec(spec)
spec.loader.exec_module(lib)
m=lib.m
def api():
 rows=[x for x in m.containers() if x['Config'].get('Labels',{}).get('com.docker.compose.project')=='researchhub-backend' and x['Config']['Labels'].get('com.docker.compose.service')=='researchhub-api']
 assert len(rows)==1
 return rows[0]
def environ(x):return dict(i.split('=',1) for i in x['Config']['Env'] if '=' in i)
prior=api()
assert prior['Id'].startswith(cid)
priorenv=environ(prior)
assert priorenv['HUB_SCHEMA_FINGERPRINT']==before
compose=['docker','compose','--project-name','researchhub-backend','--env-file',str(env),'-f',str(d/'backend-compose.yml')]
config=json.loads(run(compose+['config','--format','json']))['services']['researchhub-api']
assert config['image']==prior['Config']['Image'] and run(['docker','image','inspect','--format','{{.Id}}',config['image']])==prior['Image']
assert not any(priorenv.get(k)!=v for k,v in config['environment'].items()),'P1_UNKNOWN_ENV'
rows=m.containers()
assert hashlib.sha256((d/'runtime-release.json').read_bytes()).hexdigest()==pair['manifestSha256']
release=lib.identities(json.loads((d/'runtime-release.json').read_text()))
assert release['tag']==pair['tag'] and release['releaseGit']==pair['releaseGit'] and release['images']['backend']['id']==prior['Image']
front=m.frontend_container(rows,release['images']['frontend']['id'])
assert front['Config']['Image']==release['frontendImage']
gate=lib.Handoff()
gate.verify(rows)
gate.prepare_sessions(rows,release,release)
lib.healthy()
new=b'HUB_SCHEMA_FINGERPRINT='+after.encode()
changed=re.sub(b'(?m)^'+old+b'$',new,raw)
assert raw!=changed and changed.splitlines().count(new)==1
st=env.stat()
def stage(content):
 with tempfile.NamedTemporaryFile(prefix='.hub-feature-',dir=ops,delete=False) as f:
  os.fchown(f.fileno(),st.st_uid,st.st_gid)
  os.fchmod(f.fileno(),st.st_mode&0o777)
  f.write(content)
  f.flush()
  os.fsync(f.fileno())
  return pathlib.Path(f.name)
# A one-line non-secret rollback record, suitable for verifying the original binding.
record=ops/('feature-migration-'+after+'.json')
assert not record.exists()
staged=stage(changed)
lib.save(record,{'before':before,'target':after,'previous':pair['tag'],'state':'planned','originalHash':hashlib.sha256(raw).hexdigest()})
try:
 gate.begin(front,release['frontendImage'],False)
 assert env.read_bytes()==raw
 payload=gzip.decompress(base64.b64decode('__NODE__'))
 p=subprocess.run(['docker','exec','-i',cid,'node','--input-type=module','-'],input=payload,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=60)
 result=json.loads(p.stdout.decode().strip().splitlines()[-1])
 assert result['status'] in ('stop','p1-ok')
 print('P1_RESULT',json.dumps(result),flush=True)
 assert p.returncode==0 and result.get('mode')==mode and result['isolated'] and not result['rolledBack'] and result['after']==after
 assert env.read_bytes()==raw
 os.replace(str(staged),str(env))
 assert env.read_bytes()==changed
 lib.save(record,{'before':before,'target':after,'previous':pair['tag'],'state':'bound','originalHash':hashlib.sha256(raw).hexdigest()})
 run(compose+['up','-d','--no-deps','--pull','never','researchhub-api'])
 lib.wait_api()
 for i in range(30):
  now=api()
  if now['State'].get('Health',{}).get('Status')=='healthy':break
  time.sleep(1)
 assert now['Image']==prior['Image'] and now['State']['Health']['Status']=='healthy'
 assert environ(now)==dict(priorenv,HUB_SCHEMA_FINGERPRINT=after)
 print('P1_SAME_IMAGE_UPDATED',flush=True)
finally:
 if staged.exists():staged.unlink()
 if gate.started:
  gate.finish()
gate.verify(m.containers())
lib.healthy()
print('P1_HEALTHY',flush=True)
