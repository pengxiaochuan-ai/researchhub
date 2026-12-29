"""Single paired-release preflight. No credentials, private URLs or SQL errors in output."""
import base64,fcntl,gzip,json,os,pathlib,re,shutil,subprocess,tempfile
mode='apply'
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
