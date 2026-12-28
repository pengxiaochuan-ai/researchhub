const normalize=value=>value.normalize('NFKC').toLowerCase();

export function filterVisitRows(rows,query){
 const terms=normalize(query).trim().split(/\s+/);
 if(!terms[0])return rows;
 return rows.filter(({title,summary})=>{
  const text=normalize(title+' '+summary);
  return terms.every(term=>text.includes(term));
 });
}

export function visitCompletionNotice(integrity){
 if(integrity==='requires_review')return '依据变化，待重新核对';
 if(integrity==='legacy_unversioned')return '历史依据版本待核验';
 return '';
}
