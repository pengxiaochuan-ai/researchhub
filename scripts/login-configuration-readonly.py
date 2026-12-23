"""Time the public route and the existing Hub entry, never use credentials."""
import datetime
import http.client
import json
import time


def measure(route, path):
    host = 'hub.pengxc.com'
    client = (http.client.HTTPSConnection(host, timeout=4) if route == 'public'
              else http.client.HTTPConnection('127.0.0.1', 8083, timeout=4))
    start = time.monotonic()
    row = {'route': route, 'target': 'session' if path.startswith('/api/') else 'page'}
    try:
        client.connect()
        row['connectedMs'] = round((time.monotonic() - start) * 1000)
        client.request('GET', path, headers={'Host': host, 'Connection': 'close'})
        result = client.getresponse()
        row['status'] = result.status
        result.read(262144)
    except (OSError, http.client.HTTPException) as err:
        row['failure'] = type(err).__name__
    finally:
        client.close()
    row['totalMs'] = round((time.monotonic() - start) * 1000)
    return row


def main():
    start = time.monotonic()
    data = {'at': datetime.datetime.utcnow().isoformat() + 'Z', 'samples': []}
    for _ in range(6):
        for path in ('/api/auth/me', '/pages/s11/'):
            for route in ('entry', 'public'):
                if time.monotonic() - start < 35:
                    data['samples'].append(measure(route, path))
        time.sleep(1)
    print(json.dumps(data, separators=(',', ':')))


if __name__ == '__main__':
    main()
