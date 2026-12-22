from unittest.mock import patch
import runpy
import unittest
from pathlib import Path
import json

probe=runpy.run_path(str(Path(__file__).with_name('report-qa-alb-metadata.py')))
function=probe['inspect']
class Check(unittest.TestCase):
    def test_no_fallback_for_other_host(self):
        with patch.object(probe['subprocess'],'check_output',return_value=b'unexpected'):
            self.assertEqual(function('test'),{'domain':'unavailable'})
    def test_no_raw_error_text(self):
        e=probe['subprocess'].CalledProcessError(1,'restricted',stderr=b'Forbidden PRIVATE')
        with patch.object(probe['subprocess'],'check_output',return_value=b'alb-demo.cn-hangzhou.alb.aliyuncsslb.com.'),patch.dict(function.__globals__,read=lambda *a: (_ for _ in ()).throw(e)):
            result=function('test')
            self.assertEqual(result['listenerCheck'],'denied')
            self.assertEqual(result['accessLogCheck'],'denied')
            self.assertNotIn('PRIVATE',json.dumps(result))
    def test_metadata_only(self):
        def get(cli,task,*args):
            return {'GetLoadBalancerAttribute':dict(LoadBalancerId='alb-demo',AccessLogConfig={'LogProject':'PRIVATE','LogStore':'PRIVATE'}),
                    'ListListeners':dict(Listeners=[dict(ListenerId='lsn-demo',LoadBalancerId='alb-demo',ListenerPort=443)]),
                    'GetListenerAttribute':dict(LoadBalancerId='alb-demo',ListenerPort=443,IdleTimeout=60,Other='PRIVATE')}[task]
        with patch.object(probe['subprocess'],'check_output',return_value=b'alb-demo.cn-hangzhou.alb.aliyuncsslb.com.'),patch.dict(function.__globals__,{'read':get}):
            self.assertEqual(function('test'),dict(domain='matched',accessLogs=True,listener={'IdleTimeout':60}))
if __name__=='__main__':
    unittest.main()
