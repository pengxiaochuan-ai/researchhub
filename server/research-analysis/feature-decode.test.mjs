import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {createEeglabEnvelope} from '../../src/eeglab-envelope.js';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32} from '../eeglab/envelope.mjs';
import {measureFeatureCandidate} from './feature-candidates.mjs';
import {decodeFeatureOriginal,decodeFeatureArchive,validFeatureSelection} from './feature-decode.mjs';

const common={protocolId:'V1',deviceId:'synthetic'};
const tongue={...common,width:4,height:2,colorSpace:'sRGB',calibrationId:'chart',regionRule:'box'};
const audio={...common,sampleRateHz:16000,samples:1600,lowHz:100,highHz:400,
  segmentRule:'steady',inputUnit:'FS',pcmBits:16,maxRelativeDifference:.001,taskId:'sine'};
const eeg={...common,sampleRateHz:256,samples:256,lowHz:8,highHz:12,segmentRule:'clean',
  inputUnit:'µV',leadId:'Cz',referenceId:'M1',stateId:'rest',preprocessingId:'original'};
const rect={x:1,y:0,width:2,height:2};
const original=(modality,conditions,selection,name,bytes)=>decodeFeatureOriginal({modality,conditions,selection,files:[{name,bytes}]});
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const archive=(modality,conditions,selection,extension,bytes,override={})=>decodeFeatureArchive({
  modality,conditions,selection,extension,stream:Readable.from([bytes.subarray(0,5),bytes.subarray(5)]),
  byteSize:bytes.length,sha256:digest(bytes),...override
});
const rejected=(p,reason)=>assert.rejects(p,{code:'FEATURE_ORIGINAL_INVALID',reason});

test('06.4 | only explicit bounded regions and sample offsets are selectable',()=>{
  assert(validFeatureSelection('tongue',tongue,rect));
  for(const selection of [null,{...rect,x:-1},{...rect,y:1},{...rect,x:0,width:4},{...rect,width:0},
    {...rect,height:1.5},{...rect,label:'unapproved'}])assert.equal(validFeatureSelection('tongue',tongue,selection),false);
  assert(validFeatureSelection('audio',audio,{start:0}));
  assert(validFeatureSelection('eeg',eeg,{start:256}));
  for(const selection of [{start:NaN},{start:-1},{start:1.2},{start:Number.MAX_SAFE_INTEGER},{start:1,channel:1}])
    assert.equal(validFeatureSelection('eeg',eeg,selection),false);
  assert.equal(validFeatureSelection('eeg',{...eeg,inputUnit:'mV'},{start:0}),false);
});

function chunk(type,data){
  const buf=Buffer.alloc(12+data.length);
  buf.writeUInt32BE(data.length);buf.write(type,4);data.copy(buf,8);
  buf.writeUInt32BE(crc32(buf.subarray(4,-4)),buf.length-4);
  return buf;
}
function chart(type=2,extra=[]){
  const header=Buffer.from([0,0,0,4,0,0,0,2,8,type,0,0,0]);
  const rows=[[255,40,120,255],[255,80,100,255]].flatMap(row=>[0,...row.flatMap(v=>[v,3,7])]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),...extra,
    chunk('IDAT',deflateSync(Buffer.from(rows))),chunk('IEND',Buffer.alloc(0))]);
}

test('06.4 | archived RGB chart preserves pixels and limits the mean to the selected rectangle',async()=>{
  const bytes=chart();
  const {data,mask}=await archive('tongue',tongue,rect,'png',bytes);
  assert.deepEqual([...mask],[0,1,1,0,0,1,1,0]);
  assert.equal(data[0],255);assert.equal(data[1],3);assert.equal(data[2],7);
  const result=measureFeatureCandidate('tongue',tongue,data,mask);
  assert.equal(result.value,(40+120+80+100)/4);
  assert.equal(result.selected,4);assert.equal(result.maskHash,digest(mask));
  assert.deepEqual(await original('tongue',tongue,rect,'x.png',bytes),{data,mask});
  await rejected(archive('tongue',tongue,rect,'png',bytes,{sha256:'0'.repeat(64)}),'invalid_source');
  await rejected(archive('tongue',tongue,rect,'png',bytes,{byteSize:bytes.length-1}),'invalid_source');
  await rejected(archive('tongue',{...tongue,width:5},rect,'png',bytes),'invalid_conditions');
  await rejected(archive('tongue',tongue,{...rect,width:4,x:0},'png',bytes),'invalid_region');
  await rejected(archive('tongue',tongue,rect,'png',chart(6)),'unsupported_format');
  await rejected(archive('tongue',tongue,rect,'png',chart(2,[chunk('tRNS',Buffer.alloc(6))])),'unsupported_format');
  bytes[bytes.length-1]^=1;
  await rejected(archive('tongue',tongue,rect,'png',bytes),'invalid_source');
});

function wave(bits,extensible=false){
  const b=bits/8,n=3200,fmt=extensible?40:16,first=28+fmt;
  const buf=Buffer.alloc(first+b*n);
  buf.write('RIFF');buf.writeUInt32LE(buf.length-8,4);buf.write('WAVEfmt ',8);buf.writeUInt32LE(fmt,16);
  buf.writeUInt16LE(extensible?65534:1,20);buf.writeUInt16LE(1,22);buf.writeUInt32LE(16000,24);
  buf.writeUInt32LE(16000*b,28);buf.writeUInt16LE(b,32);buf.writeUInt16LE(bits,34);
  if(extensible){
    buf.writeUInt16LE(22,36);buf.writeUInt16LE(bits,38);buf.writeUInt32LE(4,40);
    Buffer.from('0100000000001000800000aa00389b71','hex').copy(buf,44);
  }
  buf.write('data',first-8);buf.writeUInt32LE(b*n,first-4);
  for(let i=0;i<n;i++){
    const raw=Math.round(Math.sin(2*Math.PI*i/(i<1600?80:64))*2**(bits-2));
    buf.writeIntLE(raw,first+b*i,b);
  }
  return buf;
}

test('06.4 | WAV 16 and extensible 24-bit PCM return the selected period in Hz, not RMS',async()=>{
  for(const bits of [16,24]){
    const c={...audio,pcmBits:bits},bytes=wave(bits,bits===24);
    for(const [start,f0] of [[0,200],[1600,250]]){
      const {data}=await archive('audio',c,{start},'wav',bytes);
      assert(data instanceof Float64Array);
      assert.equal(data.length,1600);
      assert.equal(data[16000/f0/4],.5);
      assert.equal(data[16000/f0*3/4],-.5);
      const receipt=measureFeatureCandidate('audio',c,data);
      assert.equal(receipt.value,f0);assert.equal(receipt.unit,'Hz');
    }
    await rejected(original('audio',c,{start:1601},'x.wav',bytes),'invalid_window');
    await rejected(original('audio',{...c,sampleRateHz:8000},{start:0},'x.wav',bytes),'invalid_conditions');
    await rejected(original('audio',{...c,pcmBits:bits===24?16:24},{start:0},'x.wav',bytes),'invalid_conditions');
    await rejected(original('audio',c,{start:0},'x.wav',bytes.subarray(0,-1)),'invalid_source');
    bytes.writeUInt16LE(2,22);
    await rejected(original('audio',c,{start:0},'x.wav',bytes),'unsupported_format');
  }
});

test('06.4 | stop on interrupted, unsupported or oversized sources; never return partial pixels or samples',async()=>{
  const bytes=chart(),stream=Readable.from((async function*(){
    yield bytes.subarray(0,16);
    throw Error('storage unavailable');
  })());
  await rejected(archive('tongue',tongue,rect,'png',bytes,{stream}),'invalid_source');
  assert(stream.destroyed);
  await rejected(archive('tongue',tongue,rect,'jpg',bytes),'unsupported_format');
  await rejected(archive('tongue',tongue,rect,'png',bytes,{byteSize:25*1024*1024+1}),'invalid_source');
  await rejected(archive('tongue',tongue,rect,'png',chart(2,[chunk('iCCP',Buffer.alloc(8))])),'unsupported_format');
  const changed=wave(16);changed.writeUInt32LE(1,28);
  await rejected(archive('audio',audio,{start:0},'wav',changed),'invalid_source');
  const wrong=wave(24,true);wrong[44]=3;
  await rejected(archive('audio',{...audio,pcmBits:24},{start:0},'wav',wrong),'unsupported_format');
  const constant=wave(16);constant.fill(0,44);
  const {data}=await archive('audio',audio,{start:0},'wav',constant);
  const receipt=measureFeatureCandidate('audio',audio,data);
  assert.deepEqual([receipt.state,receipt.reason,Object.hasOwn(receipt,'value')],['failed','constant_signal',false]);
});

const createSet=String.raw`
import numpy as np
import sys
from pathlib import Path
from scipy.io import savemat
out = Path(sys.argv[1])
def wave(amplitude, hz):
    return amplitude * np.sin(2*np.pi*hz*np.arange(256)/256)
# Off-band, offset and independent second lead must not leak into a window.
channel = np.r_[wave(4,10) + wave(15,12), wave(6,8)] + 12
data=np.asarray([channel, np.tile(wave(8,9),2)], dtype='<f4')
data.T.tofile(out/'sample.fdt')
def save(name, data, leads=('Cz','Fz'), unit='µV', epochs=1, nested=True):
    locations=np.array([(x,unit) for x in leads],dtype=[('labels','O'),('unit','O')])
    fields=dict(nbchan=2,pnts=512,srate=256,trials=epochs,chanlocs=locations,ref='M1',data=data)
    savemat(str(out/name),dict(EEG=fields) if nested else fields,do_compression=True)
save('inline.set',data)
save('pair.set','sample.fdt',nested=False)
save('badunit.set',data,unit='mV')
save('emptyunit.set',data,unit='')
save('duplicate.set',data,leads=('Cz','cz'))
save('epoch.set',data,epochs=2)
save('wrong.set',data.T)
data[0,34]=np.nan
save('nonfinite.set',data)
`;

async function withEEG(check){
  const dir=await mkdtemp(join(tmpdir(),'rh-decode-test-'));
  try{
    execFileSync(process.env.RH_EEGLAB_PYTHON,['-I','-B','-c',createSet,dir],{timeout:15000});
    const file=async name=>({name,bytes:await readFile(join(dir,name))});
    await check(file);
  }finally{await rm(dir,{force:true,recursive:true});}
}
async function bundle(...files){
  const envelope=await createEeglabEnvelope(files.map(({name,bytes})=>new File([bytes],name)));
  return Buffer.from(await envelope.arrayBuffer());
}
const pythonOptions={skip:!process.env.RH_EEGLAB_PYTHON&&'requires the configured EEGLAB Python'};

test('06.4 | inline and original SET/FDT archives agree for selected leads and sample windows',pythonOptions,()=>withEEG(async file=>{
  const single=await file('inline.set'),pair=await file('pair.set'),companion=await file('sample.fdt');
  const embedded=await bundle(single),external=await bundle(pair,companion);
  for(const [c,start,power] of [[eeg,0,8],[eeg,256,18],[{...eeg,leadId:'Fz'},0,32]]){
    const actual=await archive('eeg',c,{start},'eeglab',external);
    assert.deepEqual(await archive('eeg',c,{start},'eeglab',embedded),actual);
    const receipt=measureFeatureCandidate('eeg',c,actual.data);
    assert.equal(receipt.unit,'µV²');
    assert(Math.abs(receipt.value-power)<1e-5,JSON.stringify(receipt));
    assert.equal(receipt.inputHash,digest(actual.data));
  }
  const viaMembers=await decodeFeatureOriginal({modality:'eeg',conditions:eeg,
    selection:{start:0},files:[companion,pair]});
  assert.deepEqual(viaMembers,await archive('eeg',eeg,{start:0},'eeglab',embedded));
  await rejected(archive('eeg',eeg,{start:0},'eeglab',await bundle(single,companion)),'invalid_source');
  await rejected(archive('eeg',eeg,{start:0},'eeglab',await bundle(pair,
    {...companion,bytes:companion.bytes.subarray(4)})),'invalid_source');
  const broken=Buffer.from(external);broken[45]^=1;
  await rejected(archive('eeg',eeg,{start:0},'eeglab',broken),'invalid_source');
  await rejected(archive('eeg',eeg,{start:0},'eeglab',await bundle(pair)),'invalid_source');
  await rejected(archive('eeg',eeg,{start:0},'eeglab',await bundle(pair,{...companion,name:'other.fdt'})),'invalid_source');
}));

test('06.4 | EEG refuses ambiguous leads, wrong unit or binding, and records invalid samples without imputation',pythonOptions,()=>withEEG(async file=>{
  const single=await file('inline.set');
  const read=(f,c=eeg,start=0,options)=>decodeFeatureOriginal({modality:'eeg',conditions:c,selection:{start},files:[f]},options);
  for(const key of [{leadId:'cz'},{leadId:'Pz'},{sampleRateHz:128},{referenceId:'M2'}])
    await rejected(read(single,{...eeg,...key}),'invalid_conditions');
  for(const name of ['badunit','emptyunit','duplicate'])await rejected(read(await file(name+'.set')),'invalid_conditions');
  await rejected(read(await file('epoch.set')),'unsupported_format');
  await rejected(read(await file('wrong.set')),'invalid_source');
  await rejected(read(single,eeg,257),'invalid_window');
  await rejected(read(single,eeg,0,{python:'/missing/rh-python'}),'decoder_unavailable');
  const {data}=await read(await file('nonfinite.set'));
  assert(Number.isNaN(data[34]));
  const receipt=measureFeatureCandidate('eeg',eeg,data);
  assert.deepEqual([receipt.state,receipt.reason,Object.hasOwn(receipt,'value')],['failed','non_finite',false]);
}));
