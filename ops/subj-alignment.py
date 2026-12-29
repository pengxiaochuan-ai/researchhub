"""Single paired-release preflight. No credentials, private URLs or SQL errors in output."""
import base64,fcntl,gzip,json,os,pathlib,re,shutil,subprocess,tempfile
mode='predict'
before='9b0c435b9aefbfbd033b6da9a2a90249'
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
assert pair['releaseGit']=='45807c33a151e83e6e9eeadfe4226a677d01b8c4' and pair['manifestSha256']=='1aab0dd34561be220ea131d485357f176a9e036d5ca89ac6d86fa74c52eb0032' and pair['components']['backend']['sourceGit']=='45807c33a151e83e6e9eeadfe4226a677d01b8c4' and pair['tag']=='hub-runtime-45807c33-52518741055001'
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

p=subprocess.run(['docker','exec','-i',cid,'node','--input-type=module','-'],input=payload,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=60)
result=json.loads(p.stdout.decode().strip().splitlines()[-1])
assert set(result).issubset({'mode','status','exists','created','logicalDelete','revocations','deletionAudits','stage','code','sqlstate','seat'})
print('SUBJ_FIXTURE',json.dumps(result),flush=True)
assert p.returncode==0 and result.get('mode')==mode and result['status']=='fixture-ok'
assert env.read_bytes()==raw and pair==json.loads((ops/'paired-current.json').read_text())
assert run(['docker','inspect','--format','{{.State.Health.Status}}',cid])=='healthy'
