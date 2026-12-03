#!/usr/bin/env python3
"""Read only the independent Hub pair, sealed manifest and two image bindings."""
import hashlib,json,os,pathlib,re,subprocess
OPS=pathlib.Path('/srv/researchhub/ops')
EXPECTED={'tag': 'hub-runtime-064b1e87-47088771780001', 'manifestSha256': '6f49375f03b6e361c69162a88b8d4f0898df1116089e4dffaa4bef81f5cbf4fa', 'sourceGit': '064b1e8772f890ddd49083a96dd140b06cf78119', 'coreDigest': '2826fd6ef0106a40e253584d5fb28d1f99abeed04752f5693869aaa845ec2d03'}
class Stop(Exception):pass
def need(ok,code):
 if not ok:raise Stop(code)
def controlled(path,directory=False):
 need(not path.is_symlink() and (path.is_dir() if directory else path.is_file()) and path.stat().st_uid==0 and path.stat().st_mode&0o022==0,'PTR_PATH_NOT_CONTROLLED')
def read(path,limit=262144):
 controlled(path);need(path.stat().st_size<=limit,'PTR_METADATA_TOO_LARGE');return path.read_bytes()
def sha(raw):return hashlib.sha256(raw).hexdigest()
def run(args):
 p=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,universal_newlines=True,timeout=30)
 need(p.returncode==0,'PTR_READ_COMMAND_FAILED');return p.stdout.strip()
def component(project,service):
 ids=run(['docker','ps','--all','--quiet','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service='+service]).splitlines()
 need(len(ids)==1 and re.fullmatch('[a-f0-9]{12,64}',ids[0]),'PTR_HUB_CONTAINER_NOT_UNIQUE')
 template='{"id":{{json .Id}},"imageId":{{json .Image}},"imageRef":{{json .Config.Image}},"running":{{json .State.Running}}}'
 return json.loads(run(['docker','inspect','--format',template,ids[0]]))
def main():
 need(os.geteuid()==0,'PTR_ROOT_REQUIRED');controlled(OPS,True)
 pair_path=OPS/'paired-current.json';pair_raw=read(pair_path,16384);pair=json.loads(pair_raw)
 tag=pair.get('tag','');digest=pair.get('manifestSha256','');need(re.fullmatch('hub-runtime-[a-f0-9]{8}-[0-9]+',tag) and re.fullmatch('[a-f0-9]{64}',digest),'PTR_PAIR_FORMAT_INVALID')
 releases=OPS/'runtime-releases';controlled(releases,True);root=releases/tag;controlled(root,True);need(root.resolve()==root,'PTR_RELEASE_PATH_INVALID')
 candidates=[]
 for path in root.glob('control-*/control-manifest.json'):
  controlled(path.parent,True);need(path.parent.resolve()==path.parent,'PTR_CONTROL_PATH_INVALID');raw=read(path);value=json.loads(raw)
  if value.get('tag')==tag and value.get('imageManifestSha256')==digest:
   need(path.parent.name=='control-'+sha(raw)[:16],'PTR_CONTROL_HASH_INVALID');candidates.append((path.parent,value,sha(raw)))
 need(len(candidates)==1,'PTR_CONTROL_NOT_UNIQUE');directory,control,control_sha=candidates[0]
 raw=read(directory/'runtime-release.json');need(sha(raw)==digest,'PTR_MANIFEST_HASH_INVALID');item=control.get('files',{}).get('runtime-release.json',{});need(item.get('sha256')==digest and item.get('bytes')==len(raw),'PTR_MANIFEST_CONTROL_INVALID');manifest=json.loads(raw)
 need(manifest.get('tag')==tag and manifest.get('schema')=='researchhub-runtime-images.v1' and re.fullmatch('[a-f0-9]{64}',manifest.get('coreDigest','')),'PTR_MANIFEST_FORMAT_INVALID')
 source=manifest.get('releaseGit',manifest.get('controlGit',''));need(re.fullmatch('[a-f0-9]{40}',source) and pair.get('releaseGit')==source,'PTR_SOURCE_BINDING_INVALID')
 components={'backend':component('researchhub-backend','researchhub-api'),'frontend':component('researchhub','researchhub')}
 for kind,value in components.items():
  image=manifest.get('images',{}).get(kind,{});image_id=image.get('configId',image.get('id'))
  need(re.fullmatch('sha256:[a-f0-9]{64}',image_id or '') and value['imageId']==image_id and value['imageRef']==manifest.get(kind+'Image') and value['running'],'PTR_IMAGE_BINDING_INVALID')
 need(read(pair_path,16384)==pair_raw,'PTR_POINTER_CHANGED_DURING_READ')
 need(components=={'backend':component('researchhub-backend','researchhub-api'),'frontend':component('researchhub','researchhub')},'PTR_CONTAINER_CHANGED_DURING_READ')
 pointer={'tag':tag,'manifestSha256':digest,'sourceGit':source};baseline=all(pointer[k]==EXPECTED[k] for k in pointer) and manifest['coreDigest']==EXPECTED['coreDigest']
 print(json.dumps({'status':'hub-pair-readonly-inspected','baselineMatches':baseline,'pointer':pointer,'controlSha256':control_sha,'manifest':{'coreDigest':manifest['coreDigest'],'databaseFingerprint':manifest.get('databaseFingerprint'),'frontendImage':manifest['frontendImage'],'backendImage':manifest['backendImage']},'components':components,'pointerUnchangedDuringRead':True,'imageBindingsVerified':True,'envReads':0,'databaseReads':0,'serviceWrites':0},sort_keys=True))
if __name__=='__main__':
 try:main()
 except BaseException as e:
  print(json.dumps({'status':'stopped','code':str(e) if isinstance(e,Stop) else 'PTR_READ_UNCONFIRMED','envReads':0,'databaseReads':0,'serviceWrites':0}));raise SystemExit(1)
