"""Run the pinned OSS SDK and actual worker processes against a local multipart double."""
import importlib.util
import json
import os
from pathlib import Path
from urllib.parse import unquote
import sys
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import oss2

spec = importlib.util.spec_from_file_location('artifacts', Path(__file__).resolve().parents[1] / 'scripts/hub-runtime-artifacts.py')
artifacts = importlib.util.module_from_spec(spec)
spec.loader.exec_module(artifacts)


class LocalParts:
    bucket_name = 'synthetic-bucket'

    def __init__(self, **kwargs):
        self.root = Path(os.environ['HOME'])
        self.first = not (self.root / 'initialized').exists()
        self.barrier = threading.Barrier(8, timeout=10)

    def init_multipart_upload(self, key, headers, params):
        assert headers['x-oss-object-acl'] == 'private'
        (self.root / 'initialized').touch(exist_ok=False)
        return SimpleNamespace(upload_id='same-id')

    def list_parts(self, key, upload_id, **kwargs):
        assert upload_id == 'same-id'
        parts = [oss2.models.PartInfo(n, str(n), size=artifacts.PART)
                 for n in range(1, 9) if (self.root / str(n)).exists()]
        return SimpleNamespace(parts=parts, is_truncated=False, next_marker='')

    def upload_part(self, key, upload_id, number, data, **kwargs):
        assert upload_id == 'same-id'
        assert len(data.read()) == artifacts.PART
        if self.first:
            self.barrier.wait()
            if number == 4:
                (self.root / 'interrupted').touch()
                raise oss2.exceptions.RequestError(TimeoutError())
        (self.root / str(number)).touch(exist_ok=False)
        return SimpleNamespace(etag=str(number), crc=None)

    def complete_multipart_upload(self, key, upload_id, parts, headers):
        assert headers['x-oss-object-acl'] == 'private'
        assert upload_id == 'same-id'
        assert sorted(p.part_number for p in parts) == list(range(1, 9))
        (self.root / 'completed').touch(exist_ok=False)


class Transfer(unittest.TestCase):
    def test_sdk_copy_headers_and_head_verification_without_network(self):
        old = 'hub-runtime-aaaaaaaa-1'
        new = 'hub-runtime-bbbbbbbb-2'
        name = 'backend-image.tar.gz'
        source = artifacts.release_prefix(old) + name
        target = artifacts.release_prefix(new) + name
        store = oss2.Bucket(oss2.AnonymousAuth(), 'https://oss-cn-hangzhou.aliyuncs.com', 'synthetic-bucket')
        with tempfile.TemporaryDirectory() as directory, patch.object(store.session, 'do_request') as request:
            root = Path(directory)
            path = root / name
            path.write_bytes(b'synthetic')
            info = artifacts.file_info(path)
            prior = root / 'previous-release.json'
            prior.write_text(json.dumps({'tag': old, 'files': {name: info}}))
            (root / 'runtime-release.json').write_text(json.dumps({
                'tag': new, 'files': {name: info},
                'components': {'backend': {'built': False, 'reusedFrom': old}},
                'previousRelease': {'tag': old, 'manifestSha256': artifacts.file_info(prior)['sha256']}}))
            (root / ('previous-' + name + '.verified.json')).write_text(json.dumps({
                'key': source, 'file': info, 'etag': 'ABC-8', 'crc': 127}))
            request.return_value = SimpleNamespace(
                status=200, request_id='synthetic', read=lambda: b'',
                headers=oss2.http.CaseInsensitiveDict({'Content-Length': str(info['bytes']), 'x-oss-hash-crc64ecma': '127'}))
            self.assertTrue(artifacts.copy_reused(store, path, new))
            put, head = [call.args[0] for call in request.call_args_list]
            self.assertEqual((put.method, head.method), ('PUT', 'HEAD'))
            self.assertEqual(put.url, head.url)
            self.assertTrue(unquote(put.url).endswith('/' + target))
            self.assertEqual(unquote(put.headers['x-oss-copy-source']), '/synthetic-bucket/' + source)
            self.assertEqual(put.headers['x-oss-copy-source-if-match'], 'ABC-8')
            self.assertEqual(put.headers['x-oss-object-acl'], 'private')


    def test_eight_workers_resume_only_missing_part_across_processes(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'backend-image.tar.gz'
            with path.open('wb') as output:
                output.truncate(8 * artifacts.PART)
            # subprocess.wait(timeout=...) also sleeps. Keep that clock real.
            with patch.dict(os.environ, {'HOME': directory}), patch.object(artifacts, '__file__', __file__), patch.object(
                artifacts, 'time', wraps=artifacts.time
            ) as clock:
                clock.sleep.return_value = None
                artifacts.upload_archive(path, 'hub-runtime-12345678-1')
            clock.sleep.assert_called_once_with(2)
            self.assertTrue((path.parent / 'interrupted').exists())
            self.assertTrue((path.parent / 'completed').exists())


if __name__ == '__main__':
    if sys.argv[1:2] == ['upload-archive']:
        artifacts.bucket = LocalParts
        artifacts.main()
    else:
        unittest.main()
