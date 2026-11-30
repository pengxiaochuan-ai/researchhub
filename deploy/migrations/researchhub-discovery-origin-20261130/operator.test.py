import unittest,importlib.util,pathlib,tempfile,json,zlib,base64,types,os
from unittest.mock import patch
path=pathlib.Path(__file__).with_name('run-production.py');spec=importlib.util.spec_from_file_location('operator_release',str(path));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Guard(unittest.TestCase):
 def test_release_mode_is_explicitly_rendered(self):
  self.assertEqual(m.MODE,"apply");self.assertRegex(m.PG_CLIENT_IMAGE,r"^sha256:[a-f0-9]{64}$")
 def test_pair_drift_rejected(self):
  good={'tag':m.EXPECTED_TAG,'manifestSha256':m.EXPECTED_MANIFEST};m.pair_check(good)
  for changed in [dict(good,tag='unknown'),dict(good,manifestSha256='a'*64)]:
   with self.assertRaisesRegex(m.Stop,'OP_PAIR_CHANGED'):m.pair_check(changed)
 def saved(self):
  return {'HUB_DATABASE_NAME':'researchhub','HUB_DATABASE_APP_ROLE':'researchhub_demo_app','HUB_DATABASE_OWNER_ROLE':'researchhub_demo_owner','HUB_DATABASE_MARKER_SHA256':m.MARKER,'DEFAULT_TENANT_ID':m.TENANT,'ALLOWED_TENANT_IDS':m.TENANT,'DEPLOYMENT_PRODUCT':'researchhub','HUB_SCHEMA_FINGERPRINT':m.EXPECTED_BEFORE,'HUB_MANAGED_SCHEMAS':'public,rh_research'}
 def test_config_scope_and_no_duplicate_schemas(self):
  helper=types.SimpleNamespace(unquote=lambda x:x);self.assertEqual(m.config_check(self.saved(),helper),['public','rh_research'])
  for key,value in [('HUB_DATABASE_NAME','aisci'),('HUB_DATABASE_APP_ROLE','aisci_app'),('HUB_SCHEMA_FINGERPRINT','x'*32),('HUB_MANAGED_SCHEMAS','public,rh_research,rh_hub_discovery'),('HUB_MANAGED_SCHEMAS','public,rh_research,rh_research')]:
   with self.assertRaises(m.Stop):m.config_check(dict(self.saved(),**{key:value}),helper)
 def test_node_transport_does_not_output_stderr_or_allow_unconfirmed_binding(self):
  payload=base64.b64encode(zlib.compress(b'console.log("synthetic");')).decode();good={'status':'discovery-origin-migrated','beforeFingerprint':m.EXPECTED_BEFORE,'afterFingerprint':'a'*32,'sqlSha256':'b'*64,'databaseCommitted':True}
  with patch.multiple(m,MODE='apply',NODE_B64=payload,SQL_SHA='b'*64,EXPECTED_AFTER='a'*32):
   with patch.object(m,'run',return_value=json.dumps(good)) as run:
    self.assertEqual(m.node_result({'Id':'synthetic-api'}),good);self.assertIn('DISCOVERY_ORIGIN_MODE=apply',run.call_args[0][0])
   for bad in [dict(good,databaseCommitted=False),dict(good,afterFingerprint='c'*32),dict(good,sqlSha256='c'*64)]:
    with patch.object(m,'run',return_value=json.dumps(bad)),self.assertRaises(m.Stop):m.node_result({'Id':'synthetic-api'})
 def test_command_failure_does_not_echo_sensitive_stderr(self):
  with patch.object(m.subprocess,'run',return_value=types.SimpleNamespace(returncode=1,stderr='DO NOT PRINT',stdout='')):
   with self.assertRaisesRegex(m.Stop,'^OP_COMMAND_FAILED$'):m.run(['mock'])
 def test_backup_destination_is_exclusive(self):
  with tempfile.TemporaryDirectory() as d:
   p=pathlib.Path(d)/'receipt.json';m.save(p,{'state':'original'})
   with self.assertRaises(FileExistsError):m.save(p,{'state':'replacement'})
   self.assertEqual(json.loads(p.read_text()),{'state':'original'});self.assertEqual(p.stat().st_mode&0o777,0o600)
 def test_only_api_replacement_is_ignored(self):
  def c(i):return {'Id':i,'Image':'image-'+i,'State':{'Status':'running'}}
  self.assertEqual(m.other_state([c('front'),c('old'),c('legacy')],'old'),m.other_state([c('front'),c('new'),c('legacy')],'new'))
  self.assertNotEqual(m.other_state([c('front'),c('old'),c('legacy')],'old'),m.other_state([c('front'),c('new')],'new'))
 def test_existing_attempt_blocks_before_mutation(self):
  with tempfile.TemporaryDirectory() as d:
   ops=pathlib.Path(d);(ops/'paired-current.json').write_text(json.dumps({'tag':m.EXPECTED_TAG,'manifestSha256':m.EXPECTED_MANIFEST}));(ops/'migrations'/'discovery-origin-20261130-v2').mkdir(parents=True)
   saved=dict(self.saved(),HUB_BACKEND_IMAGE='synthetic-image',HUB_CORE_MANIFEST_SHA256='c'*64);api={'Id':'api','Config':{'Env':[k+'='+v for k,v in saved.items()]}};fake_m=types.SimpleNamespace(containers=lambda:[api],unquote=lambda x:x);helper=types.SimpleNamespace(read_config=lambda p:saved)
   with patch.multiple(m,OPS=ops,MODE='apply',SQL_SHA='b'*64,EXPECTED_AFTER='a'*32),patch.object(m.os,'geteuid',return_value=0),patch.object(m,'controlled_file'),patch.object(m,'controlled_directory'),patch.object(m,'control',return_value=(ops,fake_m,helper,{'backendImage':'synthetic-image','coreDigest':'c'*64})),patch.object(m,'select_pair',return_value={'backend':api}),patch.object(m,'run') as run,patch.object(m,'private_backup') as backup,patch.object(m,'node_result') as node,patch.object(m,'verify_old_attempt'),patch.object(m,'reconcile_catalog'):
    with patch('builtins.print') as printed:
     with self.assertRaises(SystemExit):m.main()
     self.assertIn('OP_PREVIOUS_APPLY_MUST_BE_RECONCILED',str(printed.call_args))
    run.assert_not_called();backup.assert_not_called();node.assert_not_called()
 def test_full_container_environment_preserves_secrets_and_execution(self):
  old={'Config':{'Env':['HUB_SCHEMA_FINGERPRINT='+m.EXPECTED_BEFORE,'HUB_MANAGED_SCHEMAS=public,rh_research','SECRET=synthetic-only','HUB_MAIL_MODE=unchanged','HUB_PAID_AI_ENABLED=false','WORKER=unchanged']}}
  rows=['HUB_SCHEMA_FINGERPRINT='+'a'*32,'HUB_MANAGED_SCHEMAS=public,rh_research,rh_hub_discovery','SECRET=synthetic-only','HUB_MAIL_MODE=unchanged','HUB_PAID_AI_ENABLED=false','WORKER=unchanged']
  with patch.object(m,'EXPECTED_AFTER','a'*32):
   m.preserved_environment(old,{'Config':{'Env':rows}},['public','rh_research'])
   for changed in [rows+['EXTRA=unexpected'],[r.replace('SECRET=synthetic-only','SECRET=changed') for r in rows],[r.replace('HUB_MAIL_MODE=unchanged','HUB_MAIL_MODE=enabled') for r in rows],[r for r in rows if not r.startswith('WORKER=')]]:
    with self.assertRaises(m.Stop):m.preserved_environment(old,{'Config':{'Env':changed}},['public','rh_research'])
 def test_migration_parent_symlink_and_insecure_parent_are_rejected(self):
  with tempfile.TemporaryDirectory() as d:
   root=pathlib.Path(d);ops=root/'ops';ops.mkdir();outside=root/'outside';outside.mkdir();(ops/'migrations').symlink_to(outside,target_is_directory=True)
   with patch.object(m,'OPS',ops),patch.object(m,'controlled_directory'):
    with self.assertRaisesRegex(m.Stop,'OP_MIGRATION_PATH_ESCAPE'):m.prepare_directory()
   (ops/'migrations').unlink();(ops/'migrations').mkdir(mode=0o777);os.chmod(str(ops/'migrations'),0o777)
   with patch.object(m,'OPS',ops),self.assertRaisesRegex(m.Stop,'OP_DIRECTORY_NOT_CONTROLLED'):m.prepare_directory()
 def recovery_fixture(self,d,healthy=True,changed=False):
  def item(i,project,service,running):return {'Id':i,'Image':'sha-'+i,'Config':{'Image':'ref-'+i,'Labels':{'com.docker.compose.project':project,'com.docker.compose.service':service}},'State':{'Running':running}}
  front=item('front','researchhub','researchhub',False);api=item('api','researchhub-backend','researchhub-api',True);current=[dict(front,Id='foreign') if changed else front,api];after=[dict(front,State={'Running':True}),api];counter=[0]
  def containers():counter[0]+=1;return current if counter[0]==1 else after
  module=types.SimpleNamespace(containers=containers,api_status=lambda:'401' if healthy else 'unavailable');path=pathlib.Path(d)/'pair.json';path.write_text(json.dumps({'tag':m.EXPECTED_TAG,'manifestSha256':m.EXPECTED_MANIFEST}));return module,{'frontend':front,'backend':api},path
 def test_error_restores_only_original_front_when_api_is_healthy(self):
  with tempfile.TemporaryDirectory() as d:
   module,components,path=self.recovery_fixture(d)
   with patch.object(m,'controlled_file'),patch.object(m,'run') as run:
    result=m.recover_frontend(module,components,path,'database-result-unconfirmed');self.assertEqual(result['state'],'restored-original');self.assertFalse(result['paused']);run.assert_called_once_with(['docker','start','front'],timeout=40)
 def test_unhealthy_api_or_changed_ownership_never_blindly_restores_front(self):
  with tempfile.TemporaryDirectory() as d:
   for healthy,changed in [(False,False),(True,True)]:
    module,components,path=self.recovery_fixture(d,healthy,changed)
    with patch.object(m,'controlled_file'),patch.object(m,'run') as run:
     result=m.recover_frontend(module,components,path,'database-result-unconfirmed');self.assertNotEqual(result['state'],'restored-original');run.assert_not_called()
 def test_native_api_status_returns_string(self):
  text=pathlib.Path('scripts/hub-runtime-server.py').read_text();source=text[text.index('def api_status():'):text.index('def diagnostic(',text.index('def api_status():'))];ns={'subprocess':types.SimpleNamespace(PIPE=-1,run=lambda *a,**kw:types.SimpleNamespace(returncode=0,stdout=b'401'))};exec(source,ns);self.assertEqual(ns['api_status'](),'401');self.assertIsInstance(ns['api_status'](),str)
 def test_backup_client_refuses_old_pg_dump_even_if_image_digest_matches(self):
  ref='sha256:'+'d'*64;meta=json.dumps([{'Id':ref,'Architecture':'amd64','Os':'linux','RepoDigests':[]}])
  with patch.object(m,'PG_CLIENT_IMAGE',ref),patch.object(m,'run',side_effect=[meta,'pg_dump (PostgreSQL) 13.23']):
   with self.assertRaisesRegex(m.Stop,'OP_BACKUP_CLIENT_VERSION_MISMATCH'):m.backup_client()
  with patch.object(m,'PG_CLIENT_IMAGE',ref),patch.object(m,'run',side_effect=[meta,'pg_dump (PostgreSQL) 18.3 (Debian fixture)']):self.assertIn('18.3',m.backup_client())
 def test_failed_v1_is_preserved_and_only_known_zero_ddl_state_permits_v2(self):
  with tempfile.TemporaryDirectory() as d:
   ops=pathlib.Path(d);parent=ops/'migrations';old=parent/'discovery-origin-20261130';old.mkdir(parents=True);pair={'tag':m.EXPECTED_TAG,'manifestSha256':m.EXPECTED_MANIFEST};(ops/'.env.prod').write_bytes(b'synthetic-only');(old/'env.before').write_bytes(b'synthetic-only');(old/'pair.before').write_text(json.dumps(pair));(old/'before.dump').write_bytes(b'');(old/'intent.json').write_text(json.dumps({'sqlSha256':'b'*64,'pair':pair,'beforeFingerprint':m.EXPECTED_BEFORE,'afterFingerprint':'a'*32}));(old/'failure-1.json').write_text(json.dumps({'phase':'guard','code':'OP_COMMAND_FAILED','frontendRecovery':{'state':'not-paused'}}))
   with patch.multiple(m,OPS=ops,SQL_SHA='b'*64,EXPECTED_AFTER='a'*32),patch.object(m,'controlled_directory'),patch.object(m,'controlled_file'):
    self.assertEqual(m.verify_old_attempt(parent),old)
    (old/'database-attempt.json').write_text('{}')
    with self.assertRaisesRegex(m.Stop,'OP_OLD_ATTEMPT_STATE_UNKNOWN'):m.verify_old_attempt(parent)
    (old/'database-attempt.json').unlink();(old/'before.dump').write_bytes(b'partial-backup')
    with self.assertRaisesRegex(m.Stop,'OP_OLD_BACKUP_NOT_EMPTY'):m.verify_old_attempt(parent)
 def test_readonly_reconcile_rejects_any_schema_or_catalog_drift(self):
  valid={'fingerprint':m.EXPECTED_BEFORE,'has_schema':False,'has_origin':False,'has_function':False,'database':'researchhub','marker':m.MARKER}
  with patch.object(m,'run',return_value=json.dumps(valid)):m.reconcile_catalog({'Id':'api'})
  for drift in [dict(valid,has_schema=True),dict(valid,fingerprint='0'*32),dict(valid,database='aisci')]:
   with patch.object(m,'run',return_value=json.dumps(drift)),self.assertRaisesRegex(m.Stop,'OP_LIVE_ZERO_DDL_NOT_CONFIRMED'):m.reconcile_catalog({'Id':'api'})
 def test_backup_mounts_only_passfile_and_dump_then_restores_all_offline(self):
  with tempfile.TemporaryDirectory() as d:
   directory=pathlib.Path(d);commands=[]
   def passfile(path,cfg):p=path/'pgpass';p.write_text('synthetic');return p
   helper=types.SimpleNamespace(check_url=lambda *a:({'host':'synthetic.invalid'},'synthetic-pass'),query=lambda *a:[{'bytes':1024,'serverVersion':'180003'}],base=types.SimpleNamespace(write_passfile=passfile));module=types.SimpleNamespace(unquote=lambda x:x)
   def run(args,**kwargs):
    commands.append(args)
    if 'pg_dump' in args:(directory/'dump'/'before.dump').write_bytes(b'custom-fixture')
    if '--list' in args:return ';     dbname: researchhub\n1; 0 1 TABLE DATA rh_research project_intent owner'
    return ''
   with patch.object(m,'backup_client',return_value='pg_dump (PostgreSQL) 18.3'),patch.object(m,'controlled_directory'),patch.object(m.shutil,'disk_usage',return_value=types.SimpleNamespace(free=100*1024**3)),patch.object(m,'run',side_effect=run):
    receipt=m.private_backup(directory,{'DIRECT_URL':'synthetic'},helper,module)
   self.assertTrue(receipt['readAllVerified']);self.assertEqual(len(commands),3);self.assertIn('--network',commands[1]);self.assertIn('none',commands[1]);self.assertIn('--file=/dev/null',commands[2]);self.assertTrue(all('env.before' not in str(c) for c in commands));self.assertNotIn('synthetic-pass',str(commands))
 def test_resident_backup_image_missing_fails_without_pull_or_tag(self):
  with patch.object(m,'run',side_effect=m.Stop('OP_COMMAND_FAILED')) as run:
   with self.assertRaisesRegex(m.Stop,'OP_BACKUP_RESIDENT_IMAGE_MISSING'):m.backup_client()
   self.assertEqual(run.call_count,1);self.assertEqual(run.call_args[0][0][:3],['docker','image','inspect'])
 def test_wrong_resident_config_id_is_rejected_without_a_version_run(self):
  meta=json.dumps([{'Id':'sha256:'+'0'*64,'Architecture':'amd64','Os':'linux'}])
  with patch.object(m,'run',return_value=meta) as run:
   with self.assertRaisesRegex(m.Stop,'OP_BACKUP_IMAGE_MISMATCH'):m.backup_client()
   self.assertEqual(run.call_count,1)
if __name__=='__main__':unittest.main()
