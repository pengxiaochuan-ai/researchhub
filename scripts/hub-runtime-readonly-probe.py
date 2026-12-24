import json,subprocess
def read(args):
 return subprocess.run(['docker']+args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,universal_newlines=True,timeout=16)
def image(ref):
 r=read(['image','inspect','--format','{{.Id}} {{.Architecture}} {{index .Config.Labels "researchhub.knowledge.base"}} {{index .Config.Labels "researchhub.knowledge.source"}}',ref])
 if r.returncode:
  return ('absent' if 'no such' in r.stderr.lower() else 'error',)
 return r.stdout.strip().split()
bases={'parser': {'id': 'sha256:7456a6f76ca6f197d4b892c23732344b43462e610904cd378f4be7456f29cc23'}, 'embedding': {'id': 'sha256:225704abc77d27d171b702254d41c8e1f04ee147f8d93fa5c807d555826cce84'}}
src='aa3821d076e3902a1ae3a8f5b7e2c1f32928e1863b6c0f6e95bdda47a20ab9bd'
data={}
for k in ('parser','embedding'):
 base=bases[k]['id']
 built='researchhub-knowledge-'+k+':src-'+src
 role='researchhub-'+('doc-parser' if k=='parser' else 'embed')
 probe=read(['image','inspect','--format','{{.Id}} {{.Architecture}}',base])
 resident=probe.stdout.strip().split() if probe.returncode==0 else ('missing' if any(t in probe.stderr.lower() for t in ['no such','not found','does not exist','not exist']) else 'inspect_failed',)
 if len(resident)==1:
  local=read(['image','ls','--no-trunc','--quiet'])
  if local.returncode==0:resident=('listed' if base in local.stdout.splitlines() else 'not-listed',)
 layer=image(built)
 running=read(['ps','--filter','label=com.docker.compose.project=researchhub-backend','--filter','label=com.docker.compose.service='+role,'--format','{{.ID}}'])
 ids=running.stdout.strip().splitlines()
 valid=False
 if len(ids)==1:
  actual=read(['inspect','--format','{{.Image}} {{.Config.Image}} {{.State.Health.Status}}',ids[0]])
  valid=actual.returncode==0 and actual.stdout.strip().split()==[layer[0],built,'healthy']
 data[k]={'base':resident[:2]==[base,'amd64'],'baseStatus':resident[0] if len(resident)==1 else 'present','builtMatches':layer[1:]==['amd64',base,src],'servingExactImage':valid}
print(json.dumps({'schema':'hub-release-images-51558819534','dependencies':data,'writes':0}))
import re
def events():
 # Only release roles, actions, time, status. Never emit raw event payloads.
 events=[]
 r=read(['events','--since','12m','--until','1s','--format','{{json .}}'])
 for line in r.stdout.splitlines():
  v=json.loads(line)
  a=v.get('Actor',{}).get('Attributes',{})
  t=v.get('Type','')
  action=v.get('Action','').split(':')[0]
  if t not in ('image','container') or action not in ('tag','untag','pull','load','create','start','connect','exec_create','exec_start','exec_die','destroy','oom','die','kill','stop','restart','health_status'):continue
  role=a.get('researchhub.entry') or a.get('com.docker.compose.service') or ''
  if role not in ('entry','session','standby','researchhub','researchhub-api','researchhub-doc-parser','researchhub-embed'):
   if not any('researchhub' in a.get(k,'') for k in ('name','image')):continue
   role='hub'
  code=a.get('exitCode','')
  events.append([v['time']%3600,role,action,code if re.fullmatch('[0-9]{1,3}',code) else None])
 print(json.dumps({'schema':'hub-events-only','events':events[-34:],'count':len(r.stdout.splitlines()),'ok':r.returncode==0}))
events()
import time
report=[]
proc=subprocess.run(['journalctl','-u','docker.service','-S','-12min','--no-pager','-n','500','-o','cat'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,universal_newlines=True,timeout=8)
for line in proc.stdout.lower().splitlines():
 if 'researchhub' not in line:continue
 label=next((l for l in ['standby','handoff','session','backend','knowledge','entry'] if l in line),'hub')
 reason=next((l for l in ['no space','not found','no such','not exist','in use','address already','conflict','denied','timeout','memory','network','invalid','failed','error'] if l in line),None)
 if reason:report.append([label,reason])
print(json.dumps({'schema':'hub-events-only','journal':report[-18:],'ts':int(time.time())}))
