// Run inside the dedicated Hub entry container. The only control listener is local
// to its private tmpfs. Targets never come from request headers, paths or URLs.
import http from 'node:http';
import {lookup} from 'node:dns/promises';
import {unlinkSync} from 'node:fs';

const primary='researchhub', standby='researchhub-handoff';
const control='/tmp/hub-entry.sock';

const hop=['connection','proxy-connection','keep-alive','te','trailer','transfer-encoding','upgrade','proxy-authorization','proxy-authenticate'];
function headers(source) {
  const drop=new Set([...hop,...String(source.connection||'').toLowerCase().split(',').map(s=>s.trim())]);
  return Object.fromEntries(Object.entries(source).filter(([k])=>!drop.has(k)));
}
function unavailable(res) {
  if(res.destroyed)return;
  if(res.headersSent){res.destroy();return;}
  res.writeHead(503,{'cache-control':'no-store','content-type':'application/json; charset=utf-8','connection':'close'})
    .end(JSON.stringify({code:'HUB_ENTRY_UNAVAILABLE',message:"\u670d\u52a1\u5207\u6362\u4e2d\uff0c\u8bf7\u7a0d\u540e\u6838\u5bf9\u64cd\u4f5c\u7ed3\u679c\u3002"}));
}
export function createEntry({request=http.request,initialMode='live',queueLimit=256,deadline=40000}={}) {
  const waiting=new Set(), inFlight={primary:0,standby:0};
  function send(req,res,slot) {
    if(res.destroyed||req.aborted)return;
    inFlight[slot]++;
    const upstream=request({hostname:slot==='primary'?primary:standby,port:3000,
      method:req.method,path:req.url,headers:headers(req.headers),agent:false});
    // Never repeat a forwarded request, even if the connection closes before headers.
    upstream.on('response',r=>{
      res.writeHead(r.statusCode,headers(r.headers));
      r.on('error',()=>res.destroy());
      r.pipe(res);
    });
    upstream.on('error',()=>unavailable(res));
    upstream.on('close',()=>{inFlight[slot]--});
    upstream.setTimeout(135000,()=>upstream.destroy());
    req.on('error',()=>upstream.destroy());
    res.on('close',()=>{if(!res.writableFinished)upstream.destroy()});
    req.pipe(upstream);
  }
  let mode=initialMode;
  const server=http.createServer((req,res)=>{
    req.on('error',()=>res.destroy());
    if(!req.url?.startsWith('/')||req.url.startsWith('//')){res.writeHead(400).end();return;}
    // Only known static reads can pass while the single API/worker instance changes.
    const staticRead=['GET','HEAD'].includes(req.method)&&/^\/(?:$|\?|health(?:$|\?)|(?:pages|assets|h5)\/)/.test(req.url)
      &&!/[\\%]|\.\./.test(req.url.split('?')[0]);
    if(mode!=='drain'||staticRead){send(req,res,mode==='live'?'primary':'standby');return;}
    if(waiting.size>=queueLimit){unavailable(res);return;}
    // Pause before forwarding any bytes. An abandoned upload or action is discarded.
    const release=()=>{
      if(!waiting.delete(release))return;
      clearTimeout(timer);
      res.off('close',cancel);
      send(req,res,mode==='live'?'primary':'standby');
    };
    const cancel=()=>{waiting.delete(release);clearTimeout(timer)};
    const timer=setTimeout(()=>{cancel();unavailable(res)},deadline);
    res.once('close',cancel);
    waiting.add(release);
  });
  function command(action){
    if(['drain','bridge','live'].includes(action)){
      mode=action;
      if(mode!=='drain')for(const release of waiting)release();
    }
    return {mode,...inFlight,waiting:waiting.size};
  }
  return {server,command};
}

export async function startEntry(){
  const initialMode=await lookup(standby).then(()=>'drain',()=>'live');
  const {server,command}=createEntry({initialMode});
  try{unlinkSync(control)}catch(e){if(e.code!=='ENOENT')throw e}
  http.createServer((req,res)=>{
    res.end(JSON.stringify(command(req.method==='POST'?req.url.slice(1):'status')));
  }).listen(control);
  server.listen(3000,'0.0.0.0');
}
