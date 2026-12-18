"""Run the pinned methods worker on a private ephemeral loopback port."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from serve import ThreadingHTTPServer, WorkerHandler, ready_payload

if __name__ == '__main__':
    if ready_payload()[0] != 200:
        raise SystemExit(1)
    with ThreadingHTTPServer(('127.0.0.1', 0), WorkerHandler) as server:
        print(server.server_port, flush=True)
        server.serve_forever()
