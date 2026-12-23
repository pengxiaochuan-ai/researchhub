import React from 'react';
import {tokens} from './api.js';

const status={
  complete:'用量回执完整',
  partial:'仅有部分用量',
  unknown:'缺少完整回执',
  no_charge_candidate:'待核实未计费凭据',
  conflict:'凭据不一致',
  running:'执行中',
  verified_charge:'已核实实际用量',
  verified_no_charge:'已核实未计费',
};

export function ProviderEvidence({item,compact=false,readOnly=false}) {
  const p=item.provider;
  if(!p)return <>{item.message}</>;
  const label=Object.hasOwn(status,p.state)&&status[p.state]||'待核实';
  const advanced=/^[1-9]\d*$/.test(p.advance);
  const lowerBound=p.state==='partial'&&Number.isSafeInteger(p.partialTokens)&&p.partialTokens>0;
  if(compact)return <>
    {label}
    {lowerBound&&<small>已知至少 {tokens(p.partialTokens)} Token</small>}
    {advanced&&<small className="pt-advanced">已垫付 {tokens(p.advance)} Token</small>}
  </>;
  const refs=readOnly?[]:p.references||[];
  return <section aria-label="DeepSeek 用量凭据" className="pt-evidence">
    <p><strong>DeepSeek · {label}</strong></p>
    {lowerBound&&<p>已知至少 {tokens(p.partialTokens)} Token，最终用量待核实。</p>}
    {advanced&&<p className="pt-alert">本笔已垫付 {tokens(p.advance)} Token，原预留仍在。处理原单时需冲回对应垫付。</p>}
    {item.message&&<p>{item.message}</p>}
    {!readOnly&&p.advice&&p.advice!==item.message&&<p>{p.advice}</p>}
    <dl className="pt-lines">
      {p.model&&<div><dt>模型</dt><dd>{p.model}</dd></div>}
      {p.attempts>0&&<div><dt>已记录调用</dt><dd>{p.attempts} 次</dd></div>}
      {p.httpStatus!=null&&<div><dt>响应状态</dt><dd>HTTP {p.httpStatus}</dd></div>}
      <div><dt>供应商标识</dt><dd>{refs.length?refs.map(ref=><span key={ref}>{ref}</span>):readOnly?'仅核销人员可查看':'未取得'}</dd></div>
      {!readOnly&&p.evidenceRef&&<div><dt>核验凭证编号</dt><dd>{p.evidenceRef}</dd></div>}
    </dl>
  </section>;
}
