// The fixed form and outcome share the immutable publication identifier.
// A field name alone is not a CRF identity (many drafts use "observation").
export const isPublishedCrf=key=>/^crf_[a-f0-9]{40}$/.test(key);
export function crfFormKey(outcome){
 const source=/^crf_primary_([a-f0-9]{40})$/.exec(outcome?.key);
 return source?'crf_'+source[1]:null;
}
export function matchesPublishedCrf(outcome,forms){
 const key=crfFormKey(outcome);
 if(!key)return true;
 const matches=forms.filter(f=>f?.schema?.fields?.some(field=>field.key===outcome.dataFieldKey));
 return matches.length===1&&matches[0].templateKey===key&&matches[0].versionNumber===outcome.versionNumber;
}
