// Only an explicit author choice may supply a publication basis.
const original = Object.freeze({source:'本团队原创',sourceUrl:'',rights:'本团队原创，已确认可在所选范围发布。'});

export function sourceKind(draft){
 if(draft.source===original.source&&draft.rights===original.rights&&!draft.sourceUrl)return 'original';
 return draft.source||draft.rights||draft.sourceUrl?'other':'';
}

export function sourceFields(draft){
 const {source='',sourceUrl='',rights=''}=draft;
 return {source,sourceUrl,rights};
}

export function chooseSource(draft,kind,previous){
 if(kind==='original')return {...draft,...original};
 if(kind==='other')return {...draft,...sourceFields(previous??{})};
 throw new Error('请选择内容来源。');
}
