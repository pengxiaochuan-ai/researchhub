import {supportedComparison} from './research-review.mjs';
import {priorIdentifiers} from './syndrome-evidence.mjs';

// Project checked conditions from the task. The batch identifiers refer to
// records, not people. Never merge W identifiers between two batches.
function conditions({topic,date,indexes,designs,limit}){
 return {topic,date,indexes,designs,limit};
}
function difference(before,after){
 const prior=priorIdentifiers(before);
 const added=[],repeated=[],conflicting=[];
 for(const row of after){
  const [key]=priorIdentifiers([row]);
  const matches=prior.filter(item=>item.url===key.url||item.pmid&&item.pmid===key.pmid||item.doi&&item.doi===key.doi);
  if(!matches.length)added.push(row.id);
  else if(matches.length!==1||['pmid','doi'].some(k=>matches[0][k]&&key[k]&&matches[0][k]!==key[k]))conflicting.push(row.id);
  else repeated.push(row.id);
 }
 return {added,repeated,conflicting};
}
function listed({review,sources}){
 return review?sources.filter(s=>review.rows.some(row=>row.id===s.id)):sources;
}
function candidate({review,sources}){
 const idea=review?.hypothesis;
 if(!idea?.ids?.length||!/[？?]$/.test(idea.text))return null;
 const links=[];
 for(const id of idea.ids){
  const row=review.rows.find(r=>r.id===id);
  const source=sources.find(s=>s.id===id);
  if(source?.coverage!=='abstract'||!supportedComparison(source,row?.quote,row?.summary))return null;
  links.push({id,title:source.title,url:source.url});
 }
 return {question:idea.text,links};
}
export function reviewRange(current,previous){
 const now=conditions(current.plan);
 if(!previous)return {current:now};
 if(previous.plan.topic!==now.topic)return {current:now,unavailable:true};
 const before=candidate(previous),after=candidate(current);
 return {current:now,previous:conditions(previous.plan),...difference(listed(previous),listed(current)),
  ...(before||after)&&{candidates:{before,after}}};
}
