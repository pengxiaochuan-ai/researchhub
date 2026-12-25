import base64,hashlib,json,gzip,pathlib,sys,subprocess
p=pathlib.Path('ops/p1')
mode='apply'
target='fdfa57d3e7c1fcb0fb33f23e784c5637'
ddl=pathlib.Path('server/research-analysis/feature-event.sql').read_text()
assert hashlib.sha256(ddl.encode()).hexdigest()=='6ada4ee6a71db8ba0d79f732cf2d134ece7216fbc561346d71dab7780f2e4f63'
schemas=json.loads(pathlib.Path('deploy/release-policy.json').read_text())['target']['managedSchemas']
node=(p/'check.mjs').read_text().replace('__MODE__',json.dumps(mode)).replace('__TARGET__',json.dumps(target)).replace('__DDL__',json.dumps(ddl)).replace('__SCHEMAS__',json.dumps(schemas))
subprocess.run(['node','--input-type=module','--check'],input=node,text=True,check=True)
host=(p/'host.py').read_text().replace('__MODE__',mode).replace('__TARGET__',target).replace('__NODE__',base64.b64encode(gzip.compress(node.encode(),mtime=0)).decode())
compile(host,'p1','exec')
script="python3 - <<'HUB_P1'\n"+host+"\nHUB_P1\n"
value=base64.b64encode(script.encode()).decode()
assert len(value)<24000
pathlib.Path(sys.argv[1]).write_text(value)
print('P1_BOUND',mode,len(value))
