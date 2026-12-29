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
