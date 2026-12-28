"""Cloud Assistant bootstrap. Only Hub files and reviewed Hub components."""
import hashlib,json,os,pathlib,re,subprocess,sys,tempfile,shutil
OPS=pathlib.Path('/srv/researchhub/ops')

def need(ok,code):
 if not ok:raise ValueError(code)

def read_release_storage():
 p=OPS/'.env.release';need(p.is_file() and not p.is_symlink() and p.stat().st_mode&0o022==0 and p.stat().st_size<65536,'HUB_RELEASE_STORAGE_CONFIG_REJECTED');values={}
 for line in p.read_text().splitlines():
  m=re.match(r'^\s*(?:export\s+)?(S3_ENDPOINT|S3_BUCKET|S3_ACCESS_KEY|S3_SECRET_KEY)\s*=\s*(.*?)\s*$',line)
  if m:
   key,value=m.groups()
   if len(value)>1 and value[0] in ('"',"'") and value[-1]==value[0]:value=value[1:-1]
   need(key not in values,'HUB_RELEASE_STORAGE_DUPLICATE');values[key]=value
 need(len(values)==4 and all(values.values()),'HUB_RELEASE_STORAGE_MISSING');return values

def file_sha(path):
 h=hashlib.sha256()
 with path.open('rb') as f:
  for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
 return h.hexdigest()

"""Read only the last successful ResearchHub deployment's release objects."""
import subprocess,oss2
tag='hub-runtime-0807b449-52253881813001'
sha='9959edc04ac186f4695d57a709ee9a6b89099ccbe19a73113449d90fcca3bcdd'
digest='0bc38c993491aa9c3a9e5dda878de72898d57e22dd01cfcdf7788a4a18f4be19'
root=OPS/'runtime-releases'/tag/('control-'+sha[:16])
prefix='releases/researchhub/'
base=prefix+tag+'/'
ctrl=base+'runtime-controls-'+sha[:16]+'/'
v=read_release_storage()
endpoint=v['S3_ENDPOINT'].replace('https://','').replace('http://','').rstrip('/')
need(re.fullmatch(r'oss-[a-z0-9-]+\.aliyuncs\.com',endpoint),'endpoint')
store=oss2.Bucket(oss2.Auth(v['S3_ACCESS_KEY'],v['S3_SECRET_KEY']),'https://'+endpoint,v['S3_BUCKET'],connect_timeout=15)
def check(key,expected=None):
 try:
  obj=store.head_object(key)
  if expected and obj.content_length<1048576:
   return 'match' if hashlib.sha256(store.get_object(key).read()).hexdigest()==expected else 'MISMATCH'
  return obj.content_length
 except Exception as e:return 'HTTP-'+str(getattr(e,'status',0))
def local(path,expected):
 return path.is_file() and not path.is_symlink() and file_sha(path)==expected
def inspect():
 print('HubInventory',json.dumps(dict(pointer=check(prefix+'current-release.json'),manifest=check(base+'runtime-release.json',digest),control=check(ctrl+'control-manifest.json',sha),copy=check(ctrl+'runtime-release.json',digest),core=check(prefix+'backend-demo-20261119-45651761fc8b/context.tar.gz'),candidate=check(prefix+'hub-runtime-a3cd42fd-52264242685003/runtime-release.json'))))
 pointer=OPS/'paired-current.json'
 print('HubLocal',local(root/'runtime-release.json',digest),local(root/'control-manifest.json',sha),pointer.is_file())
 need(local(root/'runtime-release.json',digest) and local(root/'control-manifest.json',sha),'local')
 rel=json.loads((root/'runtime-release.json').read_text())
 p=json.loads(pointer.read_text())
 print('HubPointer',p['tag']==tag and p['manifestSha256']==digest,check(prefix+'current-release.json',file_sha(pointer)))
 images=subprocess.check_output(['docker','ps','--format','{{.ID}}']).decode().split()
 live=subprocess.check_output(['docker','inspect','--format','{{.Image}} {{.Config.Image}}']+images).decode().splitlines()
 for kind in ('frontend','backend'):
  img=rel['images'][kind]
  print('HubImage',kind,(img.get('configId',img['id'])+' '+rel[kind+'Image']) in live)
 for name,item in rel['files'].items():
  path=root/('frontend-compose.yml' if name=='docker-compose.ecs.yml' else name)
  print('HubFile',name,local(path,item['sha256']),check(base+name,item['sha256']))
 try:
  print('HubVersions',sum(1 for o in oss2.ObjectVersionIterator(store,prefix=base+'runtime-release.json',max_keys=20) if o.key==base+'runtime-release.json' and not o.is_delete_marker))
 except Exception as e: print('HubVersions',type(e).__name__,getattr(e,'status',0))
try:inspect()
except Exception as err:
 print('HubStopped',type(err).__name__,getattr(err,'status',0));sys.exit(1)
