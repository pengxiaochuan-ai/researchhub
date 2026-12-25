// Run explicitly with the project's pinned EEGLAB interpreter. Outputs contain
// synthetic receipt hashes and reference results only, never the input arrays.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {measureFeatureCandidate as measure} from '../server/research-analysis/feature-candidates.mjs';

const python=process.env.RH_EEGLAB_PYTHON;
assert(python,'RH_EEGLAB_PYTHON required');
const reference=JSON.parse(execFileSync(python,['-I',fileURLToPath(new URL('./fixtures/feature-calibration-reference.py',import.meta.url))],
  {timeout:30000,encoding:'utf8'}));
const settings={
  tongue:{deviceId:'camera',protocolId:'synthetic',width:4,height:2,colorSpace:'sRGB',
    calibrationId:'synthetic-srgb',regionRule:'primaries'},
  audio:{deviceId:'recorder',protocolId:'synthetic',sampleRateHz:44100,samples:4410,
    segmentRule:'first',taskId:'vectors',lowHz:80,highHz:360,inputUnit:'FS',pcmBits:24,maxRelativeDifference:.001},
  eeg:{deviceId:'eeg',protocolId:'synthetic',sampleRateHz:256,samples:512,
    segmentRule:'first',leadId:'channel1',referenceId:'simulated',stateId:'test',
    lowHz:8,highHz:13,inputUnit:'µV',preprocessingId:'explicit'},
};
const output={synthetic:true,approvedOperators:false,versions:reference.versions,inspection:reference.eeg.inspection};
for(const [kind,c] of Object.entries(settings)) {
  const {sample,reference:value,mask}=reference[kind];
  const bytes=Buffer.from(sample,'base64');
  const data=kind==='tongue'?bytes:Float64Array.from({length:c.samples},(_,i)=>bytes.readDoubleLE(i*8));
  const receipt=measure(kind,c,data,mask&&Buffer.from(mask,'base64'));
  assert.equal(receipt.state,'measured');
  const error=Math.abs(receipt.value-value),tolerance=kind==='eeg'?1e-10:0;
  assert.ok(error<=tolerance,kind+' exceeds synthetic fixture tolerance');
  output[kind]={receipt,reference:value,error,tolerance};
  if(kind==='audio') {
    const {lag,knownHz,dominantHz}=reference.audio;
    const trueError=Math.abs(knownHz-receipt.value);
    const toleranceHz=c.sampleRateHz/(lag-.5)-c.sampleRateHz/lag;
    assert.equal(receipt.lag,lag);
    assert.notEqual(receipt.value,dominantHz);
    assert.ok(trueError<=toleranceHz);
    output.audio.tone={knownHz,dominantHz,trueError,toleranceHz};
  }
}
console.log(JSON.stringify(output,null,2));
