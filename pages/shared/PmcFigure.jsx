import React,{useState} from 'react';
import {Button} from './Components.jsx';

// A lazy image may still be waiting for its first request. Only expose actions
// after this exact image has loaded, including after a manual retry.
export default function PmcFigure({asset,figure=asset,review=false}){
 const prefix=review?'pmc-review':asset.visibility==='tenant'?'tenant-pmc':'pmc';
 const path='/api/hub-sources/'+prefix+'-images/'+asset.id;
 return <FigureContent key={path} {...{asset,figure,review,prefix,path}}/>;
}
function FigureContent({asset,figure,review,prefix,path}){
 const [status,setStatus]=useState('pending');
 const label=figure?.label||(review?'原文未标注图号':'原文附加图片（未在 JATS 图序中引用）');
 return <figure className={review?'hub-pmc-figure':'real-evidence-figure'}>
  {status==='failed'?<p role="status">图片暂时无法读取。 <Button onClick={()=>setStatus('pending')}>重新加载图片</Button></p>
   :<img src={path} alt={figure?.label?`${figure.label}：${figure.caption||'原文图片'}`:`原文附加图片 ${asset.componentRef}`}
      loading="lazy" decoding="async" onLoad={()=>setStatus('ready')} onError={()=>setStatus('failed')}/>}
  <figcaption><strong>{label}</strong>{figure?.caption&&<span> · {figure.caption}</span>}</figcaption>
  {status==='ready'&&<p><a href={path} target="_blank" rel="noopener noreferrer">原尺寸查看图片</a>
   {!review&&<> · <a href={`/api/hub-sources/${prefix}-assets/${asset.id}`}>下载已获准原件</a></>}</p>}
 </figure>;
}
