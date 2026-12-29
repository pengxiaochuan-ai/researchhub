"""Single paired-release preflight. No credentials, private URLs or SQL errors in output."""
import base64,fcntl,gzip,json,os,pathlib,re,shutil,subprocess,tempfile
mode='predict'
before='6235c470718b09ee693e057940fd1a23'
after=''
def run(args,data=None):
 p=subprocess.run(args,input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=65)
 if p.returncode:raise ValueError('SUBJ_OP_FAILED')
 return p.stdout.decode().strip()
ops=pathlib.Path('/srv/researchhub/ops')
locks=[]
for name in ('hub-runtime-release.lock','release.lock'):
 fd=os.open(str(ops/name),os.O_WRONLY|os.O_CREAT|os.O_NOFOLLOW,0o600)
 locks.append(fd)
 fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
pair=json.loads((ops/'paired-current.json').read_text())
assert pair['releaseGit']=='349652cfeebbaf2606a242a69adbdb93d60b3957' and pair['manifestSha256']=='480de6d54665105b7e856c88c0ccb9e1164476769c201c0c0ca38b40b08b4ddb' and pair['components']['backend']['sourceGit']=='349652cfeebbaf2606a242a69adbdb93d60b3957' and pair['tag']=='hub-runtime-349652cf-52512358654001'
env=ops/'.env.prod'
assert env.is_file() and not env.is_symlink()
raw=env.read_bytes()
old=b'HUB_SCHEMA_FINGERPRINT='+before.encode()
assert __debug__ and not (env.stat().st_mode & 0o077)
bound=b'HUB_SCHEMA_FINGERPRINT='+(after if mode=='verify' else before).encode()
assert [row for row in raw.splitlines() if row.startswith(b'HUB_SCHEMA_FINGERPRINT=')]==[bound]
cid=run(['docker','ps','-q','--filter','label=com.docker.compose.project=researchhub-backend','--filter','label=com.docker.compose.service=researchhub-api'])
assert re.fullmatch('[0-9a-f]{12,64}',cid)
assert run(['docker','inspect','--format','{{index .Config.Labels "org.opencontainers.image.revision"}}',cid])==pair['components']['backend']['sourceGit']
assert run(['docker','inspect','--format','{{.State.Health.Status}}',cid])=='healthy'
print('SUBJ_CAPACITY',shutil.disk_usage(ops).free,shutil.disk_usage('/var/lib/docker').free)
import hashlib,importlib.util,time
payload=gzip.decompress(base64.b64decode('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'))
def migrate(step):
 data=payload
 if step!=mode:
  assert mode=="apply" and step=="resolve" and payload.count(b'const mode="apply"')==1
  data=payload.replace(b'const mode="apply"',b'const mode="resolve"')
 p=subprocess.run(['docker','exec','-i',cid,'node','--input-type=module','-'],input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=60)
 result=json.loads(p.stdout.decode().strip().splitlines()[-1])
 assert result['status'] in ('stop','subj-ok')
 print('SUBJ_RESULT',json.dumps(result),flush=True)
 assert p.returncode==0 and result.get('mode')==step and result['isolated'] and result['before']==before
 return result
if mode in ('predict','verify'):
 result=migrate(mode)
 if mode=='predict':assert result['rolledBack']
 else:assert result['after']==after
 assert env.read_bytes()==raw
 assert run(['docker','inspect','--format','{{.State.Health.Status}}',cid])=='healthy'
 print('SUBJ_UNCHANGED_RUNTIME',flush=True)
 raise SystemExit(0)
assert mode=='apply' and re.fullmatch('[0-9a-f]{32}',after) and after!=before
folder=ops/'runtime-releases'/pair['tag']
pins={'pair.py': '2d998a5a43a29ea5ebb872ff882e047e994960a8591fc3b011a008cac0c1fb70', 'server.py': '9ecc82ff682aa043818ac85b2b8d2b52ee9b4157ce772b1e4f87685b6d18a329', 'execution-profile.py': '0d5d1d174ecd81ef5a67947fdfde94e532fab4b7a100637d2527f5b77a24ffe6', 'hub-entry.mjs': 'fd17cd44d5c7a68a3fedb33073fc22787e65ef737273bf919462c811e6de960a', 'backend-compose.yml': 'b5ab1e2697aedc533b344eaf10ffd2a32c3b26777dfe2b47e9671436eaf4cf7b'}
def valid(d):
 return d.resolve()==d and all((d/k).is_file() and not (d/k).is_symlink() and hashlib.sha256((d/k).read_bytes()).hexdigest()==h for k,h in pins.items())
dirs=[d for d in folder.glob('control-*') if valid(d)]
assert dirs,'SUBJ_CONTROLS'
d=sorted(dirs)[-1]
spec=importlib.util.spec_from_file_location('subj_release_pair',str(d/'pair.py'))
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
assert not any(priorenv.get(k)!=v for k,v in config['environment'].items()),'SUBJ_UNKNOWN_ENV'
assert config['environment']['HUB_SCHEMA_FINGERPRINT']==before
assert pair==json.loads((ops/'paired-current.json').read_text())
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
 with tempfile.NamedTemporaryFile(prefix='.hub-subj-',dir=ops,delete=False) as f:
  os.fchown(f.fileno(),st.st_uid,st.st_gid)
  os.fchmod(f.fileno(),st.st_mode&0o777)
  f.write(content)
  f.flush()
  os.fsync(f.fileno())
  return pathlib.Path(f.name)
# A one-line non-secret rollback record, suitable for verifying the original binding.
record=ops/('subj-tenant-'+after+'.json')
assert not record.exists() and not record.is_symlink()
def receipt(state):
 lib.save(record,{'before':before,'target':after,'previous':pair['tag'],'state':state,'originalHash':hashlib.sha256(raw).hexdigest(),'newHash':hashlib.sha256(changed).hexdigest()})
staged=stage(changed)
try:
 assert staged.read_bytes()==changed and staged.stat().st_uid==st.st_uid and staged.stat().st_gid==st.st_gid and staged.stat().st_mode==st.st_mode
 receipt('planned')
 gate.begin(front,release['frontendImage'],False)
 assert env.read_bytes()==raw
 try:
  result=migrate(mode)
  assert not result['rolledBack'] and result['after']==after
 except (AssertionError,subprocess.TimeoutExpired,IndexError,KeyError,ValueError):
  # Only a fresh, independent read proving the exact DDL survived can resume.
  print('SUBJ_VERIFY_OUTCOME',flush=True)
  result=migrate('resolve')
  assert result['after']==after
 assert env.read_bytes()==raw
 os.replace(str(staged),str(env))
 assert env.read_bytes()==changed
 dirfd=os.open(str(ops),os.O_RDONLY|os.O_DIRECTORY)
 try:os.fsync(dirfd)
 finally:os.close(dirfd)
 receipt('bound')
 run(compose+['up','-d','--no-deps','--pull','never','researchhub-api'])
 lib.wait_api()
 for i in range(30):
  now=api()
  if now['State'].get('Health',{}).get('Status')=='healthy':break
  time.sleep(1)
 assert now['Image']==prior['Image'] and now['State']['Health']['Status']=='healthy'
 assert environ(now)==dict(priorenv,HUB_SCHEMA_FINGERPRINT=after)
 print('SUBJ_SAME_IMAGE_UPDATED',flush=True)
finally:
 if staged.exists():staged.unlink()
 if gate.started:
  gate.finish()
gate.verify(m.containers())
lib.healthy()
assert pair==json.loads((ops/'paired-current.json').read_text()) and env.read_bytes()==changed
receipt('healthy')
print('SUBJ_HEALTHY',flush=True)
