import React,{useEffect,useRef,useState} from 'react';
import {analysisUrl} from '../../src/formal-analysis-session.js';
import {Button} from './Components.jsx';
import {assertMediaIngest,mediaIngestSubjectBase} from '../../src/session-media-ingests.js';

const number=value=>Number.isFinite(value)?String(Number(value.toPrecision(6))):'未计算';
function Measures({source,values:v}){
 const kind=source.modality??'video';
 if(kind==='eeg')return <>
  <p>全文件 · {source.inspection.channels} 个通道 · 共 {v.samples} 个采样值</p>
  {v.nonFinite?<p role="status">有 {v.nonFinite} 个非有限值。请核对原件，未计算全文件均方根或恒定通道数。</p>:
   <><p>原始幅值均方根 {number(v.rms)} · 恒定通道 {v.constantChannels} 个</p>
   {v.constantChannels>0&&<p>请核对恒定通道及电极连接。</p>}</>}
 </>;
 if(kind==='audio')return <>
  <p>起始 {number(v.samples/source.inspection.channels/source.inspection.sampleRateHz)} 秒 · 全部声道 · {v.samples} 个采样值</p>
  <p>归一化幅值均方根 {number(v.rms)} · 峰值 {number(v.peak)} · 绝对值达到或超过 1 的样本 {v.fullScale} 个</p>
  {v.peak===0?<p>该段全为零值，请核对录音。</p>:v.fullScale>0?<p>请核对原声是否失真。</p>:null}
 </>;
 if(kind==='tongue')return <>
  <p>全图 {v.samples} 个像素 · RGB 均值（0–255） {number(v.red)} / {number(v.green)} / {number(v.blue)}</p>
  <p>{v.uniform?'画面为单色，请核对原图。':'包含背景，未分割舌体。'}</p>
 </>;
 return <>
  <p>起始 {v.samples} 帧 · 转为 160 × 90 灰度画面 · 平均灰度（0–255） {number(v.gray)}</p>
  <p>{v.samples===1?'仅有一帧，无法比较相邻画面。':`相邻画面相同 ${v.duplicates} / ${v.samples-1} 次`}</p>
  {v.samples>1&&v.duplicates===v.samples-1&&<p>抽取画面全部相同，请核对录像。</p>}
 </>;
}
export function RawTechnicalQuality({item,client}){
 const [current,setCurrent]=useState(item);
 const quality=current?.id===item.id&&current.source.sha256===item.source.sha256?current.quality:null;
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const generation=useRef(0);
 const path=mediaIngestSubjectBase(item.study.id,item.subject.id)+'/'+item.id;
 useEffect(()=>{
  if(!item.visit)return;
  let ac;
  async function read(){
   const turn=++generation.current;
   ac?.abort();
   if(!client||document.visibilityState==='hidden'){setCurrent(null);setBusy(false);return;}
   ac=new AbortController();
   setBusy(true);setCurrent(null);setError('');
   try{
    const row=assertMediaIngest(await client.request(path,{signal:ac.signal}),item.source.mediaId);
    if(row.id!==item.id||row.source.sha256!==item.source.sha256)throw Error('source changed');
    if(turn===generation.current)setCurrent(row);
   }catch{if(turn===generation.current)setError('暂时无法核对采集质量，请重新打开登记记录。');}
   finally{if(turn===generation.current)setBusy(false);}
  }
  if(client)void read();
  window.addEventListener('focus',read);
  document.addEventListener('visibilitychange',read);
  return ()=>{generation.current++;ac?.abort();window.removeEventListener('focus',read);document.removeEventListener('visibilitychange',read);};
 },[client,item.source.sha256,path]);
 async function measure(){
  if(!client||busy)return;
  const turn=++generation.current;
  setBusy(true);setError('');
  try{
   const row=assertMediaIngest(await client.request(path+'/quality',{method:'POST',body:{sourceSha256:item.source.sha256}}),item.source.mediaId);
   if(row.id!==item.id||row.source.sha256!==item.source.sha256||row.quality?.state!=='measured')throw Error();
   if(turn===generation.current)setCurrent(row);
  }catch(e){
   if(turn!==generation.current)return;
   setCurrent(null);
   setError(e.code==='MEDIA_QUALITY_BUSY'?'正在计算其他原件，请稍后重新打开登记记录。':'未能确认测量结果，请重新打开登记记录核对。原件无需再次上传。');
  }finally{if(turn===generation.current)setBusy(false);}
 }
 if(!item.visit)return null;
 if(busy)return <p role="status">{quality?'正在测量采集质量…':'正在核对采集质量…'}</p>;
 if(error)return <p role="alert">{error}</p>;
 if(!quality)return null;
 if(quality.state!=='measured')return <div><p>{quality.state==='unavailable'?'原件已登记，采集质量测量未完成。无需重新上传。':'原件已登记，尚无采集质量测量结果。'}</p>
  {client?<Button onClick={measure}>{quality.state==='unavailable'?'重试采集质量测量':'计算采集质量'}</Button>:<p>请从本次访视的登记记录核对。</p>}</div>;
 return <div><strong>采集质量 · 待人工复核</strong>
  <Measures source={item.source} values={quality.values}/>
  {current.technicalAnalysis?<p>请核对原件与采集参数。 <a className="study-data-link" href={analysisUrl(item.study.id,{
    rawProtocolVersionId:current.technicalAnalysis.protocolVersionId,rawSubjectId:item.subject.id,rawModality:item.source.modality??'video',
  })}>用采集指标新建分析计划</a></p>:<p>仅供核对采集信号，测量后不会自动纳入分析。</p>}
  <details><summary>测量依据</summary><p>采集质量测量第 1 版 · {new Date(quality.at).toLocaleString('zh-CN')}</p><p>原件 SHA-256　<code style={{overflowWrap:'anywhere'}}>{item.source.sha256}</code></p></details>
 </div>;
}
