"""Single paired-release preflight. No credentials, private URLs or SQL errors in output."""
import base64,fcntl,gzip,json,os,pathlib,re,shutil,subprocess,tempfile
mode='apply'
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
