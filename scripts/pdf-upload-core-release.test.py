import importlib.util,pathlib,tempfile,unittest
ROOT=pathlib.Path(__file__).resolve().parent
OLD='5ae81a684c60472a31a71bdfbde1f2b7b22f2ac7b5f7132ca278d51ded6f7222';NEW='2826fd6ef0106a40e253584d5fb28d1f99abeed04752f5693869aaa845ec2d03'
def load(name):
 s=importlib.util.spec_from_file_location(name,str(ROOT/(name+'.py')));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
artifact=load('hub-runtime-artifacts');execution=load('hub-execution-profile')
class PdfReleaseTests(unittest.TestCase):
 def test_new_core_keeps_existing_standard_capability_dependencies(self):
  required=['server/research-runtime/knowledge-module.mjs','server/research-runtime/business-execution.mjs','services/knowledge/dependencies.json','services/knowledge/parser.py','services/knowledge/embedding.py','services/knowledge/model.json','services/knowledge/run.py','services/knowledge/verify_model.py','services/knowledge/parser.Dockerfile','services/knowledge/embedding.Dockerfile','server/research-runtime/private-material-runtime.mjs','server/research-runtime/private-material-turn.mjs','deploy/opencode-runtime.json','server/research-runtime/article-runtime.mjs','server/research-runtime/article-turn.mjs','server/research-runtime/article-original-cache.mjs','server/research-runtime/queue-branches.mjs','server/hub-sources/article-asset-reader.mjs']
  with tempfile.TemporaryDirectory() as d:
   for name in required:p=pathlib.Path(d)/'hub'/name;p.parent.mkdir(parents=True,exist_ok=True);p.touch()
   self.assertIn('standard',artifact.supported_execution_profiles(d,NEW))
   for name in required:
    p=pathlib.Path(d)/'hub'/name;p.unlink();self.assertNotIn('standard',artifact.supported_execution_profiles(d,NEW),name);p.touch()
 def test_standard_accepts_only_pinned_core_and_real_dependency_configuration(self):
  saved={'HUB_EXECUTION_PROFILE':'standard','HUB_EMBEDDING_MODE':'service','KB_DOC_PARSER_URL':'http://researchhub-doc-parser:8200','KB_EMBED_URL':'http://researchhub-embed:8199'}
  self.assertEqual(execution.support({'coreDigest':NEW,'supportedExecutionProfiles':['standard']},saved)['HUB_EXECUTION_PROFILE'],'standard')
  for core,profiles in [('f'*64,['standard']),(NEW,['disabled'])]:
   with self.assertRaises(ValueError):execution.support({'coreDigest':core,'supportedExecutionProfiles':profiles},saved)
 def test_pdf_transition_is_exact_and_bidirectional_without_crossing_other_cores(self):
  old={'coreDigest':OLD};new={'coreDigest':NEW};state={'HUB_EXECUTION_PROFILE':'standard'};proof={'sourceCoreDigest':OLD,'targetCoreDigest':NEW}
  execution.core_transition(old,new,state,proof);execution.core_transition(new,old,state,proof)
  for prior,target,saved,guard in [(old,new,state,None),(old,new,{'HUB_EXECUTION_PROFILE':'disabled'},proof),(old,new,{'HUB_EXECUTION_PROFILE':'bounded-hub-knowledge-v2'},proof),(old,{'coreDigest':'f'*64},state,proof),({'coreDigest':execution.ARTICLE_CORE},new,state,proof)]:
   with self.assertRaises(ValueError):execution.core_transition(prior,target,saved,guard)
 def test_paired_controls_carry_and_prioritize_the_exact_pdf_proof(self):
  self.assertIn("control['pdfUploadCoreUpgrade']=policy['pdfUploadCoreUpgrade']",(ROOT/'hub-runtime-controls.py').read_text())
  self.assertIn("control.get('pdfUploadCoreUpgrade') or control.get('privateCoreUpgrade')",(ROOT/'hub-release-pair.py').read_text())
if __name__=='__main__':unittest.main()
