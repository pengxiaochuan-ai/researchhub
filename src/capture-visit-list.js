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

// Receipt is distinct from visit completion. The listing has no review state,
// so only claim a review decision when the current summary actually says so.
export function surveyReceipt(visit,summary){
 if(!visit||['cancelled','completed'].includes(visit.status))return '';
 const returned=visit.assignments?.filter(a=>a.mode==='patient_h5'&&a.response?.status==='submitted')??[];
 if(!returned.length)return '';
 const items=returned.map(a=>summary?.items?.find(i=>i.assignmentId===a.id&&!i.unavailable));
 if(items.some(i=>i?.response?.review==='review_returned'))return '问卷已回收 · 已退回';
 if(items.some(i=>i?.response?.status==='submitted'&&!i.response.locked&&i.response.review!=='review_approved'))return '问卷已回收 · 待审阅';
 return '问卷已回收';
}
