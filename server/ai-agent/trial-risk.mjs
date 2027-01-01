export const riskLabels=['待核实','低风险','有些担忧','高风险'];
export function summarizeRisk(domains,judgments,combined=''){
 if(domains.length!==5||new Set(domains.map(d=>d.key)).size!==5)return riskLabels[0];
 const grades=domains.map(({key})=>{
  const j=judgments[key];
  return j?.reason?.trim()&&j?.basis?.trim()&&riskLabels.includes(j.grade)?j.grade:riskLabels[0];
 });
 if(grades.includes(riskLabels[0]))return riskLabels[0];
 if(grades.includes(riskLabels[3])||grades.filter(v=>v===riskLabels[2]).length>1&&combined.trim())return riskLabels[3];
 return grades.includes(riskLabels[2])?riskLabels[2]:riskLabels[1];
}
