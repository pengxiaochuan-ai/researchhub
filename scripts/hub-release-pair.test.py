import importlib.util,pathlib,json,hashlib,unittest,tempfile,contextlib
from unittest.mock import patch,MagicMock
s=importlib.util.spec_from_file_location('pair',str(pathlib.Path(__file__).with_name('hub-release-pair.py')));p=importlib.util.module_from_spec(s);s.loader.exec_module(p);m=p.m
class PairTests(unittest.TestCase):
 def test_missing_previous_frontend_tag_is_repaired_from_the_verified_running_image_only(self):
  tag='hub-runtime-42632489-51546310443001'
  ref='ghcr.io/pengxiaochuan-ai/pengxc-researchhub:'+tag
  expected='sha256:'+'1'*64
  previous={'tag':tag,'frontendImage':ref,'images':{'frontend':{'id':expected}}}
  for fault in ('missing','present','conflict','wrong-id','wrong-ref','foreign','stopped','arch','no-local','readback','list-failed'):
   with self.subTest(fault=fault):
    live={'Image':expected,'State':{'Running':True},'Config':{'Image':ref,'Labels':{'com.docker.compose.project':'researchhub','com.docker.compose.service':'researchhub'}}}
    if fault=='wrong-id':live['Image']='sha256:'+'2'*64
    if fault=='wrong-ref':live['Config']['Image']='unknown'
    if fault=='foreign':live['Config']['Labels']['com.docker.compose.project']='other'
    if fault=='stopped':live['State']['Running']=False
    written=[]
    def command(args):
     if args[1:3]==['image','ls']:
      self.assertEqual(args[-1],ref);self.assertIn('--no-trunc',args)
      if fault=='list-failed':raise m.Stop('HUB_RUNTIME_COMMAND_FAILED')
      return (expected if fault=='present' else 'sha256:'+'2'*64 if fault=='conflict' else '')
     if args[1:3]==['image','inspect']:
      if fault=='no-local':raise m.Stop('HUB_RUNTIME_COMMAND_FAILED')
      self.assertIn(args[3],[expected,ref])
      return json.dumps([{'Id':'invalid' if fault=='readback' and args[3]==ref else expected,
        'Architecture':'arm64' if fault=='arch' else 'amd64','Config':{'Env':[]}}])
     if args[1]=='tag':written.append(args[2:]);return ''
     raise AssertionError('unexpected docker operation')
    with patch.object(m,'command',side_effect=command):
     if fault in ('missing','present'):p.ensure_rollback_frontend(previous,live)
     else:
      with self.assertRaises(m.Stop):p.ensure_rollback_frontend(previous,live)
    self.assertEqual(written,[[expected,ref]] if fault in ('missing','readback') else [])
  for role in ('entry','standby'):self.assertIn('--pull=never',p.Handoff().args(role,ref))
 def test_execution_snapshot_keeps_dependency_refs_and_absence_without_secrets(self):
  saved={'HUB_EXECUTION_PROFILE':'disabled','HUB_KNOWLEDGE_PARSER_IMAGE':'parser:old','DATABASE_URL':'secret'}
  state=p.execution_snapshot(saved)
  self.assertEqual(state['values']['HUB_KNOWLEDGE_PARSER_IMAGE'],'parser:old')
  self.assertIn('KB_EMBED_URL',state['absent']);self.assertNotIn('DATABASE_URL',state['values'])
 def test_same_backend_does_not_skip_execution_policy_change(self):
  saved={'HUB_EXECUTION_PROFILE':m.execution.KNOWLEDGE_PROFILE}
  self.assertFalse(p.can_keep_backend(True,{'executionPolicy':{'profile':'standard'}},saved))
  self.assertTrue(p.can_keep_backend(True,{'executionPolicy':{'profile':'standard'}},{'HUB_EXECUTION_PROFILE':'standard'}))
  self.assertFalse(p.can_keep_backend(True,{'executionPolicy':{'profile':'standard','mailMode':'smtp-registration'}},{'HUB_EXECUTION_PROFILE':'standard','HUB_MAIL_MODE':'disabled'}))
 def test_dependency_health_rejects_healthy_wrong_image(self):
  refs={'HUB_KNOWLEDGE_PARSER_IMAGE':'parser:new','HUB_KNOWLEDGE_EMBED_IMAGE':'embed:new'}
  rows=[{'Id':kind,'Image':'sha256:wrong','Config':{'Image':ref,'Labels':{'com.docker.compose.project':'researchhub-backend','com.docker.compose.service':service}},'State':{'Running':True,'Health':{'Status':'healthy'}}} for kind,ref,service in [('parser','parser:new','researchhub-doc-parser'),('embedding','embed:new','researchhub-embed')]]
  with patch.object(m,'containers',return_value=rows),patch.object(m,'command',return_value='[{"Id":"sha256:expected"}]'),patch.object(p.time,'sleep'):
   with self.assertRaises(m.Stop):p.wait_knowledge(refs)
 def test_dependency_rollback_removes_only_new_owned_containers(self):
  row={'Id':'new-parser','Image':'sha256:new','Config':{'Image':'parser:new','Labels':{'com.docker.compose.project':'researchhub-backend','com.docker.compose.service':'researchhub-doc-parser'}},'State':{'Running':True}}
  with patch.object(m,'containers',side_effect=[[row],[]]),patch.object(m,'command') as command:
   p.restore_knowledge([])
   self.assertEqual(command.call_args.args[0],['docker','rm','-f','new-parser'])
 def test_failed_first_standard_restores_prior_config_presence_and_no_new_dependencies(self):
  previous={'HUB_EXECUTION_PROFILE':'disabled'};snapshot=p.execution_snapshot(previous)
  helper=MagicMock();helper.read_config.return_value={'HUB_EXECUTION_PROFILE':'standard','KB_EMBED_URL':'http://new:8199'}
  release={'backendImage':'backend:old','frontendImage':'front:old','coreDigest':m.execution.KNOWLEDGE_CORE,'executionPolicy':{'profile':'disabled'}}
  with patch.object(p,'prepare_knowledge_images',side_effect=AssertionError('rollback cannot build')),patch.object(p,'restore_knowledge') as restore,patch.object(m,'command'),patch.object(p,'wait_api'),patch.object(p,'healthy'):
   p.apply_images(helper,release,restore_execution=snapshot,restore_dependencies=[])
   restore.assert_called_once_with([])
   call=next(c for c in helper.save_config.call_args_list if c.args[0].name=='.env.prod')
   self.assertIn('KB_EMBED_URL',call.kwargs['remove_keys']);self.assertNotIn('KB_EMBED_URL',call.args[1])
 def test_standard_rollback_restores_exact_previous_dependency_images(self):
  saved={'HUB_EXECUTION_PROFILE':'standard','HUB_EMBEDDING_MODE':'service','KB_DOC_PARSER_URL':'http://parser:8200','KB_EMBED_URL':'http://embed:8199','HUB_KNOWLEDGE_PARSER_IMAGE':'parser:old','HUB_KNOWLEDGE_EMBED_IMAGE':'embed:old'}
  helper=MagicMock();helper.read_config.return_value=dict(saved,HUB_KNOWLEDGE_PARSER_IMAGE='parser:new')
  release={'backendImage':'backend:old','frontendImage':'front:old','coreDigest':m.execution.KNOWLEDGE_CORE,'executionPolicy':{'profile':'standard'},'supportedExecutionProfiles':['standard']}
  with patch.object(p,'prepare_knowledge_images',side_effect=AssertionError('rollback cannot build')),patch.object(p,'restore_knowledge') as restore,patch.object(m,'command'),patch.object(p,'wait_api'),patch.object(p,'healthy'):
   p.apply_images(helper,release,restore_execution=p.execution_snapshot(saved),restore_dependencies=[{'service':'researchhub-doc-parser'}])
   call=next(c for c in helper.save_config.call_args_list if c.args[0].name=='.env.prod')
   self.assertEqual(call.args[1]['HUB_KNOWLEDGE_PARSER_IMAGE'],'parser:old');restore.assert_called_once()
 def test_standard_apply_activates_owned_dependencies_without_rewriting_archive(self):
  saved={'HUB_EXECUTION_PROFILE':m.execution.KNOWLEDGE_PROFILE,'HUB_CHAT_ADMISSION_SHA256':'a'*64,'HUB_CHAT_ADMISSION_FILE':'/run/researchhub-admission/admission.json','HUB_CHAT_LEDGER_DIR':'/run/researchhub-ai-ledger'}
  release={'backendImage':'backend:new','frontendImage':'front:new','coreDigest':m.execution.KNOWLEDGE_CORE,'executionPolicy':{'profile':'standard'},'supportedExecutionProfiles':['standard']}
  helper=MagicMock();helper.read_config.return_value=saved
  refs={'HUB_KNOWLEDGE_PARSER_IMAGE':'owned-parser','HUB_KNOWLEDGE_EMBED_IMAGE':'owned-embed'}
  with patch.object(p,'prepare_knowledge_images',return_value=refs),patch.object(p,'wait_knowledge'),patch.object(m,'command') as command,patch.object(p,'wait_api'),patch.object(p,'healthy'):
   p.apply_images(helper,release)
   updates=[call.args[1] for call in helper.save_config.call_args_list if call.args[0].name=='.env.prod'][-1]
   self.assertEqual(updates['HUB_EXECUTION_PROFILE'],'standard');self.assertEqual(updates['HUB_EMBEDDING_MODE'],'service')
   self.assertEqual(updates['HUB_KNOWLEDGE_PARSER_IMAGE'],'owned-parser');self.assertNotIn('HUB_CHAT_LEDGER_DIR',updates);self.assertNotIn('DATABASE_URL',updates)
   self.assertTrue(any('researchhub-doc-parser' in call.args[0] for call in command.call_args_list))
 def test_apply_and_restore_bind_each_image_to_its_own_core_without_resetting_execution(self):
  helper=MagicMock()
  with patch.object(m,'command'),patch.object(p,'wait_api'),patch.object(p,'healthy'):
   for digest in (m.execution.KNOWLEDGE_CORE,m.execution.CORE):
    release={'backendImage':'backend:'+digest[:8],'frontendImage':'frontend:'+digest[:8],'coreDigest':digest}
    p.apply_images(helper,release)
    changes=[call.args[1] for call in helper.save_config.call_args_list if call.args[0].name=='.env.prod'][-1]
    self.assertEqual(changes,{'HUB_BACKEND_IMAGE':release['backendImage'],'HUB_CORE_MANIFEST_SHA256':digest})
 def exercise(self,failure=None,wrong_baseline=False,action='pair-release',drift=False):
  with tempfile.TemporaryDirectory() as d,contextlib.ExitStack() as stack:
   root=pathlib.Path(d);ops=root/'ops';package=root/'control';ops.mkdir();package.mkdir();compose=b'services:\n  researchhub:\n    image: ${RESEARCHHUB_IMAGE}\n';(ops/'docker-compose.ecs.yml').write_bytes(compose);(package/'frontend-compose.yml').write_bytes(compose);(package/'previous-frontend-compose.yml').write_bytes(compose);(package/'previous-backend-compose.yml').write_bytes(b'old-backend');(package/'backend-compose.yml').write_bytes(b'new-backend')
   def release(tag,char):return {'tag':tag,'controlGit':'a'*40,'coreDigest':'b'*64,'frontendImage':'front:'+tag,'backendImage':'back:'+tag,'images':{k:{'id':'sha256:'+char*64,'configId':'sha256:'+char*64} for k in ('frontend','backend')},'files':{'docker-compose.ecs.yml':{'sha256':hashlib.sha256(compose).hexdigest()},'researchhub.tar.gz':{'sha256':'c'*64}}}
   old=release('old','1');new=release('new','2');raw=json.dumps(old).encode();(package/'previous-release.json').write_bytes(raw);control={'paired':True,'previousBackendComposeSha256':hashlib.sha256(b'old-backend').hexdigest(),'target':{},'previousManifestSha256':hashlib.sha256(raw).hexdigest(),'imageManifestSha256':'d'*64};state={'tag':'unknown' if wrong_baseline else 'old','calls':[]};helper=MagicMock();publisher=MagicMock();
   if action=='pair-finalize':
    state['tag']='new';(package/'pair-receipt.json').write_text(json.dumps({'status':'applied'}));(package/'pair-baseline.json').write_text(json.dumps({'services':[],'tasks':{'tasks':{'old':'same'}}}))
   helper.read_config.side_effect=lambda path:{'RESEARCHHUB_IMAGE':old['frontendImage']} if path.name=='current.env' else {'HUB_BACKEND_IMAGE':old['backendImage']}
   def matches(items,release,target):
    if state['tag']!=release['tag']:raise m.Stop('HUB_PAIR_WRONG_CURRENT')
    return {},{}
   def apply(helper,release,template=None,backend_template=None,entry=None):
    self.assertTrue(callable(entry))
    if release['tag']=='old':self.assertEqual(backend_template.read_bytes(),b'old-backend')
    state['calls'].append(release['tag']);state['tag']=release['tag']
    if release['tag']=='new' and failure=='interrupt':raise SystemExit(130)
    if release['tag']=='new' and failure:raise m.Stop('HUB_PAIR_SIMULATED_API_FAILURE')
   patches=[patch.object(p,'ensure_rollback_frontend'),patch.object(p,'Handoff'),patch.object(p,'HERE',package),patch.object(p,'FRONT_TEMPLATE',package/'frontend-compose.yml'),patch.object(m,'OPS',ops),patch.object(m.os,'geteuid',return_value=0),patch.object(m,'load_release',return_value=(control,new)),patch.object(m,'helper_module',return_value=helper),patch.object(m,'plan_configuration'),patch.object(m,'containers',return_value=[]),patch.object(m,'baseline',return_value=[]),patch.object(m,'task_snapshot',return_value={'tasks':{'old':'changed' if drift else 'same'}}),patch.object(m,'canonical_image_id',return_value='sha256:'+'2'*64),patch.object(p,'back_args',return_value=['docker','compose','researchhub-api']),patch.object(m,'command',side_effect=lambda args,*a,**k:'researchhub-api' if 'researchhub-api' in args else 'researchhub'),patch.object(p,'validate_templates'),patch.object(p,'preflight_pointer',side_effect=m.Stop('HUB_PAIR_STORAGE_WRITE_NOT_AUTHORIZED') if failure=='storage' else None),patch.object(p,'healthy'),patch.object(p,'publish_pointer',publisher),patch.object(p,'pair_matches',side_effect=matches),patch.object(p,'apply_images',side_effect=apply),patch.object(p,'load_image',return_value={'Config':{'Env':[]}})]
   for item in patches:stack.enter_context(item)
   if failure or wrong_baseline or drift:
    with self.assertRaises(BaseException):p.run(action,'e'*64)
   else:p.run(action,'e'*64)
   receipt=json.loads((package/'pair-receipt.json').read_text()) if (package/'pair-receipt.json').exists() else None
   state['publishCalls']=publisher.call_count;return state,receipt
 def test_success_applies_the_pair_and_records_truthful_scope(self):
  state,receipt=self.exercise();self.assertEqual(state['calls'],['new']);self.assertEqual(receipt['status'],'applied');self.assertFalse(receipt['databaseMigrationExecuted'])
 def test_failed_api_restores_both_previous_components(self):
  state,receipt=self.exercise('api');self.assertEqual(state['calls'],['new','old']);self.assertEqual(state['tag'],'old');self.assertEqual(receipt['status'],'rolled-back')
 def test_process_interrupt_uses_the_same_paired_restore(self):
  state,receipt=self.exercise('interrupt');self.assertEqual(state['calls'],['new','old']);self.assertEqual(receipt['status'],'rolled-back')
 def test_unknown_live_pair_is_rejected_before_any_mutation(self):
  state,receipt=self.exercise(wrong_baseline=True);self.assertEqual(state['calls'],[]);self.assertIsNone(receipt)
 def test_recovery_accepts_exited_own_pair_but_never_unknown_images(self):
  release={'backendImage':'back:new','frontendImage':'front:new','images':{k:{'id':'sha256:new'} for k in ('backend','frontend')}}
  rows=[{'Image':'sha256:new','State':{'Running':False,'Status':'exited'},'Config':{'Image':ref,'Env':[],'Labels':{'com.docker.compose.project':project,'com.docker.compose.service':service}}} for ref,project,service in [('back:new','researchhub-backend','researchhub-api'),('front:new','researchhub','researchhub')]]
  p.owned_pair(rows,release);rows[0]['Image']='sha256:unknown'
  with self.assertRaises(m.Stop):p.owned_pair(rows,release)
 def test_finalize_never_advances_pointer_if_historical_tasks_changed_during_browser(self):
  state,receipt=self.exercise(action='pair-finalize',drift=True);self.assertEqual(state['publishCalls'],0);self.assertEqual(receipt['status'],'applied');self.assertEqual(state['calls'],[])
 def test_finalize_advances_only_after_persisted_baseline_matches(self):
  state,receipt=self.exercise(action='pair-finalize');self.assertEqual(state['publishCalls'],1);self.assertEqual(receipt['status'],'promoted')
 def test_missing_existing_storage_write_authority_stops_before_any_service_change(self):
  state,receipt=self.exercise('storage');self.assertEqual(state['calls'],[]);self.assertEqual(state['publishCalls'],0);self.assertIsNone(receipt)
 def test_resolved_templates_reject_workers_and_frontend_secrets_before_up(self):
  safe={'CONTROL_PLANE_ENABLED':'false','ENABLED_WORKER_KINDS':'','OFFICIAL_JOB_KINDS':'','HUB_PAID_AI_ENABLED':'false','HUB_EMBEDDING_MODE':'keyword-only','HUB_MAIL_MODE':'disabled','DATABASE_URL':'private-app','DIRECT_URL':'private-owner'};saved={'DATABASE_URL':'private-app','DIRECT_URL':'private-owner'}
  p.check_environments({'HOST':'0.0.0.0'},safe,saved)
  for key,value in [('HUB_PAID_AI_ENABLED','true'),('ENABLED_WORKER_KINDS','knowledge-chat'),('DATABASE_URL','other-db')]:
   with self.assertRaises(m.Stop):p.check_environments({},dict(safe,**{key:value}),saved)
  for key in ('DATABASE_URL','JWT_SECRET','S3_ACCESS_KEY'):
   with self.assertRaises(m.Stop):p.check_environments({key:'secret'},safe,saved)
class SessionHandoffTests(unittest.TestCase):
 def setUp(self):
  self.gate=p.Handoff()
  self.old={'images':{'backend':{'id':'old'}},'coreDigest':'a'*64}
  self.new={'images':{'backend':{'id':'new'}},'coreDigest':'b'*64}
  self.api={'Image':'old','State':{'Running':True},'Config':{'Labels':{'com.docker.compose.project':'researchhub-backend','com.docker.compose.service':'researchhub-api'},'Env':[k+'=fixture-only' for k in p.SESSION_KEYS]+['SMTP_PASS=excluded','DEEPSEEK_API_KEY=excluded']}}
 def test_image_selection_private_environment_and_network(self):
  gate=self.gate;gate.bridge='b'*64
  with patch.object(m,'command',return_value=json.dumps([{'Id':'new','Config':{'Labels':{'researchhub.session-handoff':'1'}}}])):
   gate.prepare_sessions([self.api],self.old,self.new)
  self.assertEqual(set(gate.session_env),set(p.SESSION_KEYS)|{'HUB_CORE_MANIFEST_SHA256'})
  self.assertEqual(gate.session_env['HUB_CORE_MANIFEST_SHA256'],'b'*64)
  self.assertIn('HUB_API_UPSTREAM=http://127.0.0.1:19612',gate.args('standby','front'))
  self.assertNotIn('JWT_SECRET',str(gate.args('standby','front')))
  with patch.object(m,'command',side_effect=['a'*64,'','']) as command,patch.object(gate,'session_control',return_value={'mode':'drain','reads':2}):
   gate.start_sessions()
  args,kwargs=command.call_args_list[0]
  argv=args[0]
  self.assertIn('container:'+gate.bridge,argv);self.assertNotIn('-p',argv)
  self.assertNotIn('fixture-only',str(argv));self.assertIn('JWT_SECRET',argv)
  self.assertEqual(kwargs['env']['JWT_SECRET'],'fixture-only')
  self.assertIn('HUB_CORE_MANIFEST_SHA256',argv);self.assertEqual(kwargs['env']['HUB_CORE_MANIFEST_SHA256'],'b'*64)
  self.assertIn('HUB_EXECUTION_PROFILE=disabled',argv);self.assertIn('ENABLED_WORKER_KINDS=',argv)
  self.assertIn('new',argv);self.assertIn('startSessionHandoff(createEntry)',argv[-1])
 def test_rollback_and_source_guards(self):
  gate=self.gate
  with patch.object(m,'command',side_effect=[json.dumps([{'Id':'new','Config':{}}]),json.dumps([{'Id':'old','Config':{'Labels':{'researchhub.session-handoff':'1'}}}])]):
   gate.prepare_sessions([self.api],self.old,self.new)
  self.assertEqual(gate.session_image,'old')
  self.assertEqual(gate.session_env['HUB_CORE_MANIFEST_SHA256'],'a'*64)
  with self.assertRaisesRegex(m.Stop,'SOURCE_MISMATCH'):gate.prepare_sessions([],self.old,self.new)
  self.api['Config']['Env'].pop(0)
  with self.assertRaisesRegex(m.Stop,'CONFIGURATION_MISSING'):gate.prepare_sessions([self.api],self.old,self.new)
 def test_reject_unbound_digest_before_starting_helper(self):
  with patch.object(m,'command',return_value=json.dumps([{'Id':'new','Config':{'Labels':{'researchhub.session-handoff':'1'}}}])):
   for invalid in [None,'','image-default','d'*63]:
    self.new['coreDigest']=invalid
    with self.assertRaisesRegex(m.Stop,'CORE_DIGEST'):self.gate.prepare_sessions([self.api],self.old,self.new)
    self.assertIsNone(self.gate.session_image)
 def test_no_adoption_of_unrelated_container(self):
  with patch.object(m,'containers',return_value=[{'Name':'/'+self.gate.session_name}]),patch.object(m,'command') as run:
   with self.assertRaisesRegex(m.Stop,'PREVIOUS_TRANSITION'):self.gate.begin({},'front',False)
   run.assert_not_called()
 def test_preflight_classifies_failure_without_logging_environment_or_errors(self):
  for code,oom,reason in [(78,False,'CORE_MISMATCH'),(79,False,'CONFIG_INVALID'),(137,True,'START_OOM'),(1,False,'START_FAILED')]:
   gate=p.Handoff();gate.session_env={};gate.session_image='new';gate.bridge='standby'
   state=json.dumps({'Running':False,'ExitCode':code,'OOMKilled':oom,'Error':'private error'})
   with patch.object(m,'command',side_effect=['a'*64,'',m.Stop('probe'),state]) as command:
    with self.assertRaisesRegex(m.Stop,'^HUB_SESSION_'+reason+'$'):gate.start_sessions()
    self.assertEqual(command.call_count,4)
 def test_start_failure_cleans_only_own_resources_without_redirect(self):
  gate=self.gate;gate.session_image='new'
  def fail():
   gate.session='private'
   raise m.Stop('not ready')
  with patch.object(m,'containers',return_value=[{'Name':'/'+gate.name}]),patch.object(gate,'owned',return_value='entry'),patch.object(gate,'create',return_value='standby'),patch.object(gate,'probe'),patch.object(gate,'start_sessions',side_effect=fail),patch.object(m,'command') as run:
   with self.assertRaisesRegex(m.Stop,'not ready'):gate.begin({},'front',False)
   self.assertEqual([c[0][0] for c in run.call_args_list],[['docker','start','standby'],['docker','rm','-f','private'],['docker','rm','-f','standby']])
   self.assertFalse(gate.started);self.assertIsNone(gate.bridge);self.assertIsNone(gate.session)
 def test_waiting_posts_released_only_after_verified_front(self):
  gate=self.gate;gate.session='private';gate.bridge='standby';gate.started=True
  order=[]
  def command(op):
   order.append('private/'+op)
   return dict(mode='live',reads=8,renewals=1,primary=0,waiting=0)
  with patch.object(gate,'control',side_effect=lambda op:order.append('public/'+op)),patch.object(gate,'session_control',side_effect=command),patch.object(gate,'wait_empty',side_effect=order.append),patch.object(gate,'probe',side_effect=lambda *args:order.append('healthy')),patch.object(m,'command',side_effect=lambda args:order.append(args[-1])):
   gate.redirect(False)
   gate.finish()
   self.assertEqual(order,['private/drain','public/bridge','primary','private/status','healthy','public/live','private/live','standby','private/status','private','standby'])
   self.assertFalse(gate.started)
 def test_same_backend_does_not_interpose_session_helper(self):
  gate=self.gate
  self.assertIn('HUB_API_UPSTREAM=http://researchhub-api:19612',gate.args('standby','front'))
  with patch.object(gate,'control') as control,patch.object(gate,'wait_empty'),patch.object(gate,'session_control') as helper:
   gate.redirect(True);control.assert_called_once_with('bridge');helper.assert_not_called()

if __name__=='__main__':unittest.main()
