// Derive display labels only from the current row's bound methods passages.
// Never edit the archived answer or the source excerpts used for replay.
function primaryName(profile){
 const field=profile?.outcomes;
 const label=field?.label;
 if(!label||!field.refs?.some(i=>profile.passages?.[i]?.quote?.includes(label)))return;
 const match=label.match(/^(?:Main (?:outcome )?measures? )?The primary outcome(?: measure)? was (?:the )?([A-Za-z][A-Za-z '-]{2,110}(?: \([A-Za-z-]{2,20}\))?)\.?$/i);
 return match?.[1]?.trim();
}

function threeArms(profile){
 if(profile.kind!=='complex'||profile.comparator?.refs?.length!==1)return;
 const index=profile.comparator.refs[0];
 const source=profile.passages?.[index];
 if(!profile.intervention?.refs?.includes(index)||!(source?.start>=0))return;
 const m=source.quote.match(/\b(?:3|three) groups?\s*:\s*([^.:;]{5,380})\.?$/i);
 if(!m)return;
 const arms=m[1].split(/,\s*/).map(s=>s.trim().replace(/^(and|or) /i,''));
 if(arms.length!==3||new Set(arms.map(a=>a.toLowerCase())).size!==3)return;
 const others=arms.filter(a=>!/^control(?: group)?$/i.test(a));
 if(others.length!==2||others.some(a=>!a||/\bcontrol\b|[<>]/i.test(a)))return;
 return others;
}

export function trialReadout(profile){
 const arms=threeArms(profile),name=primaryName(profile);
 return {...profile,...(arms&&{
  intervention:{...profile.intervention,label:arms.join('、')},
  comparator:{...profile.comparator,label:'仅标为 control，分组原句未说明具体措施'}
 }),...(name&&{outcomes:{...profile.outcomes,label:'主要结局 · '+name}})};
}

export function trialAnswer(message,text){
 const review=message.meta?.provenance?.webOutput?.review;
 if(message.role!=='assistant'||message.meta?.sourceStatus!=='snapshot'||review?.profileVersion!==2||!Array.isArray(review.rows)||typeof text!=='string')return text;
 for(const {id,profile} of review.rows){
  const name=primaryName(profile);
  if(!name||!/^W\d+$/.test(id))continue;
  const cited=profile.outcomes.label.replace(/[()]/g,' ')+' 〔'+id+'〕。';
  text=text.replace('可从已报告的结局入手，例如 '+cited,'可参考文献报告的主要结局 '+name+'〔'+id+'〕。');
 }
 return text;
}
