import {directoryHash} from './contract.mjs';
import {directoryRevision} from './read-model.mjs';

// Only the team form can supply the creation receipt AND a matching verified
// claim. Never infer ownership from a display name or membership alone.
export function planTeamWithdrawal({id,draft,entities,graph,actor}){
 const creation=draft?.operations?.find(o=>o.operation==='create');
 if(!creation||!entities.some(e=>e.kind==='team'&&e.id===id&&e.stableKey==='team-form-'+creation.key))return null;
 const reviews=new Set(draft.operations.filter(o=>o.operation==='review').map(o=>o.key));
 const verified=new Set((draft.verifications??[]).filter(v=>v.teamId===id).map(v=>v.id));
 const owned=f=>{
  const [ref]=f.provenance;
  return f.provenance.length===1&&ref.kind==='admin_verification'&&ref.sourceId===id&&verified.has(ref.versionId)&&f.sources[0]?.available;
 };
 const approved=f=>f.decision?.decision==='approve';
 const teamFacts=graph.heads.filter(f=>f.entityId===id||f.relatedEntityId===id);
 if(!teamFacts.some(f=>f.entityId===id&&f.kind==='profile'&&approved(f))||teamFacts.some(f=>approved(f)&&!owned(f)))return null;
 const created=kind=>entities.filter(e=>e.kind===kind&&e.stableKey.startsWith(id+(kind==='researcher'?'-new-person-':'-new-org-'))&&e.stableKey.at(-37)==='-'&&reviews.has(e.stableKey.slice(-36)));
 const independent=(entity,allowed)=>{
  const references=graph.heads.filter(f=>f.entityId===entity.id||f.relatedEntityId===entity.id);
  return references.some(f=>f.entityId===entity.id&&f.kind==='profile'&&approved(f))&&references.every(f=>owned(f)&&allowed(f));
 };
 // A retained person's affiliation also protects the institution it points to.
 const people=created('researcher').filter(e=>independent(e,f=>f.entityId===e.id&&
  (f.kind==='profile'||f.kind==='affiliation'||f.kind==='team_member'&&f.relatedEntityId===id)));
 const ids=new Set([id,...people.map(e=>e.id)]);
 const institutions=created('organization').filter(e=>independent(e,f=>f.entityId===e.id&&f.kind==='profile'||f.kind==='affiliation'&&ids.has(f.entityId)));
 for(const org of institutions)ids.add(org.id);
 const facts=graph.heads.filter(f=>approved(f)&&owned(f)&&(ids.has(f.entityId)||f.kind==='team_member'&&f.relatedEntityId===id));
 const planHash=directoryHash({id,version:draft.version,actor,revision:directoryRevision(graph),facts:facts.map(f=>f.id).sort()});
 return {facts,summary:{planHash,people:people.length,institutions:institutions.length}};
}
