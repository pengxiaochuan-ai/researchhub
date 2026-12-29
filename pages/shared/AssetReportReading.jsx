import React,{useMemo,useState} from 'react';
import Markdown from '../../src/knowledge-reuse/components/Markdown';
import {assetReportReading} from '../../src/asset-report-reading.js';

function Text({children}){
 return <Markdown allowImages={false} headingOffset={2}>{children}</Markdown>;
}

function Original({md,quote}){
 if(!quote)return <Text>{md}</Text>;
 const lines=md.split('\n');
 return <>
  <Text>{lines.slice(0,quote.startLine-1).join('\n')}</Text>
  <section tabIndex={-1} className="report-qa-quote" aria-label="已核对的固定版引用"><Text>{quote.text}</Text></section>
  <Text>{lines.slice(quote.endLine).join('\n')}</Text>
 </>;
}

export default function AssetReportReading({asset,quote}){
 const md=asset.contentMd;
 const reading=useMemo(()=>assetReportReading(md),[md]);
 const [expanded,setExpanded]=useState(Boolean(quote));
 return <>
  {reading?<div className="asset-statistics"><Text>{reading}</Text></div>:<Original md={md} quote={quote}/>}
  <details className="asset-technical" open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}>
   <summary>技术详情</summary>
   <p>资产编号：{asset.id}</p>
   {reading&&expanded&&<><p>以下为原始精度的固定版报告及复核依据。</p><Original md={md} quote={quote}/></>}
  </details>
 </>;
}
