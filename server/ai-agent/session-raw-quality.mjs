import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createWriteStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {measureEeglab} from '../../scripts/ai-session-eeglab-inspection.mjs';
import {mediaIngestFail as fail} from './session-media-ingest-contract.mjs';

export const qualityVersion='raw-technical-v1';
const finite=n=>Number.isFinite(n)&&n>=0;
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const frameSize=160*90;

// Read only these fields back from untrusted media metadata.
export function qualityValues(kind,m,i){
 if(!m||!integer(m.samples)||!m.samples)return null;
 const {samples}=m;
 if(kind==='eeg'&&samples===i.channels*i.samplesPerEpoch*i.epochCount&&integer(m.nonFinite)&&m.nonFinite<=samples){
  if(m.nonFinite)return {samples,nonFinite:m.nonFinite,constantChannels:null,rms:null};
  if(integer(m.constantChannels)&&m.constantChannels<=i.channels&&finite(m.rms))return {samples,nonFinite:0,constantChannels:m.constantChannels,rms:m.rms};
 }
 if(kind==='audio'&&samples%i.channels===0&&finite(m.peak)&&finite(m.rms)&&integer(m.fullScale)&&m.fullScale<=samples)
  return {samples,peak:m.peak,rms:m.rms,fullScale:m.fullScale};
 if(kind==='tongue'&&samples===i.width*i.height&&[m.red,m.green,m.blue].every(v=>finite(v)&&v<=255)&&typeof m.uniform==='boolean')
  return {samples,red:m.red,green:m.green,blue:m.blue,uniform:m.uniform};
 if(kind==='video'&&samples<=32&&finite(m.gray)&&m.gray<=255&&integer(m.duplicates)&&m.duplicates<samples)
  return {samples,gray:m.gray,duplicates:m.duplicates};
 return null;
}

async function decode(path,media,kind){
 const image=kind==='tongue',audio=kind==='audio',ext=media.extension;
 const mux={jpeg:'jpeg_pipe',jpg:'jpeg_pipe',png:'png_pipe',wav:'wav',mp3:'mp3',m4a:'mov',mov:'mov',mp4:'mov',webm:'matroska'}[ext];
 if(!mux)throw Error('Unsupported original');
 const output=image?['-frames:v','1','-pix_fmt','rgb24','-f','rawvideo']:
  audio?['-t','30','-c:a','pcm_f32le','-f','f32le']:
  ['-frames:v','32','-vf','scale=160:90:flags=area,format=gray','-fps_mode','passthrough','-f','rawvideo'];
 const child=spawn('ffmpeg',['-v','error','-nostdin','-xerror','-max_alloc','268435456','-threads','1',
  '-filter_threads','1','-protocol_whitelist','file,pipe','-f',mux,...(mux==='mov'?['-enable_drefs','0','-use_absolute_path','0']:[]),
  '-i',path,'-map',audio?'0:a:0':'0:v:0','-threads','1',...output,'pipe:1'],
  {stdio:['ignore','pipe','ignore'],timeout:15000,killSignal:'SIGKILL',env:{LANG:'C',PATH:process.env.PATH}});
 const done=new Promise(resolve=>{child.on('error',()=>resolve(false));child.on('close',code=>resolve(code===0));});
 const size=image?3:audio?4:frameSize;
 let first,previous,samples=0,total=0,peak=0,fullScale=0,uniform=true,duplicates=0,carry=Buffer.alloc(0);
 const rgb=[0,0,0];
 try{
  for await(const bytes of child.stdout){
   const chunk=carry.length?Buffer.concat([carry,bytes]):bytes,end=chunk.length-chunk.length%size;
   if((samples+end/size)*size>128*1024*1024)throw Error('Decode limit');
   for(let n=0;n<end;n+=size){
    if(image){
     first??=chunk.readUIntBE(n,3);
     if(uniform&&first!==chunk.readUIntBE(n,3))uniform=false;
     rgb[0]+=chunk[n];rgb[1]+=chunk[n+1];rgb[2]+=chunk[n+2];
    }else if(audio){
     const x=Math.abs(chunk.readFloatLE(n));
     if(!finite(x))throw Error('Invalid sample');
     peak=Math.max(x,peak);total+=x*x;if(x>=1)fullScale++;
    }else{
     const frame=chunk.subarray(n,n+size);
     if(previous?.equals(frame))duplicates++;
     previous=frame;
     for(const x of frame)total+=x;
    }
    samples++;
   }
   carry=chunk.subarray(end);
  }
  if(!await done||carry.length||!samples)throw Error('Decode incomplete');
 }finally{if(child.exitCode===null)child.kill('SIGKILL');}
 if(image)return {samples,red:rgb[0]/samples,green:rgb[1]/samples,blue:rgb[2]/samples,uniform};
 if(audio)return {samples,peak,rms:Math.sqrt(total/samples),fullScale};
 return {samples,gray:total/(samples*frameSize),duplicates};
}

// The verified bytes are private, temporary and never leave the existing runtime.
let active=false;
export async function measureRaw(storage,media,kind,{python=process.env.RH_EEGLAB_PYTHON}={}){
 if(active)fail('MEDIA_QUALITY_BUSY',409);
 const bytes=Number(media.byte_size);
 if(!Number.isSafeInteger(bytes)||bytes<=0||bytes>500*1024*1024)fail('MEDIA_INGEST_SOURCE_CHANGED');
 active=true;
 let directory;
 try{
  directory=await mkdtemp(join(tmpdir(),'rh-original-'));
  const path=join(directory,'source'),hash=createHash('sha256');
  let n=0;
  const stream=await storage.getStream(media.storage_key);
  await pipeline(stream,async function*(source){
   for await(const chunk of source){
    n+=chunk.length;
    if(n>bytes)fail('MEDIA_INGEST_SOURCE_CHANGED');
    hash.update(chunk);yield chunk;
   }
  },createWriteStream(path,{flags:'wx',mode:0o600}),{signal:AbortSignal.timeout(30000)});
  if(n!==bytes||hash.digest('hex')!==media.source_sha256)fail('MEDIA_INGEST_SOURCE_CHANGED');
  const result=kind==='eeg'?await measureEeglab(path,python,media.source_sha256):await decode(path,media,kind);
  const values=qualityValues(kind,result,media.inspection);
  if(!values)fail('MEDIA_QUALITY_UNAVAILABLE',503);
  return values;
 }catch(error){
  if(error.code==='MEDIA_INGEST_SOURCE_CHANGED')throw error;
  fail('MEDIA_QUALITY_UNAVAILABLE',503);
 }finally{
  active=false;
  if(directory)await rm(directory,{recursive:true,force:true});
 }
}
