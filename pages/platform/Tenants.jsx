import React,{useLayoutEffect,useRef} from 'react';
import {Building2,Coins,Clock3} from 'lucide-react';
import {Button,Stats} from '../shared/Components.jsx';
import {dateText,encode,tokens,useRead} from './api.js';

export function Load({read,children}) {
  if(read.error)return <div className="pt-panel pt-row" role="alert">{read.error}<Button onClick={read.reload}>重新加载</Button></div>;
  if(!read.value)return <div className="pt-panel" role="status">正在读取…</div>;
  return children;
}

export function Pages({page,total,size,onPage}) {
  const count=Math.max(1,Math.ceil(total/size));
  return <div className="pt-page">
    <span>共 {total} 条</span>
    {count>1&&<>
      <Button disabled={page<=1} onClick={()=>onPage(page-1)}>上一页</Button>
      第 {page} / {count} 页
      <Button disabled={page>=count} onClick={()=>onPage(page+1)}>下一页</Button>
    </>}
  </div>;
}

function Adjust({tenant,open}) {
  if(tenant.status!=='active')return <span className="pt-muted">已停用</span>;
  if(!tenant.permissions?.includes('adjust'))return <span className="pt-muted">仅查看</span>;
  return <Button onClick={e=>open({tenant,trigger:e.currentTarget})}>调整额度</Button>;
}

export function Overview({items,go,open,filters,setFilters,view,refresh}) {
  const input=useRef(null);
  const {q,status,pending}=filters;
  const available=items.filter(t=>!t.unavailable);
  const waiting=available.reduce((sum,t)=>sum+t.pendingCount,0);
  const remaining=available.reduce((sum,t)=>sum+BigInt(t.remaining),0n);
  const rows=items.filter(t=>
    (t.name+' '+t.id).toLowerCase().includes(q.toLowerCase().trim()) &&
    (!status || (status==='empty'?t.remaining==='0':status==='inactive'?!t.unavailable && t.status!=='active':t.status===status)) &&
    (!pending || t.pendingCount>0));
  const size=10;
  const page=Math.min(filters.page,Math.ceil(rows.length/size)||1);
  function change(update){setFilters({...filters,page:1,focus:null,...update});}
  useLayoutEffect(()=>{
    if(view.focus)input.current?.focus();
    else if(filters.focus)document.getElementById('pt-tenant-'+filters.focus)?.focus();
  },[view]);
  function select(id,tab){setFilters({...filters,focus:id});go(tab,id);}
  return <>
    <Stats items={[
      {label:'授权租户',value:items.length,icon:Building2},
      {label:'剩余可用 Token',value:available.length?tokens(remaining):'—',icon:Coins},
      {label:'待对账',value:available.length?waiting+' 笔':'—',icon:Clock3},
    ]}/>
    {available.length<items.length&&<div className="pt-alert pt-row" role="alert">
      仅汇总成功读取的 {available.length} / {items.length} 个租户。
      <Button onClick={refresh}>重新读取</Button>
    </div>}
    <section className="pt-panel" aria-label="租户额度">
      <div className="pt-filters">
        <label>租户<input ref={input} type="search" value={q} placeholder="搜索租户名称或编号" onChange={e=>change({q:e.target.value})}/></label>
        <label>状态<select value={status} onChange={e=>change({status:e.target.value})}>
          <option value="">全部状态</option><option value="active">启用中</option>
          <option value="inactive">已停用</option><option value="empty">余额不足</option>
        </select></label>
        <label className="pt-check"><input type="checkbox" checked={pending} onChange={e=>change({pending:e.target.checked})}/>仅看有待对账的租户</label>
        {(q||status||pending)&&<Button onClick={()=>change({q:'',status:'',pending:false})}>清空筛选</Button>}
      </div>
      {rows.length?<><div className="pt-table-wrap"><table className="pt-quotas"><thead>
        <tr>{['租户','总额度','已分给账号','剩余可用','还可分配','待对账','操作'].map(label=><th key={label}>{label}</th>)}</tr>
      </thead><tbody>{rows.slice((page-1)*size,page*size).map(t=><tr key={t.id}>
        <td>{t.unavailable?t.name||t.id:<button id={'pt-tenant-'+t.id} className="pt-link" onClick={()=>select(t.id,0)}>{t.name}</button>}</td>
        {t.unavailable?<td colSpan={6}>暂时无法读取该租户额度</td>:<>
          {['allocated','assigned','remaining','distributable'].map((field,i)=><td key={field} data-label={['总额度','已分给账号','剩余可用','还可分配'][i]}>{tokens(t[field])}</td>)}
          <td data-label="待对账">{t.pendingCount?<button className="pt-link" onClick={()=>select(t.id,1)}>{t.pendingCount} 笔</button>:'0 笔'}</td>
          <td><Adjust tenant={t} open={open}/></td>
        </>}
      </tr>)}</tbody></table></div>
      <Pages total={rows.length} page={page} size={size} onPage={page=>change({page})}/></>
        : <p className="pt-state">{items.length?'未找到匹配租户，请调整筛选。':'当前没有可管理的租户。'}</p>}
    </section>
  </>;
}

function Recent({id,version,go,pending}) {
  const path = pending?'/reconciliations?':'/records?kind=quota&';
  const read=useRead(path+'tenantId='+encode(id)+'&page=1',version);
  return <section className="pt-panel">
    <div className="pt-row"><h2>{pending?'待对账':'近期分配与回收'}</h2>
      <button className="pt-link" onClick={()=>go(pending?1:2,id)}>{pending?'前往核对':'查看全部明细'}</button></div>
    <Load read={read}>
      {read.value?.unavailable?.length?<p role="alert">此租户暂时无法读取。</p>
        : read.value?.items.length?<ul className="pt-recent">{read.value.items.slice(0,4).map(row=>
          <li key={row.id}><span>{pending?row.business:row.label}<small>{dateText(row.time)} · {row.account || '租户'}</small></span>
            <b>{tokens(pending?row.reserved:row.amount)}</b></li>)}</ul>:<p className="pt-muted">暂无记录</p>}
    </Load>
  </section>;
}

export function Detail({selected,version,go,open}) {
  const read=useRead('/tenants/'+encode(selected.id),version);
  const t=read.value;
  return <>
    <div><button className="pt-link" onClick={()=>go(0)}>‹ 返回租户额度</button></div>
    <Load read={read}>{t&&<section className="pt-panel">
      <div className="pt-row"><div><h2>{t.name}</h2><span className="pt-muted">{t.id} · 更新于 {dateText(t.updatedAt)}</span></div>
        <Adjust tenant={t} open={open}/></div>
      <dl className="pt-details">{[
        ['总额度','allocated'],['已分给账号','assigned'],['还可分配','distributable'],['可回收','reclaimable'],
        ['已用','used'],['执行中占用','active'],['待对账占用','pending'],['剩余可用','remaining'],
      ].map(([label,field])=><div key={field}><dt>{label}</dt><dd>{tokens(t[field])}</dd></div>)}</dl>
      {BigInt(t.used)+BigInt(t.reserved)>BigInt(t.allocated)&&<p role="alert" className="pt-alert">已用和占用超出总额度 {tokens(BigInt(t.used)+BigInt(t.reserved)-BigInt(t.allocated))} Token。</p>}
      {t.distributable==='0'&&t.remaining!=='0'&&<p className="pt-muted">额度已分配完。现有账号仍可按各自额度使用。</p>}
    </section>}</Load>
    <div className="pt-columns"><Recent id={selected.id} {...{go,version}}/><Recent id={selected.id} {...{go,version}} pending/></div>
  </>;
}
