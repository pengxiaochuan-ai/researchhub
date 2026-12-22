import json
from pathlib import Path
import runpy
import subprocess
import unittest
from unittest.mock import patch
from tempfile import TemporaryDirectory

p = runpy.run_path(str(Path(__file__).with_name("report-qa-readonly-probe.py")))

class ReadonlyTest(unittest.TestCase):
    def test_fixed_target_and_read_only(self):
        js = p['NODE']
        self.assertIn("c.identity.database!=='researchhub'",js)
        self.assertIn('readOnly:true',js)
        self.assertNotRegex(js,r'\.(?:create|delete|update|upsert|chat|executeRaw)\w*\(')
        subprocess.run(['node','--check','--input-type=module'],input=js.encode(),check=True)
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
