import importlib.util,pathlib,unittest,io,contextlib,hashlib
from unittest.mock import Mock,patch
def module(name):
 s=importlib.util.spec_from_file_location(name,pathlib.Path(__file__).with_name('hub-runtime-'+name+'.py'))
 m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
m=module('controls')
class NoSuchKey(Exception):status=404
class Denied(Exception):status=403
class ControlReads(unittest.TestCase):
 def setUp(self):
  self.store=Mock();self.get=self.store.get_object
  self.body=b'template';self.digest=hashlib.sha256(self.body).hexdigest()
  self.logs=io.StringIO();output=contextlib.redirect_stderr(self.logs);output.__enter__();self.addCleanup(output.__exit__,None,None,None)
  sleep=patch.object(m.time,'sleep');sleep.start();self.addCleanup(sleep.stop)
 def read(self,**kw):return m.read_control(self.store,'template',**kw)
 def test_transient(self):
  self.get.side_effect=[NoSuchKey('sentinel'),TimeoutError(),io.BytesIO(b'ok')]
  self.assertEqual(self.read(),b'ok');self.assertNotIn('sentinel',self.logs.getvalue())
 def test_missing_manifest_and_wrong_template_fail(self):
  self.get.side_effect=NoSuchKey()
  with self.assertRaises(NoSuchKey):self.read()
  self.assertEqual(self.get.call_count,4)
  with self.assertRaises(NoSuchKey):self.read(previous_copy=b'different',expected=self.digest)
 def test_matching_previous_only(self):
  self.get.side_effect=NoSuchKey()
  self.assertEqual(self.read(previous_copy=self.body,expected=self.digest),self.body)
  self.assertIn('verifiedIdentical',self.logs.getvalue())
 def test_denial_no_fallback(self):
  self.get.side_effect=Denied()
  with self.assertRaises(Denied):self.read(previous_copy=self.body,expected=self.digest)
  self.assertEqual(self.get.call_count,1)
 def test_progress_separate_from_receipt(self):
  callback=module('artifacts').upload_progress('file')
  with contextlib.redirect_stdout(io.StringIO()) as stream:
   callback(0,12);callback(1,12);callback(12,12)
  self.assertFalse(stream.getvalue());self.assertEqual(self.logs.getvalue().count('bytesSent'),2)
if __name__=='__main__':unittest.main()
