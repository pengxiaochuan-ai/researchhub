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
assert mode in ['check','predict']
payload=gzip.decompress(base64.b64decode('__NODE__'))
p=subprocess.run(['docker','exec','-i',cid,'node','--input-type=module','-'],input=payload,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=60)
result=json.loads(p.stdout.decode().strip().splitlines()[-1])
assert result['status'] in ('stop','p1-ok')
print('P1_RESULT',json.dumps(result));assert p.returncode==0 and result.get('mode')==mode
