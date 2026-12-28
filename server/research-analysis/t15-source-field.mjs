import {scoreField} from '../research-execution/outcome-score.mjs';
import {analysisField,isScoreVariable} from '../../src/analysis-score.js';

export function sourceField(variable,form,fields){
 if(isScoreVariable(variable)&&(!form||form.id!==variable.formVersionId||!['published','locked'].includes(form.status)))return null;
 const field=analysisField(variable,fields,isScoreVariable(variable)?scoreField(form):null);
 return field&&field.type===variable.valueType&&(typeof field.unit==='string'&&field.unit.trim()?field.unit:null)===variable.unit?field:null;
}
