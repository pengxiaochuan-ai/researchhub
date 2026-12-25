// Candidate measures for calibration. These are not approved analysis variables.
// The input is a bounded, already decoded and explicitly selected window/region.
// No file access, automatic region selection, imputation or channel conversion.
import {createHash} from 'node:crypto';
import {requestHash} from '../research-studies/contract.mjs';

export const candidates = Object.freeze({
  tongue:Object.freeze({operator:'region-red-mean-v1',unit:'0–255'}),
  audio:Object.freeze({operator:'steady-voice-period-v1',unit:'Hz'}),
  eeg:Object.freeze({operator:'band-power-v1',unit:'µV²'}),
});
const key = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(v);
const positive = n => Number.isSafeInteger(n) && n > 0;
const exact = (obj, fields) => Object.keys(obj).length===fields.length && fields.every(f=>Object.hasOwn(obj,f));
const common = ['protocolId','deviceId'];
const spectral = [...common,'sampleRateHz','samples','segmentRule','inputUnit','lowHz','highHz'];

export function validConditions(kind, c) {
  if(!c || !key(c.protocolId) || !key(c.deviceId)) return false;
  if(kind==='tongue') {
    return exact(c,[...common,'width','height','colorSpace','calibrationId','regionRule']) &&
      positive(c.width) && positive(c.height) && c.width*c.height<=16_000_000 &&
      c.colorSpace==='sRGB' && key(c.calibrationId) && key(c.regionRule);
  }
  const {sampleRateHz:rate, samples:n, lowHz, highHz} = c;
  if(!positive(rate) || rate>1_000_000 || !positive(n) || n>1_000_000 ||
     !key(c.segmentRule) || !Number.isFinite(lowHz) || !Number.isFinite(highHz) ||
     !(lowHz>0 && lowHz<highHz && highHz<=rate/2)) return false;
  if(kind==='audio') {
    const first=Math.floor(rate/highHz)+1, last=Math.floor(rate/lowHz);
    return exact(c,[...spectral,'taskId','pcmBits','maxRelativeDifference']) &&
      key(c.taskId) && [16,24].includes(c.pcmBits) && c.inputUnit==='FS' &&
      Number.isFinite(c.maxRelativeDifference) && c.maxRelativeDifference>0 && c.maxRelativeDifference<1 &&
      first<=last && n>2*last && (last-first+3)*n<=8_000_000;
  }
  return kind==='eeg' && positive(lowHz*n/rate) && positive(highHz*n/rate) &&
    (highHz*n/rate - lowHz*n/rate)*n<=8_000_000 &&
    exact(c,[...spectral,'leadId','referenceId','stateId','preprocessingId']) &&
    [c.leadId,c.referenceId,c.stateId,c.preprocessingId].every(key) && c.inputUnit==='µV';
}

function regionMean({width,height}, rgb, mask) {
  if(!(rgb instanceof Uint8Array) || !(mask instanceof Uint8Array) ||
     mask.length!==width*height || rgb.length!==3*mask.length) return {error:'invalid_region'};
  let count=0,total=0;
  for(let i=0;i<mask.length;i++) {
    if(mask[i]===1) { count++; total+=rgb[3*i]; }
    else if(mask[i]!==0) return {error:'invalid_region'};
  }
  if(!count || count===mask.length) return {error:'invalid_region'};
  return {value:total/count, selected:count, maskHash:sha(mask)};
}

// Fixed support at each lag avoids weighting a shorter overlap more highly.
// Only for a reviewed steady voiced window, not an automatic voicing decision.
function periodicity(c,data,mean) {
  const first=Math.floor(c.sampleRateHz/c.highHz)+1, last=Math.floor(c.sampleRateHz/c.lowHz);
  const n=data.length-last-1;
  let left, center;
  for(let shift=first-1;shift<=last+1;shift++) {
    let difference=0, energy=0;
    for(let i=0;i<n;i++) {
      const a=data[i]-mean, b=data[i+shift]-mean;
      difference+=(a-b)**2;
      energy+=a*a+b*b;
    }
    if(!energy) return {error:'unresolved_period'};
    const right=difference/energy;
    if(shift>first && center<left && center<right && center<=c.maxRelativeDifference) {
      const lag=shift-1;
      return {value:c.sampleRateHz/lag,lag,relativeDifference:center};
    }
    left=center;
    center=right;
  }
  return {error:'unresolved_period'};
}

function signalMeasure(kind, c, data) {
  const {samples:n, sampleRateHz:rate, lowHz, highHz}=c;
  if(!(data instanceof Float64Array) || data.length!==n) return {error:'invalid_window'};
  let total=0, min=Infinity, max=-Infinity;
  for(const value of data) {
    if(!Number.isFinite(value)) return {error:'non_finite'};
    if(kind==='audio' && Math.abs(value)>=1) return {error:'saturated'};
    total+=value;
    min=Math.min(min,value);
    max=Math.max(max,value);
  }
  if(max===min) return {error:'constant_signal'};
  if(!Number.isFinite(total)) return {error:'out_of_range'};
  const mean=total/n;
  if(kind==='audio') return periodicity(c,data,mean);
  // DFT at the exact positive bins using Goertzel. DC and Nyquist are
  // excluded so both sides contribute equally. Sum bin energy, not RMS.
  let band=0;
  for(let k=lowHz*n/rate;k<highHz*n/rate;k++) {
    const phase=2*Math.PI*k/n, cos=Math.cos(phase);
    let first=0, previous=0;
    for(const x of data) {
      const next=(x-mean)+2*cos*first-previous;
      previous=first;
      first=next;
    }
    const power=2*((first-cos*previous)**2+(Math.sin(phase)*previous)**2)/(n*n);
    if(!Number.isFinite(power)) return {error:'out_of_range'};
    band+=power;
  }
  return Number.isFinite(band)?{value:band}:{error:'out_of_range'};
}

function sha(view) {
  return createHash('sha256').update(view).digest('hex');
}
export function measureFeatureCandidate(kind, conditions, data, mask) {
  if(!Object.hasOwn(candidates,kind)) throw new TypeError('FEATURE_UNKNOWN');
  const base={modality:kind,...candidates[kind]};
  const failed=reason=>({...base,state:'failed',reason});
  if(!validConditions(kind,conditions)) return failed('invalid_conditions');
  base.conditionsHash=requestHash(conditions);
  const result=kind==='tongue' ? regionMean(conditions,data,mask) : signalMeasure(kind,conditions,data);
  if(result.error) return failed(result.error);
  return {...base,state:'measured',inputHash:sha(data),...result};
}
