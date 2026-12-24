import json,subprocess,pathlib,re
def query(args):
 return subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,universal_newlines=True,timeout=12)
report=[]
r=query(['journalctl','-u','docker.service','--since','2026-12-24 09:53:40 UTC','--until','2026-12-24 09:55:02 UTC','--no-pager','-o','cat'])
for line in r.stdout.lower().splitlines():
 if 'researchhub' not in line or not re.search('denied|failed|not found|not exist',line):continue
 clues=['pull access denied','permission denied','access denied','pull','registry','repository','knowledge','docker.io','images/create','containers/create','entry','network','researchhub-backend','researchhub-frontend','researchhub:','researchhub-api','not found','failed','not exist','image','manifest','missing','unauthorized','no such']
 report.append({'clues':[s for s in clues if s in line],'tags':re.findall(r'hub-runtime-[0-9a-f]{8}-[0-9]+',line)[:2]})
def inspect(service):
 r=query(['docker','ps','--filter','label=com.docker.compose.project='+('researchhub' if service=='researchhub' else 'researchhub-backend'),'--filter','label=com.docker.compose.service='+service,'--format','{{.ID}}'])
 if len(r.stdout.strip().splitlines())!=1:return 'no match'
 cfg=query(['docker','inspect','--format','{{.Image}} {{.Config.Image}}',r.stdout.strip()]).stdout.strip().split()
 ref=query(['docker','image','inspect','--format','{{.Id}}',cfg[1]])
 iid=query(['docker','image','inspect','--format','{{.Id}}',cfg[0]])
 return {'imageIdPresent':iid.stdout.strip()==cfg[0],'tagMatches':ref.stdout.strip()==cfg[0],'tags':re.findall(r'hub-runtime-[0-9a-f]{8}-[0-9]+',cfg[1])}
print(json.dumps({'schema':'hub-events-only','clues':report[:6],'front':inspect('researchhub'),'api':inspect('researchhub-api')}))
