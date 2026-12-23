import {useEffect,useState} from 'react';

export const root = '/platform/tokens/';
export const login = '/platform/login/';
export const encode = encodeURIComponent;

export async function request(path, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch('/api/platform' + path, {
      method: body ? 'POST' : 'GET', signal: controller.signal,
      mode:'same-origin', referrerPolicy:'same-origin', credentials:'same-origin', cache:'no-store', redirect:'error',
      headers: {Accept:'application/json', ...(body ? {'Content-Type':'application/json','X-ResearchHub-Request':'session-v1'} : {})},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 401 && path !== '/login' && path !== '/me') {
      window.dispatchEvent(new Event('platform-session-expired'));
    }
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) {
      const message = response.status === 403 ? '当前账号没有此操作权限。' :
        response.status === 401 && path === '/login' ? '管理员账号或密码不正确，请核对账号并重新输入密码。' :
        response.status >= 500 || !result ? '服务暂不可用，请稍后重试。' :
        result.message || '请求未完成，请重新核对。';
      throw Object.assign(new Error(message),{status:response.status});
    }
    return result;
  } catch (error) {
    if (error.status) throw error;
    throw new Error('连接中断，请检查网络后重试。');
  } finally { clearTimeout(timer); }
}

export function useRead(path, version=0) {
  const [retry, setRetry] = useState(0);
  const [result,setResult] = useState({});
  useEffect(() => {
    if (!path) return;
    let active=true;
    const save = state => { if (active) setResult({path,version,retry,...state}); };
    request('/tokens'+path).then(value => save({value}),error => save({error:error.message}));
    return () => { active=false; };
  },[path,version,retry]);
  const state = result.path===path && result.version===version && result.retry===retry ? result : {};
  return {...state,reload:()=>setRetry(n=>n+1)};
}

export function tokens(value) {
  return /^-?\d+$/.test(String(value)) ? BigInt(value).toLocaleString('zh-CN') : '—';
}
export function dateText(value) {
  return value && Number.isFinite(Date.parse(value)) ?
    new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}) : '—';
}
