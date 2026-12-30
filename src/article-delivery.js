import {isTranslationPolicy} from './article-translation-policy.js';
// Read-only presentation of the server-verified receipt, not a model status field.
export function articleDeliveryStatus(message){
 if(message?.meta?.sourceStatus!=='current')return null;
 const v=message.meta.provenance?.articleResponseValidation;
 if(isTranslationPolicy(v?.schema)&&v.delivery?.status==='complete'&&Array.isArray(v.sections)&&v.sections.length&&v.sections.every(s=>s?.action==='continue'))return 'complete';
 if(!['rh-article-response.v3','rh-article-response.v4','rh-article-response.v5','rh-article-response.v6','rh-article-response.v7','rh-article-response.v8','rh-article-response.v9','rh-article-response.v10','rh-article-response.v11','rh-article-response.v12'].includes(v?.schema)||!Array.isArray(v.sections))return null;
 const keys=['researchType','observations','limitations','relevance'];if(v.sections.length!==4||keys.some(k=>v.sections.filter(s=>s.key===k).length!==1))return null;
 return v.sections.some(s=>s.action==='withheld'||s.action==='annotated')?'partial':'complete';
}

// Only the current server projection may alter presentation. It never supplies
// authority or changes the stored answer/delivery state.
export function articleReadingText(message){
 const reading=message?.meta?.articleReading,receipt=message?.meta?.provenance?.articleResponseValidation;
 return message?.role==='assistant'&&message.meta?.sourceStatus==='current'&&['rh-article-response.v11','rh-article-response.v12'].includes(receipt?.schema)&&reading?.schema==='rh-article-reading.v1'&&reading.sourceTextHash===receipt.textHash&&/^[a-f0-9]{64}$/.test(reading.sourceTextHash??'')&&['partial','complete'].includes(reading.deliveryStatus)&&reading.deliveryStatus===articleDeliveryStatus(message)&&typeof reading.text==='string'&&reading.text.length>0&&reading.text.length<=60000?reading.text:message?.content??'';
}

// Only display exact, aligned rows from the current server-verified article.
// A table row is not an AI claim. Never use a model transcription as its data.
export function selectedTableRows(message){
 if(message?.role!=='assistant'||!articleDeliveryStatus(message))return [];
 const pack=message.meta.provenance.articleEvidence;
 if(pack?.policyVersion!=='rh-article-evidence-v6'||!Array.isArray(pack.fragments))return [];
 const rows=[];
 for(const f of pack.fragments){
  const t=f.locator;
  if(f.field!=='table'||!f.complete||t?.kind!=='table'||t.columns?.length!==1)continue;
  let cells;
  try{cells=JSON.parse(f.text);}catch{continue;}
  const headers=t.columns[0];
  if(!Array.isArray(cells)||!Array.isArray(headers)||cells.length!==headers.length||cells.length<2||
     ![...cells,...headers].every(c=>typeof c==='string')||!cells[0]||headers.slice(1).some(h=>!h.trim()))continue;
  rows.push({id:f.id,title:[t.label,t.caption].filter(Boolean).join(' · '),name:cells[0],
   entries:cells.slice(1).map((value,i)=>({heading:headers[i+1],value}))});
 }
 return rows;
}

export function articleReadout(message){
 const text=articleReadingText(message),rows=selectedTableRows(message);
 const marker='\n\n---\n\n**附：原文数值依据**\n\n';
 const index=text.indexOf(marker);
 if(!rows.length||index<=0||text!==message.meta.articleReading?.text||index!==text.lastIndexOf(marker))
  return {text,rows};
 return {text:text.slice(0,index),rows,appendix:text.slice(index+marker.length)};
}

// Older projections carry comma-separated JSON rows from an exact field
// slice. Do not infer a header, repair a partial row or coerce numbers.
export function articleSourceGrid(fragment){
 if(fragment?.field!=='table'||fragment.locator?.kind!=='field-offset'||fragment.complete!==true||typeof fragment.text!=='string')return null;
 let rows;
 try{rows=JSON.parse('['+fragment.text+']');}catch{return null;}
 if(!Array.isArray(rows[0])||!rows[0].length)return null;
 return rows.every(row=>Array.isArray(row)&&row.length===rows[0].length&&row.every(cell=>typeof cell==='string'))?rows:null;
}

// Preserve every source cell verbatim. Unequal/merged headers cannot label
// a row reliably, so only present positional cells in that case.
export function articleSourceCells(fragment){
 if(fragment?.field!=='table'||fragment?.locator?.kind!=='table'||fragment.complete===false)return null;
 let cells;
 try{cells=JSON.parse(fragment.text);}catch{return null;}
 if(!Array.isArray(cells)||!cells.length||!cells.every(value=>typeof value==='string'))return null;
 const columns=fragment.locator.columns;
 const headers=columns?.length===1&&Array.isArray(columns[0])&&columns[0].length===cells.length?columns[0]:[];
 return cells.map((value,index)=>({value,heading:typeof headers[index]==='string'&&headers[index].trim()?headers[index]:'第 '+(index+1)+' 列'}));
}
export function articleGaps(message){
 if(articleDeliveryStatus(message)!=='partial')return '';
 const labels={researchType:'研究类型',observations:'研究观察',limitations:'研究局限',relevance:'研究关联'};
 return message.meta.provenance.articleResponseValidation.sections
  .filter(s=>s.action==='withheld'||s.action==='annotated')
  .map(s=>labels[s.key]+(s.action==='withheld'?'未交付':'需核对')).join('、');
}
