// The caller must already have bound the approved selection and source to the
// current study, account and visit, and re-check that binding after decoding.
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {createReadStream,createWriteStream} from 'node:fs';
import {mkdtemp,open,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {crc32,inspectEeglabEnvelope,validEeglabName,EEGLAB_MAX_BYTES,EEGLAB_SET_MAX_BYTES} from '../eeglab/envelope.mjs';
import {AUDIO_MAX_BYTES} from '../ai-agent/session-audio-contract.mjs';
import {validConditions} from './feature-candidates.mjs';

const limits={tongue:25*1024*1024,audio:AUDIO_MAX_BYTES,eeg:EEGLAB_MAX_BYTES};
const extensionFor={tongue:'png',audio:'wav',eeg:'eeglab'};
const exclusive={flags:'wx',mode:0o600};
const number=x=>Number.isSafeInteger(x)&&x>=0;
const run=promisify(execFile);
function reject(reason='invalid_source'){
  throw Object.assign(Error('FEATURE_ORIGINAL_INVALID'),{code:'FEATURE_ORIGINAL_INVALID',reason});
}
export function validFeatureSelection(modality,c,s){
  if(!validConditions(modality,c)||!s||typeof s!=='object'||Array.isArray(s))return false;
  if(modality==='tongue'){
    if(Object.keys(s).length!==4||!['x','y','width','height'].every(k=>Object.hasOwn(s,k)&&number(s[k])))return false;
    return s.width>0&&s.height>0&&s.x+s.width<=c.width&&s.y+s.height<=c.height&&
      (s.width!==c.width||s.height!==c.height);
  }
  return Object.keys(s).length===1&&Object.hasOwn(s,'start')&&number(s.start)&&number(s.start+c.samples);
}

// Reject palettes, alpha, alternate profiles, animation and unapproved
// orientation changes before handing an RGB PNG to the existing media tool.
const chromaticities=[31270,32900,64000,33000,30000,60000,15000,6000];
function inspectPng(bytes,c){
  if(bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')reject();
  let chunks=0,pixels=0;
  const seen=new Set();
  for(let pos=8;pos+12<=bytes.length;){
    const size=bytes.readUInt32BE(pos),end=pos+8+size;
    if(++chunks>16384||end+4>bytes.length||crc32(bytes.subarray(pos+4,end))!==bytes.readUInt32BE(end))reject();
    const type=bytes.toString('latin1',pos+4,pos+8),value=bytes.subarray(pos+8,end);
    if(chunks===1&&type!=='IHDR'||type!=='IDAT'&&seen.has(type))reject();
    if(type==='IHDR'){
      if(size!==13||value.subarray(8).toString('hex')!=='0802000000')reject('unsupported_format');
      if(value.readUInt32BE()!==c.width||value.readUInt32BE(4)!==c.height)reject('invalid_conditions');
    }else if(type==='IDAT')pixels+=size;
    else if(type==='IEND'){
      if(size||!pixels||end+4!==bytes.length)reject();
      return;
    }else if(pixels||!['sRGB','gAMA','cHRM','pHYs'].includes(type))reject('unsupported_format');
    else if(type==='sRGB'&&(size!==1||value[0]>3)||
            type==='gAMA'&&(size!==4||value.readUInt32BE()!==45455)||
            type==='cHRM'&&(size!==32||chromaticities.some((x,i)=>value.readUInt32BE(4*i)!==x))||
            type==='pHYs'&&(size!==9||value[8]>1))reject('unsupported_format');
    seen.add(type);
    pos=end+4;
  }
  reject();
}
async function rgb(path,c,s){
  inspectPng(await readFile(path),c);
  const length=c.width*c.height;
  const {stdout:data}=await run('ffmpeg',['-v','error','-nostdin','-xerror','-max_alloc','268435456',
    '-threads','1','-filter_threads','1','-protocol_whitelist','file,pipe','-f','png_pipe','-i',path,
    '-map','0:v:0','-frames:v','1','-threads','1','-pix_fmt','+rgb24','-f','rawvideo','pipe:1'],{
    env:{PATH:process.env.PATH,LANG:'C'},timeout:15000,killSignal:'SIGKILL',encoding:'buffer',maxBuffer:3*length+4096
  });
  if(data.length!==3*length)reject();
  const mask=new Uint8Array(length);
  for(let y=s.y;y<s.y+s.height;y++){
    const start=y*c.width+s.x;
    mask.fill(1,start,start+s.width);
  }
  return {data,mask};
}

async function exact(fd,position,length){
  const result=Buffer.alloc(length);
  let offset=0;
  while(offset<length){
    const {bytesRead}=await fd.read(result,offset,length-offset,position+offset);
    if(!bytesRead)reject();
    offset+=bytesRead;
  }
  return result;
}
function verifyPcm(fmt,c){
  if(![16,18,40].includes(fmt.length))reject('unsupported_format');
  const tag=fmt.readUInt16LE(),bits=fmt.readUInt16LE(14),rate=fmt.readUInt32LE(4);
  if(fmt.readUInt16LE(2)!==1||![16,24].includes(bits))reject('unsupported_format');
  if(tag===0xfffe){
    if(fmt.length!==40||fmt.readUInt16LE(16)!==22||fmt.readUInt16LE(18)!==bits||
        fmt.subarray(24).toString('hex')!=='0100000000001000800000aa00389b71')reject('unsupported_format');
  }else if(tag!==1||fmt.length===40||fmt.length===18&&fmt.readUInt16LE(16)!==0)reject('unsupported_format');
  if(rate!==c.sampleRateHz||bits!==c.pcmBits)reject('invalid_conditions');
  if(fmt.readUInt16LE(12)!==bits/8||fmt.readUInt32LE(8)!==rate*bits/8)reject();
}

// Read only the selected samples. Never let an audio tool resample, trim,
// replace invalid values or downmix a recording before measuring periodicity.
async function pcm(path,c,s){
  const fd=await open(path,'r');
  try{
    const size=(await fd.stat()).size,head=await exact(fd,0,12);
    if(head.toString('latin1',0,4)!=='RIFF'||head.toString('latin1',8)!=='WAVE'||head.readUInt32LE(4)!==size-8)reject();
    let formatted=false,samples=null,chunks=0;
    const width=c.pcmBits/8;
    for(let pos=12;pos<size;){
      const header=await exact(fd,pos,8);
      const name=header.toString('latin1',0,4),length=header.readUInt32LE(4);
      pos+=8;
      if(++chunks>2048||pos+length>size)reject();
      if(name==='fmt '){
        if(formatted||length>40)reject();
        verifyPcm(await exact(fd,pos,length),c);
        formatted=true;
      }else if(name==='data'){
        if(!formatted||samples||!length||length%width)reject();
        if(s.start+c.samples>length/width)reject('invalid_window');
        samples=await exact(fd,pos+s.start*width,c.samples*width);
      }else if(!['LIST','fact','bext','JUNK','PAD ','iXML'].includes(name))reject('unsupported_format');
      pos+=length;
      if(pos<size)pos+=length%2;
    }
    if(!samples)reject();
    const data=new Float64Array(c.samples),fullScale=2**(c.pcmBits-1);
    for(let i=0;i<data.length;i++)data[i]=samples.readIntLE(i*width,width)/fullScale;
    return {data};
  }finally{await fd.close();}
}

async function brain(path,c,s,members,python){
  if(typeof python!=='string'||!python)reject('decoder_unavailable');
  const entry=fileURLToPath(new URL('./feature-decode.py',import.meta.url));
  return new Promise((resolve,fail)=>{
    const child=execFile(python,['-I','-B',entry,path],{
      encoding:'buffer',maxBuffer:8*c.samples+4096,timeout:40000,killSignal:'SIGKILL',
      env:{PATH:'/opt/homebrew/bin:/usr/bin:/bin',LANG:'en_US.UTF-8',OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1'}
    },(error,out)=>{
      clearInterval(timer);
      if(error||out?.length!==8*c.samples){
        const reason=({2:'decoder_unavailable',3:'unsupported_format',4:'invalid_conditions',5:'invalid_window'})[error?.code];
        return fail(Object.assign(Error('FEATURE_ORIGINAL_INVALID'),{code:'FEATURE_ORIGINAL_INVALID',
          reason:reason??(error?.killed||error?.code==='ENOENT'?'decoder_unavailable':'invalid_source')}));
      }
      const data=new Float64Array(c.samples);
      for(let i=0;i<c.samples;i++)data[i]=out.readDoubleLE(i*8);
      resolve({data});
    });
    let checking=false;
    const timer=setInterval(()=>{
      if(checking||!child.pid)return;
      checking=true;
      execFile('ps',['-o','rss=','-p',String(child.pid)],{timeout:1000,maxBuffer:1024},(err,rss)=>{
        checking=false;
        if(!err&&Number(rss.trim())>1024*1024)child.kill('SIGKILL');
      });
    },250);
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify({conditions:c,selection:s,members}));
  });
}

async function decode({modality,conditions:c,selection:s},prepare,{python=process.env.RH_EEGLAB_PYTHON}={}){
  if(!validConditions(modality,c))reject('invalid_conditions');
  if(!validFeatureSelection(modality,c,s))reject(modality==='tongue'?'invalid_region':'invalid_window');
  let directory;
  try{
    directory=await mkdtemp(join(tmpdir(),'rh-approved-'));
    const path=join(directory,'source');
    const members=await prepare(path);
    if(modality==='tongue')return await rgb(path,c,s);
    if(modality==='audio')return await pcm(path,c,s);
    return await brain(path,c,s,members,python);
  }catch(e){
    if(e.code==='FEATURE_ORIGINAL_INVALID')throw e;
    reject(e.code==='ENOENT'||e.code==='ENOSPC'||e.killed?'decoder_unavailable':'invalid_source');
  }finally{
    if(directory)await rm(directory,{force:true,recursive:true});
  }
}

// Independently verified members, e.g. an approved calibration sample.
export async function decodeFeatureOriginal(input,options){
  const {modality,files}=input;
  return decode(input,async path=>{
    if(!Array.isArray(files)||!files.length||files.length>(modality==='eeg'?2:1))reject();
    const selected=[...files].sort((a,b)=>Number(/\.fdt$/i.test(a.name))-Number(/\.fdt$/i.test(b.name)));
    const members=[];
    let total=0;
    for(const [i,{name,bytes}] of selected.entries()){
      const ext=modality==='eeg'?(i?'fdt':'set'):extensionFor[modality];
      if(typeof name!=='string'||!name.toLowerCase().endsWith('.'+ext)||
         modality==='eeg'&&!validEeglabName(name))reject('unsupported_format');
      if(!Buffer.isBuffer(bytes)||!bytes.length||(total+=bytes.length)>limits[modality]||
         ext==='set'&&bytes.length>EEGLAB_SET_MAX_BYTES)reject();
      await writeFile(path+(i?'.fdt':''),bytes,{flag:'wx',mode:0o600});
      members.push({name,size:bytes.length});
    }
    return members;
  },options);
}

// Production caller passes a fresh, authorised stream with the registered
// digest and byte count. Never use an archive member name as a filesystem path.
export async function decodeFeatureArchive(input,options){
  const {modality,stream,sha256,byteSize,extension}=input;
  try{
    return await decode(input,async path=>{
      if(extensionFor[modality]!==extension)reject('unsupported_format');
      if(!number(byteSize)||!byteSize||byteSize>limits[modality]||!/^[a-f0-9]{64}$/.test(sha256))reject();
      const file=modality==='eeg'?path+'.envelope':path,hash=createHash('sha256');
      let bytes=0;
      await pipeline(stream,async function*(source){
        for await(const chunk of source){
          bytes+=chunk.length;
          if(bytes>byteSize)reject();
          hash.update(chunk);yield chunk;
        }
      },createWriteStream(file,exclusive),{signal:AbortSignal.timeout(30000)});
      if(bytes!==byteSize||hash.digest('hex')!==sha256)reject();
      if(modality!=='eeg')return;
      const envelope=await inspectEeglabEnvelope(file);
      if(envelope.sha256!==sha256)reject();
      for(const {extension:ext,offset,size} of envelope.entries){
        await pipeline(createReadStream(file,{start:offset,end:offset+size-1}),
          createWriteStream(path+(ext==='fdt'?'.fdt':''),exclusive),{signal:AbortSignal.timeout(30000)});
      }
      return envelope.members;
    },options);
  }finally{stream?.destroy?.();}
}
