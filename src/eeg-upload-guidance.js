export function showEegUploadGuidance(media){
 return Boolean(media?.enabled&&(media.eegSelected||media.items?.some(x=>x.extension==='eeglab')||media.pending?.some(x=>x.extension==='eeglab')));
}
export function retainEegSelection(previous,next){
 return previous.client===next.client&&previous.identity===next.identity&&(previous.sessionId==null||previous.sessionId===next.sessionId);
}
