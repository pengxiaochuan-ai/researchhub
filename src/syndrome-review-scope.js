// Expand only a default, unrestricted pair of indexes. Never interpolate free text.
export function broaderMeasurementQuestion(review,range){
 const d=review?.discrimination,r=range?.current;
 if(review?.evidenceFocus!=='syndrome-measures'||(review.partial&&!(review.exclusions?.['重复题录']>0&&Object.keys(review.exclusions).length===1&&
    review.counts?.length===2&&review.counts.every(c=>c.status==='complete'&&c.total===c.returned&&!c.omitted)))||!Array.isArray(d?.comparison)||d.comparison.length||
   !Array.isArray(d.methods)||!d.methods.length||!d.methods.every(m=>['舌象','语音','脑电'].includes(m))||
   r?.date!==null||!Array.isArray(r.designs)||r.designs.length||r.limit!==10||!Array.isArray(r.indexes)||
   r.indexes.length!==2||!['europepmc','pubmed'].every(k=>r.indexes.includes(k)))return null;
 const suffix='肝郁气滞证'+d.methods.join('、')+'客观化';
 if(r.topic!==suffix&&r.topic!=='抑郁症'+suffix)return null;
 return '国内外关于'+(r.topic===suffix?'':'抑郁症')+'肝郁气滞证的客观化研究进展如何？';
}
