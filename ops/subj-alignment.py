"""Single paired-release preflight. No credentials, private URLs or SQL errors in output."""
import base64,fcntl,gzip,json,os,pathlib,re,shutil,subprocess,tempfile
mode='verify'
before='6235c470718b09ee693e057940fd1a23'
after='9b0c435b9aefbfbd033b6da9a2a90249'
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
