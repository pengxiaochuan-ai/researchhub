import json
from pathlib import Path
import runpy
import subprocess
import unittest
from unittest.mock import patch
from tempfile import TemporaryDirectory

p = runpy.run_path(str(Path(__file__).with_name("report-qa-readonly-probe.py")))

class ReadonlyTest(unittest.TestCase):
    def test_platform_eligibility_and_independent_receipt_readback(self):
        js=p["NODE"]
        self.assertIn("hasPlatformOperator",js)
        self.assertIn("role:'platform_admin',status:'active',isTenantAdmin:false",js)
        self.assertIn("token_quota_reconciliation_released",js)
        self.assertIn("receiptCount",js)
        self.assertIn("equals:single.id",js)
        self.assertNotIn("passwordHash",js)
    def test_fixed_target_and_read_only(self):
        js = p['NODE']
        self.assertIn("c.identity.database!=='researchhub'",js)
        self.assertIn('readOnly:true',js)
        self.assertNotRegex(js,r'\.(?:create|delete|update|upsert|chat|executeRaw)\w*\(')
        subprocess.run(['node','--check','--input-type=module'],input=js.encode(),check=True)
    def test_paired_hold_timing_is_closed_and_redacted(self):
        js = p['NODE']
        self.assertLess(len(js), 17000)
        self.assertIn("['15:35:59.030',8480]", js)
        self.assertIn("gte:at('15:35:55'),lt:at('15:37:45')", js)
        function = js[js.index('function measured'):js.index('const at=')]
        samples = ['PRIVATE', '报告解读用量待核对 {', '报告解读用量待核对 null',
                   '报告解读用量待核对 {"stage":"PRIVATE"}',
                   '报告解读用量待核对 {"stage":"dispatch","preflightMs":14200,"providerMs":81234,"reason":"PRIVATE","firstResponseMs":-1,"httpStatus":700}',
                   '报告解读用量待核对 {"stage":"headers","httpStatus":502,"firstResponseMs":15}']
        result = subprocess.check_output(['node', '--input-type=module'],
            input=(function+'console.log(JSON.stringify('+json.dumps(samples)+'.map(measured)))').encode())
        self.assertEqual(json.loads(result), [None]*4 + [
            {'stage':'dispatch','preflightMs':14200,'providerMs':81234},
            {'stage':'headers','httpStatus':502,'firstResponseMs':15}])
    def test_backend_redaction(self):
        s=json.dumps(p['backend']('P2028 account PRIVATE_USER\nDeepSeek 返回 429: PRIVATE_PROMPT'))
        self.assertNotIn('PRIVATE',s)
        self.assertIn('provider_429',s)
    def test_proxy_times_and_redaction(self):
        with TemporaryDirectory() as root:
            root=Path(root)
            (root/'access.log').write_text('PRIVATE [22/Dec/2026:18:55:04 +0800] "POST /api/research-assets/PRIVATE/versions/1/report-qa/generate HTTP/1.1" 504 53\nPRIVATE [22/Dec/2026:12:55:04 +0800] "POST /api/research-assets/PRIVATE/versions/1/report-qa/generate HTTP/1.1" 201 5\n')
            (root/'hub.conf').write_text('server_name hub.pengxc.com;\nproxy_read_timeout 60s;\nproxy_next_upstream timeout non_idempotent;')
            with patch.object(p['pathlib'],'Path',return_value=root):
                r=p['gateway']()
            self.assertNotIn('PRIVATE',json.dumps(r))
            self.assertEqual(r['generationUTC'],[['10:55:04',504]])
            self.assertTrue(r['settings']['retry_non_idempotent'])
if __name__=='__main__':
    unittest.main()
