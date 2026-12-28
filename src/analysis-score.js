// Score and item variables use separate namespaces. Never infer a total from an answer key.
export const isScoreVariable=v=>v?.source==='score_total';
export const validVariableSource=v=>!!v&&(!Object.hasOwn(v,'source')||
 (isScoreVariable(v)&&['phq9_total','fang_total','hamd17_total'].includes(v.fieldKey)&&v.valueType==='number'&&v.unit==='分'));

export function analysisField(variable,fields,score){
 if(!validVariableSource(variable)||!Array.isArray(fields))return null;
 const answer=fields.find(f=>f.key===variable.fieldKey);
 if(!isScoreVariable(variable))return answer;
 return !answer&&score?.key===variable.fieldKey&&score.type===variable.valueType&&score.unit===variable.unit&&
  typeof score.label==='string'&&score.label.trim()?score:null;
}
