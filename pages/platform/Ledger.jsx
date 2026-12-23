import React,{useState} from 'react';
import {Button} from '../shared/Components.jsx';
import ConfirmDialog from '../shared/ConfirmDialog.jsx';
import {dateText,tokens,useRead} from './api.js';
import {ProviderEvidence} from './ProviderEvidence.jsx';
import {Load,Pages} from './Tenants.jsx';

function Receipt({item,trigger,onClose}) {
  if(item.provider&&item.reserved!=null)return <ConfirmDialog title="预留详情" returnFocus={trigger} acknowledgeOnly danger={false}
    confirmLabel="关闭" onCancel={onClose} onConfirm={onClose}>
    <p>{item.tenantName} · {item.business} · {item.account}</p>
    <p>{dateText(item.time)} · 预留 {tokens(item.reserved)} Token</p>
    <p>预留单号　{item.id}</p>
    <ProviderEvidence item={item} readOnly/>
  </ConfirmDialog>;
  const fields=[['租户',item.tenantName],['时间',dateText(item.time)],['类型',item.label],['处理状态',item.status],
    ['账号',item.account],['操作人',item.actor],['Token',tokens(item.amount)],['原因',item.reason],
    ['调整前',item.before?tokens(item.before):null],[item.label==='预留'?'实际用量':'调整后',item.after?tokens(item.after):null],
    ['依据编号',item.evidence],['记录编号',item.id],
    [item.kind==='usage'?(item.label==='预留'?'关联消费单号':'关联预留单号'):'操作单号',item.key]];
  return <ConfirmDialog title="记录详情" returnFocus={trigger} acknowledgeOnly danger={false}
    confirmLabel="关闭" onCancel={onClose} onConfirm={onClose}>
    <dl className="pt-lines">{fields.filter(([,v])=>v).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  </ConfirmDialog>;
}

const reviews=[['','全部'],['aged','已满 24 小时'],['advanced','已垫付'],['missing','待补凭据']];
const kinds=[['quota','分配与回收'],['usage','消费与预留'],['audit','管理操作']];

export function Ledger({items,version,go,view,open,selected}) {
  const pending=view.tab===1;
  const [query,setQuery]=useState(pending?{}:{kind:'quota'});
  const [page,setPage]=useState(1);
  const [receipt,setReceipt]=useState(null);
  const params=new URLSearchParams({...query,page});
  if(selected)params.set('tenantId',selected.id);
  const read=useRead((pending?'/reconciliations?':'/records?')+params,version);
  const data=read.value;
  const unavailable=data?.unavailable||[];
  const columns=pending ? ['租户','发起时间','账号','业务','预留量','核对情况','操作']
    : ['租户','时间','类型','账号','Token','状态','操作'];
  function search(event) {
    event.preventDefault();
    const fields=Object.fromEntries([...new FormData(event.currentTarget)].filter(([,v])=>v.trim()));
    setQuery({...fields,kind:query.kind});
    setPage(1);
  }
  return <section className="pt-panel" aria-label={pending?'待对账':'操作记录'}>
    <div className="pt-row">
      <h2>{selected?.name||'全部租户'}</h2>
      <div className="pt-actions">
        {selected&&<button className="pt-link" onClick={()=>go(0,selected.id)}>查看租户详情</button>}
        <label>租户范围 <select value={view.tenant||''} onChange={e=>go(view.tab,e.target.value)}>
          <option value="">全部授权租户</option>{items.map(t=><option key={t.id} value={t.id}>{t.name||t.id}</option>)}
        </select></label>
      </div>
    </div>
    {pending?<div className="pt-actions pt-kinds" role="group" aria-label="待对账筛选">
      {reviews.map(([review,label])=><Button key={review} aria-pressed={(query.review||'')===review}
        onClick={()=>{setQuery(review?{review}:{});setPage(1);}}>{label}</Button>)}
    </div>:<>
      <div className="pt-actions pt-kinds">{kinds.map(([kind,label])=><Button key={kind} aria-pressed={query.kind===kind}
        onClick={()=>{setQuery({kind});setPage(1);}}>{label}</Button>)}</div>
      <form className="pt-filters" key={query.kind} onSubmit={search} onReset={()=>{setQuery({kind:query.kind});setPage(1);}}>
        <label>关键词或单号<input name="q" type="search" maxLength="120" placeholder="输入关键词或单号"/></label>
        <label>操作人<input name="actor" maxLength="100"/></label>
        <label>状态<input name="status" maxLength="40" placeholder="全部状态"/></label>
        <label>开始日期<input name="from" type="date"/></label>
        <label>结束日期<input name="to" type="date"/></label>
        <Button primary type="submit">查询</Button><Button type="reset">重置</Button>
      </form>
    </>}
    <Load read={read}>
      {!!unavailable.length&&<div role="alert" className="pt-alert pt-row">
        暂时无法读取 {unavailable.map(id=>items.find(t=>t.id===id)?.name||id).join('、')} 的记录。
        <Button onClick={read.reload}>重试</Button>
      </div>}
      {data&&!!data.items.length?<div className="pt-table-wrap">
        <table className="pt-ledger"><thead><tr>{columns.map(label=><th key={label}>{label}</th>)}</tr></thead>
          <tbody>{data.items.map(item=>{
            const tenant=items.find(t=>t.id===item.tenantId);
            const canResolve=tenant?.permissions?.includes('resolve')&&tenant?.status==='active';
            const cells=pending ? [item.tenantName,dateText(item.time),item.account,item.business,tokens(item.reserved),<ProviderEvidence item={item} compact/>]
              : [item.tenantName,dateText(item.time),item.label,item.account,tokens(item.amount),item.status];
            return <tr key={item.tenantId+':'+item.id}>
              {cells.map((v,i)=><td key={columns[i]} data-label={columns[i]}>{v||'—'}</td>)}
              <td>{pending&&canResolve?<Button onClick={e=>open({tenant,item,trigger:e.currentTarget})}>核对</Button>
                :pending&&!item.provider?<span className="pt-muted">仅查看</span>
                :<button className="pt-link" onClick={e=>setReceipt({item,trigger:e.currentTarget})}>查看详情</button>}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>:!unavailable.length&&<p className="pt-state">{pending&&!query.review?'暂无待对账记录。':'没有匹配记录，请调整筛选条件。'}</p>}
      {data&&<Pages total={data.total} page={page} size={data.pageSize} onPage={setPage}/>}
    </Load>
    {receipt&&<Receipt {...receipt} onClose={()=>setReceipt(null)}/>}
  </section>;
}
