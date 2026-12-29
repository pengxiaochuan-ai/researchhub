import {useEffect,useRef,useState} from 'react';
import {getPlatformUser} from '../../src/platform-user.js';
import {readResearchProjectRoute,createResearchProjectsClient} from '../../src/research-projects-session.js';

// Each identity change invalidates every response from the preceding session.
export function useResearchProjectAccess(onReset,{probePath,onProbeError,shouldRevalidate,pollAccess=true,pollWithRead=false,overviewFetch}={}){
 const reset=useRef(onReset);reset.current=onReset;
 const probe=useRef(probePath);probe.current=probePath;
 const probeError=useRef(onProbeError);probeError.current=onProbeError;
 const canRevalidate=useRef(shouldRevalidate);canRevalidate.current=shouldRevalidate;
 const [revision,setRevision]=useState(0),[accessError,setAccessError]=useState('');
 const identity=useRef(getPlatformUser());
 const client=useRef(null),accessLost=useRef(false);
 if(!client.current)client.current=createResearchProjectsClient({fetchImpl:overviewFetch,onAccessLost:error=>{accessLost.current=true;reset.current();setAccessError(error.message);if(error.status===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));}});
 useEffect(()=>{
  function changed(event){const next=event.detail??getPlatformUser(),previous=identity.current;identity.current=next;
   if(next.id!==previous.id||next.authenticated!==previous.authenticated||((!pollAccess||pollWithRead)&&next.authVersion!==previous.authVersion)){
    client.current.invalidate();
    accessLost.current=false;
    reset.current({initialLogin:previous.status==='checking'&&!previous.id&&next.authenticated===true});
    setAccessError(next.authenticated||pollWithRead?'':'请登录后继续。');
    setRevision(value=>value+1);
   }else if(overviewFetch&&next.overviewTicket&&next.overviewTicket!==previous.overviewTicket&&!accessLost.current){
    // A new /me round owns the read. Its subsequent role label is not a refresh.
    setRevision(value=>value+1);
   }else if(pollWithRead&&!next.authenticated&&next.status!==previous.status){
    // Anonymous, checking and unavailable may all have a null account ID.
    setRevision(value=>value+1);
   }
  }
  // The overview read already enforces current study access. Dispatch a single
  // revision instead of probing that same endpoint before rendering each update.
  function refreshOverview(){
   if(stopped||document.visibilityState!=='visible')return;
   if(identity.current.authenticated&&!accessLost.current&&canRevalidate.current?.()!==false){
    setRevision(value=>value+1);
   }
   if(pollAccess)timer=setTimeout(refreshOverview,3000);
  }
  function revalidate(){
   if(pollWithRead){
    // Restoration may emit pageshow, visibilitychange and focus together.
    clearTimeout(timer);
    if(document.visibilityState!=='visible')return;
    if(overviewFetch){
     // The session lifecycle debounces these with its own focus listener.
     window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));
     if(pollAccess)timer=setTimeout(refreshOverview,3000);
    }else timer=setTimeout(refreshOverview,32);
    return;
   }
   if(document.visibilityState==='visible'&&canRevalidate.current?.()!==false)setRevision(value=>value+1);
  }
  let stopped=false,timer;
  async function poll(){try{const page=location.pathname.match(/\/pages\/([^/]+)/)?.[1],route=readResearchProjectRoute(page,location.search),path=probe.current??(route?(route.kind==='study'?'/research-studies/'+route.id:route.kind==='creation'&&route.id?'/research-projects/'+route.id:'/research-projects/context'):null);if(path&&document.visibilityState==='visible'){await client.current.request(path);if(!stopped&&canRevalidate.current?.()!==false)setRevision(value=>value+1);}}catch(error){if(!stopped)probeError.current?.(error);}finally{if(!stopped)timer=setTimeout(poll,3000);}}
  if(pollAccess)timer=setTimeout(pollWithRead?refreshOverview:poll,3000);
  const pageRestored=event=>{if((!pollAccess||pollWithRead)&&event.persisted)revalidate();};
  window.addEventListener('pageshow',pageRestored);
  window.addEventListener('qiyan:user-change',changed);window.addEventListener('focus',revalidate);document.addEventListener('visibilitychange',revalidate);
  // Reconcile a completed identity read that arrived before this effect subscribed.
  changed({detail:getPlatformUser()});
  return()=>{stopped=true;clearTimeout(timer);client.current.invalidate();window.removeEventListener('pageshow',pageRestored);window.removeEventListener('qiyan:user-change',changed);window.removeEventListener('focus',revalidate);document.removeEventListener('visibilitychange',revalidate);};
 },[pollAccess,pollWithRead]);
 return{client:client.current,revision,accessError,identityStatus:identity.current.status,authenticated:identity.current.authenticated===true,retry:()=>{accessLost.current=false;setAccessError('');setRevision(value=>value+1);}};
}
