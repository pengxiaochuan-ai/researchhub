import subprocess,json
image=json.loads(subprocess.check_output(['docker','image','inspect','postgres:18.7-alpine3.24']))[0]
version=subprocess.check_output(['docker','run','--rm','--network','none','--read-only','--entrypoint','pg_dump',image['Id'],'--version'],universal_newlines=True).strip()
print(json.dumps({'status':'existing-pg-client-inspected','id':image['Id'],'architecture':image['Architecture'],'os':image['Os'],'repoDigests':image.get('RepoDigests',[]),'version':version}))
