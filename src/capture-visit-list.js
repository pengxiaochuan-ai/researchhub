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
export function surveyReceipt(visit,summary,timingLabel){
 if(!visit||['cancelled','completed'].includes(visit.status))return '';
 const submitted=visit.assignments?.filter(a=>['researcher','patient_h5'].includes(a.mode)&&a.response?.status==='submitted')??[];
 if(!submitted.length)return '';
 const surveys=submitted.filter(a=>a.mode==='patient_h5').length;
 const labels=[];
 if(['due_soon','overdue','deviation'].includes(visit.status)&&timingLabel)labels.push(timingLabel);
 if(surveys)labels.push('问卷已回收');
 if(submitted.length>surveys)labels.push('表单已提交');
 const items=submitted.map(a=>summary?.items?.find(i=>i.assignmentId===a.id&&!i.unavailable));
 if(items.some(i=>i?.response?.review==='review_returned'))labels.push('已退回');
 else if(items.some(i=>i?.response?.status==='submitted'&&!i.response.locked&&i.response.review!=='review_approved'))labels.push('待审阅');
 return labels.join(' · ');
}
