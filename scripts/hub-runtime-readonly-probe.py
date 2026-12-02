import json,pathlib,itertools
def main():
 import oss2
 path=pathlib.Path('/srv/researchhub/ops/.env.release')
 if path.is_symlink() or not path.is_file() or path.stat().st_size>65536:raise ValueError('UPLOAD_CONFIG_REJECTED')
 values={}
 for line in path.read_text().splitlines():
  key,sep,value=line.partition('=')
  if sep and key in ['S3_ACCESS_KEY','S3_SECRET_KEY','S3_ENDPOINT','S3_BUCKET']:values[key]=value
 if len(values)!=4:raise ValueError('UPLOAD_KEYS_UNAVAILABLE')
 store=oss2.Bucket(oss2.Auth(values['S3_ACCESS_KEY'],values['S3_SECRET_KEY']),values['S3_ENDPOINT'],values['S3_BUCKET'],connect_timeout=10)
 tag='hub-runtime-7b4820dc-46868347347001';prefix='releases/researchhub/'+tag+'/'
 current=json.loads(store.get_object('releases/researchhub/current-release.json').read())
 objects=[]
 for name in ['researchhub.tar.gz','backend-image.tar.gz','runtime-release.json']:
  try:
   h=store.head_object(prefix+name);objects.append({'name':name,'complete':True,'bytes':h.content_length})
  except Exception as e:objects.append({'name':name,'complete':False,'status':getattr(e,'status',None)})
 uploads=[]
 try:
  for u in itertools.islice(oss2.MultipartUploadIterator(store,prefix=prefix,max_uploads=10),3):
   parts=list(itertools.islice(oss2.PartIterator(store,u.key,u.upload_id,max_parts=1000),512));uploads.append({'name':u.key[len(prefix):],'parts':len(parts),'uploadedBytes':sum(p.size for p in parts)})
 except Exception as e:uploads=[{'listStatus':getattr(e,'status',None),'kind':type(e).__name__}]
 print(json.dumps({'schema':'hub-incident-upload-readonly.v1','candidateTag':tag,'productionTag':current.get('tag'),'productionGit':current.get('releaseGit'),'objects':objects,'multipart':uploads,'writes':0,'modelCalls':0,'credentialsPrinted':False}))
if __name__=='__main__':
 try:main()
 except Exception as e:print(json.dumps({'status':'stopped','kind':type(e).__name__,'httpStatus':getattr(e,'status',None),'writes':0}));raise SystemExit(1)
