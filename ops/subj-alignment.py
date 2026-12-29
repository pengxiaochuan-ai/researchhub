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
