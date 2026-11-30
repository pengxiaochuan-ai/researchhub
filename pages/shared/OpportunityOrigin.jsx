import React from 'react';
import './opportunity-origin.css';
import {opportunityDetailUrl,opportunityReference,safeOriginSource} from '../../src/opportunity-project-origin.js';
export default function OpportunityOrigin({origin,historical=true}){
 if(!origin)return null;let reference;try{reference=opportunityReference({hubKey:origin.hubKey,opportunityId:origin.opportunityId,version:origin.version});}catch{return <p role="status">研究起点暂时无法核对，请重新读取课题。</p>;}
 return <details className="rh-opportunity-origin"><summary>研究起点</summary><p>{historical?'创建时留存的研究机会，不表示该机会当前仍公开或来源仍有效。':'来自当前研究机会，首次保存时会再次核对来源与版本。'}</p><h3>{origin.title}</h3>{origin.summary&&<p>{origin.summary}</p>}<dl><dt>研究问题</dt><dd>{origin.question||'尚未填写'}</dd><dt>研究缺口</dt><dd>{origin.gap||'尚未填写'}</dd><dt>机会版本</dt><dd>第 {origin.version} 版</dd>{historical&&origin.capturedAt&&<><dt>留存时间</dt><dd>{new Date(origin.capturedAt).toLocaleString('zh-CN')}</dd></>}</dl>{origin.tags?.length>0&&<p>{origin.tags.join(' · ')}</p>}{origin.evidence?.length>0&&<><h3>来源依据</h3><ul>{origin.evidence.map((source,index)=>{const href=safeOriginSource(source.url);return <li key={index}>{href?<a href={href} target="_blank" rel="noopener noreferrer">{source.label||'查看来源'}</a>:<span>{source.label||'来源链接不可用'}</span>}</li>;})}</ul></>}<a href={opportunityDetailUrl(reference)}>查看当前研究机会</a></details>;
}
