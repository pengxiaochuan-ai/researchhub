import importlib.util,pathlib,tempfile,tarfile,io,unittest,contextlib,json,os,types
from unittest.mock import patch
s=importlib.util.spec_from_file_location('m',str(pathlib.Path(__file__).with_name('hub-runtime-artifacts.py')));m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Artifacts(unittest.TestCase):
 def test_normal_capability_requires_actual_module_and_owned_dependency_sources(self):
  core='55d56847c17af69fe4616613cb46e0cdc3ae263f9d7a205f267290c504a94669'
  with tempfile.TemporaryDirectory() as directory:
   self.assertNotIn('standard',m.supported_execution_profiles(directory,core))
   previous={'supportedExecutionProfiles':['disabled','bounded-hub-knowledge-v2']}
   self.assertEqual(m.supported_execution_profiles(directory,core,previous),previous['supportedExecutionProfiles'])
   required=('server/research-runtime/knowledge-module.mjs','server/research-runtime/business-execution.mjs','services/knowledge/dependencies.json','services/knowledge/parser.py','services/knowledge/embedding.py','services/knowledge/model.json','services/knowledge/run.py','services/knowledge/verify_model.py','services/knowledge/parser.Dockerfile','services/knowledge/embedding.Dockerfile')
   for name in required:
    p=pathlib.Path(directory)/'hub'/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_text('synthetic-content')
   self.assertIn('standard',m.supported_execution_profiles(directory,core))
 def test_source_is_pinned_to_the_hub_release_prefix(self):
  for key in ['other/file.tgz','releases/aisci/a/source.tar.gz','releases/researchhub/../secret','/releases/researchhub/a/source.tar.gz']:
   with self.assertRaises(ValueError):m.source_key(key)
  self.assertEqual(m.source_key('releases/researchhub/backend-demo-20261119-a/context.tar.gz'),'releases/researchhub/backend-demo-20261119-a/context.tar.gz')
 def test_extract_rejects_paths_links_and_special_files(self):
  for name,kind in [('../outside',tarfile.REGTYPE),('/absolute',tarfile.REGTYPE),('inside',tarfile.SYMTYPE),('inside',tarfile.LNKTYPE),('inside',tarfile.CHRTYPE)]:
   with tempfile.TemporaryDirectory() as d:
    p=pathlib.Path(d)/'archive.tar'
    with tarfile.open(p,'w') as out:
     item=tarfile.TarInfo(name);item.type=kind;item.size=0;item.linkname='/outside';out.addfile(item,io.BytesIO())
    with self.assertRaises(ValueError):m.extract_context(p,pathlib.Path(d)/'target')
    self.assertFalse((pathlib.Path(d)/'outside').exists())
 def test_extract_checks_bytes_before_materializing_any_member(self):
  with tempfile.TemporaryDirectory() as d:
   p=pathlib.Path(d)/'archive.tar'
   with tarfile.open(p,'w') as out:
    item=tarfile.TarInfo('./core/package.json');body=b'{}';item.size=len(body);out.addfile(item,io.BytesIO(body))
   with self.assertRaises(ValueError):m.verify_digest(p,'0'*64)
   m.extract_context(p,pathlib.Path(d)/'target')
   self.assertEqual((pathlib.Path(d)/'target/core/package.json').read_bytes(),b'{}')
 def test_collected_frontend_artifacts_match_the_existing_release_consumer(self):
  from unittest.mock import patch
  import types,os,json
  with tempfile.TemporaryDirectory() as d:
   root=pathlib.Path(d);out=root/'release';out.mkdir();context=root/'context';context.mkdir()
   (context/'release.json').write_text(json.dumps({'coreDigest':'a'*64,'hubDigest':'b'*64}))
   for name in ('researchhub.tar.gz','backend-image.tar.gz'):(out/name).write_bytes(b'synthetic archive')
   args=types.SimpleNamespace(directory=str(out),context=str(context),tag='hub-runtime-12345678-1',source_sha='c'*64)
   with patch.dict(os.environ,{'GITHUB_SHA':'d'*40,'HUB_TENANT_SLUG':'synthetic-hub'}),patch.object(m,'image_info',return_value={'id':'sha256:'+'f'*64,'architecture':'amd64'}):m.collect(args)
   names=[line.split('  ',1)[1] for line in (out/'ARTIFACTS.sha256').read_text().splitlines()]
   self.assertEqual(names,['researchhub.tar.gz','docker-compose.ecs.yml'])
   release=json.loads((out/'runtime-release.json').read_text());self.assertIn('researchhub.tar.gz',release['files']);self.assertFalse(release['workersEnabled'])
 def test_reused_backend_keeps_its_actual_reference_without_needing_a_rebuilt_context(self):
  from unittest.mock import patch
  import types,os,json
  with tempfile.TemporaryDirectory() as d:
   root=pathlib.Path(d)
   for name in ('researchhub.tar.gz','backend-image.tar.gz'):(root/name).write_bytes(b'original artifact bytes')
   previous={'coreDigest':'a'*64,'hubDigest':'b'*64}
   args=types.SimpleNamespace(directory=d,context=str(root/'absent'),tag='hub-runtime-12345678-1',source_sha='c'*64,backend_image='researchhub-backend:original-tag',backend_release=previous)
   with patch.dict(os.environ,{'GITHUB_SHA':'d'*40,'HUB_TENANT_SLUG':'synthetic-hub'}),patch.object(m,'image_info',return_value={'id':'sha256:'+'f'*64,'architecture':'amd64'}) as inspect:m.collect(args)
   release=json.loads((root/'runtime-release.json').read_text())
   self.assertEqual(release['backendImage'],args.backend_image);self.assertEqual(release['coreDigest'],previous['coreDigest']);self.assertEqual(release['hubDigest'],previous['hubDigest']);inspect.assert_any_call(args.backend_image)
 def test_rehearsal_uses_the_actual_reused_backend_image(self):
  text=pathlib.Path('.github/workflows/deploy.yml').read_text()
  self.assertIn('HUB_FIXTURE_NODE_IMAGE: ${{ steps.prepare.outputs.backend_image }}',text)
  self.assertNotIn('HUB_FIXTURE_NODE_IMAGE: researchhub-backend:${{ env.HUB_RELEASE_TAG }}',text)
 def test_private_backend_never_exports_an_actions_cache_or_build_record(self):
  text=pathlib.Path('.github/workflows/deploy.yml').read_text()
  backend=text.split('      - name: Build changed backend',1)[1].split('      - name: Reuse unchanged backend',1)[0]
  self.assertNotIn('cache-to:',backend);self.assertNotIn('cache-from:',backend)
  self.assertIn("DOCKER_BUILD_RECORD_UPLOAD: 'false'",text)
  self.assertIn('VITE_AUTH_TENANT_SLUG=${{ env.HUB_TENANT_SLUG }}',text)
class ArtifactUploadTransport(unittest.TestCase):
 names=('researchhub.tar.gz','backend-image.tar.gz','ARTIFACTS.sha256','TAG.txt','docker-compose.ecs.yml','cloud-assistant-bootstrap.sh','ecs-release.sh','oss-release-transfer.py','SHA256SUMS','backend-compose.yml','runtime-release.json')
 tag='hub-runtime-12345678-1'
 def fixture(self,directory):
  root=pathlib.Path(directory)
  for name in self.names:(root/name).write_bytes(b'synthetic private artifact')
  return root
 def upload(self,root,sdk_upload,output=None):
  output=io.StringIO() if output is None else output;bucket=object()
  with patch.dict('sys.modules',{'oss2':types.SimpleNamespace(resumable_upload=sdk_upload)}),patch.object(m,'bucket',return_value=bucket) as create,contextlib.redirect_stdout(output):
   m.upload(types.SimpleNamespace(directory=str(root),tag=self.tag))
  return bucket,create,output.getvalue()
 def test_upload_uses_bounded_timeout_small_parts_and_private_acl(self):
  calls=[]
  with tempfile.TemporaryDirectory() as directory:
   root=self.fixture(directory)
   bucket,create,output=self.upload(root,lambda *args,**kwargs:calls.append((args,kwargs)))
   create.assert_called_once_with(connect_timeout=120)
   self.assertEqual(len(calls),len(self.names))
   for args,kwargs in calls:
    self.assertIs(args[0],bucket)
    self.assertTrue(args[1].startswith('releases/researchhub/'+self.tag+'/'))
    self.assertTrue(pathlib.Path(args[2]).is_file())
    self.assertTrue(callable(kwargs.pop('progress_callback')))
    self.assertEqual(kwargs,{'headers':{'x-oss-object-acl':'private'},'multipart_threshold':8*1024*1024,'part_size':4*1024*1024,'num_threads':2})
   result=json.loads(output);self.assertEqual(result['uploaded'],len(self.names));self.assertTrue(result['privateAcl'])
   self.assertEqual(result['manifestSha256'],m.file_info(root/'runtime-release.json')['sha256'])
 def test_nine_mib_archive_crosses_the_configured_multipart_boundary(self):
  decisions=[]
  def sdk_upload(bucket,key,path,**kwargs):
   if key.endswith('/researchhub.tar.gz'):decisions.append(pathlib.Path(path).stat().st_size>=kwargs['multipart_threshold'])
  with tempfile.TemporaryDirectory() as directory:
   root=self.fixture(directory)
   with (root/'researchhub.tar.gz').open('r+b') as file:file.truncate(9*1024*1024)
   self.upload(root,sdk_upload)
  self.assertEqual(decisions,[True])
 def test_manifest_is_uploaded_after_every_archive_and_control(self):
  keys=[]
  with tempfile.TemporaryDirectory() as directory:self.upload(self.fixture(directory),lambda bucket,key,path,**kwargs:keys.append(key.rsplit('/',1)[1]))
  self.assertEqual(keys,list(self.names))
  self.assertEqual(keys[-1],'runtime-release.json')
 def test_permission_failure_aborts_once_without_uploading_manifest(self):
  class Forbidden(Exception):status=403
  calls=[];output=io.StringIO()
  def denied(bucket,key,path,**kwargs):calls.append(key);raise Forbidden('synthetic denial')
  with tempfile.TemporaryDirectory() as directory:
   root=self.fixture(directory)
   with self.assertRaises(Forbidden):self.upload(root,denied,output)
  self.assertEqual(len(calls),1);self.assertFalse(any(key.endswith('/runtime-release.json') for key in calls));self.assertEqual(output.getvalue(),'')
 def test_timeout_has_no_outer_retry_or_false_success_receipt(self):
  calls=[];output=io.StringIO()
  def timeout(bucket,key,path,**kwargs):calls.append(key);raise TimeoutError('synthetic write timeout')
  with tempfile.TemporaryDirectory() as directory:
   with self.assertRaises(TimeoutError):self.upload(self.fixture(directory),timeout,output)
  self.assertEqual(len(calls),1);self.assertEqual(output.getvalue(),'')
 def test_incomplete_controls_never_publish_the_manifest(self):
  keys=[]
  with tempfile.TemporaryDirectory() as directory:
   root=self.fixture(directory);(root/'backend-compose.yml').unlink()
   with self.assertRaisesRegex(ValueError,'HUB_RELEASE_FILE_REJECTED'):self.upload(root,lambda bucket,key,path,**kwargs:keys.append(key))
  self.assertFalse(any(key.endswith('/runtime-release.json') for key in keys))
 def test_bucket_default_download_timeout_stays_fifteen_seconds(self):
  sdk=types.SimpleNamespace(Auth=lambda *args:object(),Bucket=unittest.mock.Mock(return_value=object()))
  env={'OSS_ACCESS_KEY':'synthetic-key','OSS_SECRET_KEY':'synthetic-secret','OSS_BUCKET':'synthetic-bucket','OSS_ENDPOINT':'https://oss-cn-hangzhou-internal.aliyuncs.com/'}
  with patch.dict('sys.modules',{'oss2':sdk}),patch.dict(os.environ,env):m.bucket()
  self.assertEqual(sdk.Bucket.call_args.kwargs,{'connect_timeout':15})
  self.assertEqual(sdk.Bucket.call_args.args[1],'https://oss-cn-hangzhou.aliyuncs.com')
 def test_upload_timeout_reaches_sdk_without_changing_endpoint_or_credentials(self):
  sdk=types.SimpleNamespace(Auth=unittest.mock.Mock(return_value=object()),Bucket=unittest.mock.Mock(return_value=object()))
  env={'OSS_ACCESS_KEY':'synthetic-key','OSS_SECRET_KEY':'synthetic-secret','OSS_BUCKET':'synthetic-bucket','OSS_ENDPOINT':'https://oss-cn-hangzhou-internal.aliyuncs.com/'}
  with patch.dict('sys.modules',{'oss2':sdk}),patch.dict(os.environ,env):m.bucket(connect_timeout=120)
  sdk.Auth.assert_called_once_with('synthetic-key','synthetic-secret')
  self.assertEqual(sdk.Bucket.call_args.kwargs,{'connect_timeout':120})
  self.assertEqual(sdk.Bucket.call_args.args[1:3],('https://oss-cn-hangzhou.aliyuncs.com','synthetic-bucket'))
if __name__=='__main__':unittest.main()
