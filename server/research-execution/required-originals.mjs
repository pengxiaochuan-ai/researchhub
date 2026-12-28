import {validSetupDraft} from './feature-setup.mjs';
// Raw enrolment requirements are deliberately distinct from legacy modality-only
// records and the synthetic preprocessed training markers.
export const rawSources={tongue:'hub-session-tongue-image',audio:'hub-session-audio',eeg:'hub-session-eeglab'};
export function declaresOriginal(q){
 return Object.hasOwn(q.config??{},'featureSetup')||q.config?.sourceKind==='raw'||Object.hasOwn(q.config??{},'pairRole')||
  (q.kind==='modality_file'&&['RAW_TONGUE','RAW_AUDIO','RAW_EEG'].includes(q.code));
}
export function validOriginal(q){
 const cfg=q.config;
 return q.kind==='modality_file'&&q.required===true&&cfg?.sourceKind==='raw'&&
  typeof cfg.modality==='string'&&Object.hasOwn(rawSources,cfg.modality)&&q.code==='RAW_'+cfg.modality.toUpperCase()&&
  (!Object.hasOwn(cfg,'pairRole')||['baseline','followup'].includes(cfg.pairRole))&&
  (!Object.hasOwn(cfg,'featureSetup')||cfg.modality==='tongue'&&cfg.pairRole==='baseline'&&validSetupDraft(cfg.featureSetup))&&
  Object.keys(cfg).every(k=>['modality','sourceKind','pairRole','featureSetup'].includes(k));
}
