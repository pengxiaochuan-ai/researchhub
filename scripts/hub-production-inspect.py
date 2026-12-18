import subprocess,fcntl,json,pathlib,os,hashlib,re,time
ops=pathlib.Path('/srv/researchhub/ops')
def run(args):
 p=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=100)
 if p.returncode:raise ValueError('HUB_OPS_COMMAND_FAILED')
 return p.stdout.decode().strip()
locks=[]
for name in ('hub-runtime-release.lock','release.lock'):
 fd=os.open(str(ops/name),os.O_WRONLY|os.O_CREAT|os.O_NOFOLLOW,0o600);locks.append(fd);fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
pair=json.loads((ops/'paired-current.json').read_text())
assert pair['releaseGit']=='f2ed5367afcb0eb2b304fb2a72cff0be72097ccb'
tag=pair['tag']
assert re.fullmatch('hub-runtime-f2ed5367-[0-9]+',tag)
def backend():
 ids=run(['docker','ps','-q','--filter','label=com.docker.compose.project=researchhub-backend','--filter','label=com.docker.compose.service=researchhub-api']).splitlines()
 assert len(ids)==1
 return json.loads(run(['docker','inspect',ids[0]]))[0]
old=backend()
assert old['Config']['Labels']['org.opencontainers.image.revision']==pair['releaseGit']
matches=[]
for f in (ops/'runtime-releases'/tag).glob('control-*/backend-compose.yml'):
 if not f.is_symlink() and f.resolve()==f and hashlib.sha256(f.read_bytes()).hexdigest()=='313d7faa3d6ee8a07acc4961678d2f763d47c1a3740391c107fbb98d63620a59':matches.append(f)
assert matches
cmd=['docker','compose','--project-name','researchhub-backend','--env-file',str(ops/'.env.prod'),'-f',str(matches[0])]
config=json.loads(run(cmd+['config','--format','json']))['services']['researchhub-api']
assert config['image']==old['Config']['Image']
assert run(['docker','image','inspect','--format','{{.Id}}',config['image']])==old['Image']
def env(c):return dict(t.split('=',1) for t in c['Config']['Env'] if '=' in t)
target=config['environment']
changes=[k for k in target if env(old).get(k)!=target[k]]
assert target['HUB_SCHEMA_FINGERPRINT']=='2a73c8d96a158b363608d6c099c8223b'
assert changes==['HUB_SCHEMA_FINGERPRINT'] or not changes
if changes:
 assert env(old)['HUB_SCHEMA_FINGERPRINT']=='47d928bb8e10904e779df5a1b50695d8'
 run(cmd+['up','-d','--no-deps','--pull','never','researchhub-api'])
for _ in range(40):
 now=backend()
 if now['State'].get('Health',{}).get('Status')=='healthy':break
 time.sleep(2)
assert now['State']['Health']['Status']=='healthy' and now['Image']==old['Image']
assert env(now)==dict(env(old),HUB_SCHEMA_FINGERPRINT=target['HUB_SCHEMA_FINGERPRINT'])
print('HUB_OPS_SAME_IMAGE_NEW_FINGERPRINT_HEALTHY')
