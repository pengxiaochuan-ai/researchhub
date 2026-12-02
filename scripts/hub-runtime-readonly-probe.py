import json,subprocess
def run(args,timeout=25):
 return subprocess.check_output(args,stderr=subprocess.DEVNULL,timeout=timeout).decode().strip()
def main():
 ids=run(['docker','ps','-q','--filter','label=com.docker.compose.project=researchhub-backend','--filter','label=com.docker.compose.service=researchhub-api']).split()
 if len(ids)!=1:raise ValueError('INCIDENT_OWNED_API_REQUIRED')
 x=json.loads(run(['docker','inspect',ids[0]]))[0];labels=x['Config'].get('Labels') or {}
 if labels.get('com.docker.compose.project')!='researchhub-backend' or labels.get('com.docker.compose.service')!='researchhub-api':raise ValueError('INCIDENT_OWNER_REJECTED')
 data=json.loads(run(['docker','exec',ids[0],'node','-e',"const fs=require('node:fs');const paths=['/sys/fs/cgroup/memory.events','/sys/fs/cgroup/memory.current','/sys/fs/cgroup/memory.peak','/sys/fs/cgroup/memory.max','/sys/fs/cgroup/memory/memory.failcnt','/sys/fs/cgroup/memory/memory.oom_control','/sys/fs/cgroup/memory/memory.max_usage_in_bytes','/sys/fs/cgroup/memory/memory.usage_in_bytes','/sys/fs/cgroup/memory/memory.limit_in_bytes'];const result={};for(const path of paths)try{result[path.split('/').pop()]=fs.readFileSync(path,'utf8').trim()}catch{}const s=fs.statfsSync('/tmp');console.log(JSON.stringify({...result,tmp:{blockSize:s.bsize,totalBytes:s.blocks*s.bsize,availableBytes:s.bavail*s.bsize}}));"]))
 events=run(['docker','events','--since','2026-12-02T10:40:00Z','--until','2026-12-02T10:40:25Z','--filter','container='+ids[0],'--filter','event=oom','--format','{{json .}}'],15)
 rows=[json.loads(line) for line in events.splitlines() if line]
 memory={}
 for line in open('/proc/meminfo'):
  name,_,value=line.partition(':')
  if name in ['MemAvailable','MemTotal']:memory[name+'KB']=int(value.split()[0])
 import datetime
 start=int(datetime.datetime(2026,12,2,10,40,0,tzinfo=datetime.timezone.utc).timestamp());end=start+25
 kernel=[]
 try:
  raw=run(['journalctl','-k','--since','@'+str(start),'--until','@'+str(end),'--grep',x['Id'],'--output=json','--no-pager','-n','12'],15)
  import re
  for line in raw.splitlines():
   if not line.startswith('{'):continue
   row=json.loads(line);message=row.get('MESSAGE','')
   kernel.append({'timestampUs':row.get('__REALTIME_TIMESTAMP'),'matchesOwnedContainer':x['Id'] in message,'oom':bool(re.search('oom|out.of.memory',message,re.I)),'process':(re.search(r'\btask=([^, ]+)',message).group(1) if re.search(r'\btask=([^, ]+)',message) else None)})
 except Exception:kernel=[{'kernelReadAvailable':False}]
 print(json.dumps({'schema':'hub-article-incident-resources.v1','taskId':'cmx5zvdft0006qr07s7l4g8fs','memoryLimit':x['HostConfig'].get('Memory'),'nanoCpus':x['HostConfig'].get('NanoCpus'),'pidsLimit':x['HostConfig'].get('PidsLimit'),'readOnlyRootfs':x['HostConfig'].get('ReadonlyRootfs'),'restartCount':x.get('RestartCount'),'mainProcessOOMKilled':x['State'].get('OOMKilled'),'resourceRead':data,'oomEvents':[{'action':v.get('Action'),'time':v.get('time'),'timeNano':v.get('timeNano')} for v in rows],'hostMemory':memory,'ownedKernelEvents':kernel,'writes':0,'modelCalls':0}))
if __name__=='__main__':
 try:main()
 except Exception as e:print(json.dumps({'status':'stopped','kind':type(e).__name__,'hostMemory':memory,'ownedKernelEvents':kernel,'writes':0,'modelCalls':0}));raise SystemExit(1)
