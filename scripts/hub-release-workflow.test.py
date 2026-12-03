import pathlib,re,unittest
class WorkflowTests(unittest.TestCase):
 def test_only_finalize_never_started_allows_automatic_restore(self):
  text=pathlib.Path('.github/workflows/deploy.yml').read_text();part=text.split('      - name: Restore both previous components',1)[1];condition=re.search(r'^        if: (.*)$',part,re.M).group(1)
  def restore(finalize,apply='success',failed=True,cancelled=False):
   expression=condition.replace('always()','True').replace('failure()',str(failed)).replace('cancelled()',str(cancelled)).replace('steps.apply.outcome',repr(apply)).replace('steps.finalize.outcome',repr(finalize)).replace('&&',' and ').replace('||',' or ')
   return eval(expression,{'__builtins__':{}},{})
  self.assertTrue(restore('skipped'));self.assertTrue(restore('skipped',failed=False,cancelled=True))
  for outcome in ('success','failure','cancelled'):
   self.assertFalse(restore(outcome));self.assertFalse(restore(outcome,failed=False,cancelled=True))
  self.assertFalse(restore('skipped',apply='failure'))
 def test_no_live_unpaired_entry_remains(self):
  for file in ('hub-runtime-build.yml','rollback.yml'):self.assertFalse((pathlib.Path('.github/workflows')/file).exists())
  self.assertIn('options: [verify]',pathlib.Path('.github/workflows/hub-runtime-activate.yml').read_text())
 def test_source_refresh_and_no_automatic_database_migration(self):
  text=pathlib.Path('.github/workflows/deploy.yml').read_text();self.assertIn('refreshBackendHub',text);self.assertIn("sourceGit:process.env.GITHUB_SHA",text)
  self.assertNotRegex(text,r'(?:prisma\s+(?:migrate|db\s+push)|psql\s|run-server.py\s+(?:all|0[0-9]))')
 def test_rehearsal_never_applies_production(self):
  text=pathlib.Path('.github/workflows/deploy.yml').read_text();part=text.split('      - name: Apply both components',1)[1].split('      - name:',1)[0]
  self.assertIn("env.MODE == 'release' || env.MODE == 'rollback'",part)
 def test_retention_runs_only_after_successful_finalization_or_an_explicit_cache_job(self):
  source=pathlib.Path('.github/workflows/deploy.yml').read_text()
  automatic=source.split('      - name: Maintain the ResearchHub release cache',1)[1].split('  cache:',1)[0]
  self.assertIn("if: success() && steps.finalize.outcome == 'success'",automatic)
  self.assertIn('continue-on-error: true',automatic)
  self.assertIn('HUB_RUNTIME_ACTION: pair-cache-maintain',automatic)
  self.assertNotIn('docker image prune',source)
  self.assertIn("if: inputs.mode == 'cache-audit' || inputs.mode == 'cache-maintain'",source)
 def test_host_payload_includes_retention_and_fits_cloud_assistant(self):
  import ast,base64,os,subprocess,sys
  wrapper=pathlib.Path('scripts/run-hub-runtime-command.sh').read_text()
  producer=wrapper.split("<<'PY'\n",1)[1].split('\nPY\n',1)[0]
  for action in ('pair-release','pair-cache-audit','pair-cache-maintain'):
   env=dict(os.environ,HUB_RUNTIME_TAG='hub-runtime-abcd0123-7',
            HUB_RUNTIME_CONTROL_SHA256='a'*64,HUB_RUNTIME_ACTION=action)
   payload=subprocess.check_output([sys.executable,'-c',producer],env=env)
   self.assertLess(len(payload),24000)
   source=base64.b64decode(payload).decode().split("<<'HUB_RUNTIME_BOOTSTRAP'\n",1)[1].rsplit('\nHUB_RUNTIME_BOOTSTRAP',1)[0]
   self.assertIn('cache={}',source)
   ast.parse(source,feature_version=(3,6))
   ast.parse(pathlib.Path('scripts/hub-release-retention.py').read_text(),feature_version=(3,6))
 def test_pdf_upgrade_runs_after_private_materials_and_before_hub_refresh(self):
  text=pathlib.Path('.github/workflows/deploy.yml').read_text()
  private=text.index('if(policy.privateCoreUpgrade)');pdf=text.index('if(policy.pdfUploadCoreUpgrade)');refresh=text.index('const r=refreshBackendHub')
  self.assertLess(private,pdf);self.assertLess(pdf,refresh)
  self.assertIn("output:policy.pdfUploadCoreUpgrade?process.env.RUNNER_TEMP+'/hub-backend-private':context",text)
  self.assertIn('policy.pdfUploadCoreUpgrade?.sourceCoreDigest??policy.coreDigest',text)
if __name__=='__main__':unittest.main()
