"""Read only the public Hub listener's timing and log availability. No identifiers in output."""
import json
import re
import subprocess
import sys

def read(cli, action, *args):
    raw = subprocess.run([cli, 'alb', action, '--region', 'cn-hangzhou', *args],
                         stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,check=True,timeout=20)
    return json.loads(raw.stdout)

def inspect(cli):
    cname = subprocess.check_output(['dig','+time=3','+tries=1','+short','hub.pengxc.com','CNAME'],timeout=6).decode().strip()
    m = re.fullmatch(r'(alb-[a-z0-9]+)\.cn-hangzhou\.alb\.aliyuncsslb\.com\.',cname)
    if not m:
        return {'domain':'unavailable'}
    alb = m[1]
    result={'domain':'matched'}
    try:
        attrs=read(cli,'GetLoadBalancerAttribute','--LoadBalancerId',alb)
        if attrs['LoadBalancerId']!=alb:
            raise ValueError()
        log=attrs.get('AccessLogConfig') or {}
        result['accessLogs']=bool(log.get('LogProject') and log.get('LogStore'))
    except Exception:
        result['accessLogs']='unavailable'
    try:
        rows=read(cli,'ListListeners','--LoadBalancerIds.1',alb,'--ListenerProtocol','HTTPS')['Listeners']
        listener,=[r for r in rows if r.get('ListenerPort')==443 and r.get('LoadBalancerId')==alb]
        if not re.fullmatch(r'lsn-[a-z0-9]+',listener['ListenerId']):
            raise ValueError()
        timing=read(cli,'GetListenerAttribute','--ListenerId',listener['ListenerId'])
        if timing.get('ListenerPort')!=443 or timing.get('LoadBalancerId')!=alb:
            raise ValueError()
        result['listener']={k:v for k,v in timing.items() if k in ('IdleTimeout','RequestTimeout','RequestTimeoutSeconds','ConnectionIdleTimeout') and type(v)==int}
    except Exception:
        result['listener']='unavailable'
    return result

if __name__=='__main__':
    try:
        print(json.dumps({'hubListener':inspect(sys.argv[1])}))
    except Exception:
        print('{"hubListener":"unavailable"}')
