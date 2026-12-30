import React, { useEffect, useMemo, useRef, useState } from 'react';
import { clinicalRegistryHref, hubVisibleRequest } from '../../../src/hub-source-api.js';
import {recruitmentLocations,clinicalRegistryOptions,filterClinicalRegistries,reconcileClinicalFilters,emptyClinicalFilters,clinicalFilterIdentity,rememberClinicalTrip,takeClinicalTrip} from '../../../src/clinical-registry-filters.js';
import './real-clinical.css';

const safeSource = url => typeof url === 'string' && /^https:\/\/[^\s/]+(?:\/|$)/i.test(url) ? url : null;

export function ClinicalRegistryFilters({query,onQuery,filters,options,onFilter,onReset,disabled}) {
  return <><label className="reg-search">搜索当前获准来源<input type="search" value={query} onChange={event=>onQuery(event.target.value)} placeholder="输入题名、注册号或疾病"/></label>
    {[['studyType','研究类型'],['disease','疾病'],['intervention','干预方式'],...(options.recruitment?[['recruitment','招募状态']]:[])].map(([key,label])=><label key={key}>{label}<select
      aria-label={label} value={filters[key]??''} disabled={disabled} style={{width:65}} title={filters[key]||'全部'} onChange={event=>onFilter(key,event.target.value)}>
      <option value="">全部</option>{options[key].map(value=><option key={value} value={value}>{value}</option>)}</select></label>)}
    <button type="button" onClick={onReset}>重置</button></>;
}

export function ClinicalRegistryRow({item,onDetail}) {
  const summary=item.studySummaryStatus==='approved'?item.studySummary:null;
  const waiting=item.studySummaryStatus==='pending_review'?'待审核':'尚无已核验数据';
  const recruitment=summary?.recruitment;
  return <tr><td className="reg-title"><a href={clinicalRegistryHref(item.documentId)} onClick={onDetail}>{item.title}</a></td>
    <td>{item.externalKey||'未提供'}</td><td>{summary?.studyType?.value||'未提供'}</td>
    <td>{item.sourceTargetCondition||'未提供'}</td>
    <td>{summary?.interventions?.some(x=>x.intervention?.value)?summary.interventions.map((x,i)=><React.Fragment key={x.id}>{i>0&&<br/>}{x.intervention?.value||'原快照未填写'}</React.Fragment>):'未提供'}</td>
    <td title={summary?.leadInstitution?.value?'登记的研究实施负责（组长）单位，并非全部研究中心':undefined}>{summary?.leadInstitution?.value||'未提供'}</td>
    <td>{recruitment?recruitmentLocations(recruitment).map(place=><div key={place}>{place}</div>):waiting}</td>
    <td>{recruitment?recruitment.status.value||'来源未披露':waiting}</td>
    <td><span>注册：{summary?.registeredOn?.value||'未提供'}</span><br/><span title="所存来源快照的最近更新日期，不是本平台入库时间">来源更新：{item.sourceUpdatedOn||'未提供'}</span></td>
    <td>{item.sourceName||'未提供'}</td><td className="reg-ops"><a href={clinicalRegistryHref(item.documentId)} onClick={onDetail}>查看方案</a>{safeSource(item.sourceUrl)&&<a href={item.sourceUrl} target="_blank" rel="noopener noreferrer">来源网站</a>}</td></tr>;
}

export function RealClinicalRegistries({getIdentity}={}) {
  const [state, setState] = useState({ status: 'loading', items: [] });
  const [query, setQuery] = useState('');
  const [filters,setFilters]=useState(emptyClinicalFilters);
  const active = useRef(null);
  const identityPending=useRef(false);
  const identityKey=useRef(null);
  const pendingTrip=useRef(null),position=useRef(null),table=useRef(null);
  useEffect(()=>{
    if(state.status!=='ready'||!position.current||!table.current)return;
    const trip=position.current;
    position.current=null;
    const node=[...table.current.querySelectorAll('.reg-title a')].find(a=>a.getAttribute('href')===trip.detail);
    if(!node)return;
    table.current.scrollTo(trip.left,trip.top);
    table.current.closest('main')?.scrollTo(0,trip.main);
    node.focus({preventScroll:true});
  },[state]);
  const remember = event => {
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    const el=table.current;
    rememberClinicalTrip(window,{identity:identityKey.current,detail:event.currentTarget.getAttribute('href'),query,filters,
      position:{top:el.scrollTop,left:el.scrollLeft,main:el.closest('main')?.scrollTop??0}});
  };
  const load = () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setState({ status: 'loading', items: [] });
    hubVisibleRequest('clinical-registries', { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) {
        const items=result.items??[];
        const trip=pendingTrip.current;
        pendingTrip.current=null;
        if(trip){setQuery(trip.query);position.current=trip.position;}
        setFilters(current=>reconcileClinicalFilters(trip?.filters??current,clinicalRegistryOptions(items)));
        setState({status:'ready',items});
      } })
      .catch(error => { if (!controller.signal.aborted) setState({ status: 'error', message: error.message, items: [] }); });
    return () => controller.abort();
  };
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible'&&!identityPending.current) load(); };
    const identity=event=>{active.current?.abort();setState({status:'loading',items:[]});
      const key=clinicalFilterIdentity(event.detail);
      if(key!==null){
        if(identityKey.current===null)pendingTrip.current=takeClinicalTrip(window,key);
        else if(identityKey.current!==key){pendingTrip.current=null;position.current=null;setFilters(emptyClinicalFilters());setQuery('');}
        identityKey.current=key;
      }
      identityPending.current=['checking','unavailable'].includes(event.detail?.status);if(!identityPending.current)load();};
    if(getIdentity)identity({detail:getIdentity()});else load();
    window.addEventListener('focus', refresh);
    window.addEventListener('qiyan:user-change',identity);
    document.addEventListener('visibilitychange', refresh);
    return () => { active.current?.abort(); window.removeEventListener('focus', refresh); window.removeEventListener('qiyan:user-change',identity); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  const options=useMemo(()=>clinicalRegistryOptions(state.items),[state.items]);
  const filtered=useMemo(()=>filterClinicalRegistries(state.items,{query,...filters}),[state.items,query,filters]);

  return <main className="platform-main reg-board real-registry" aria-busy={state.status === 'loading'}>
    <div className="real-registry__content">
    <div className="reg-view-row"><div className="reg-views"><button type="button" className="on">研究列表</button></div></div>
    <section className="reg-filters"><div className="reg-bar"><ClinicalRegistryFilters query={query} onQuery={setQuery} filters={filters} options={options}
      onFilter={(key,value)=>setFilters(current=>({...current,[key]:value}))} onReset={()=>{setQuery('');setFilters(emptyClinicalFilters());}} disabled={state.status!=='ready'}/></div>
      <div className="reg-meta"><p>当前可见 {state.status==='ready'?filtered.length:'—'} 条注册来源。</p></div></section>
    {state.status === 'loading' && <section className="real-registry__state" role="status">正在读取已审核注册来源…</section>}
    {state.status === 'error' && <section className="real-registry__state" role="alert">
      <h3>暂时无法读取注册来源</h3><p>{state.message}</p><button type="button" onClick={load}>重试</button>
    </section>}
    <section className="reg-panel"><div className="reg-table-wrap" ref={table}><table><thead><tr>{['研究题目','注册号','研究类型','主要疾病','干预方式','牵头机构','实施地点','招募状态（快照）','注册日期 / 来源更新','来源','操作'].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{filtered.map(item=><ClinicalRegistryRow key={item.documentId} item={item} onDetail={remember}/>)}</tbody></table></div>
      {state.status==='ready'&&(state.items.length === 0 ? <section className="real-registry__state"><h3>暂无已审核注册来源</h3><p>来源入库不等于获准公开。待管理员完成权利核验和展示审核后，记录会出现在这里。</p></section>
        : filtered.length === 0 ? <section className="real-registry__state"><h3>没有符合条件的来源</h3><p>请调整筛选条件或搜索词，或点击重置。</p></section>
        : null)}</section>
      <p className="real-registry__disclaimer">招募状态以登记快照为准。点击“查看方案”核对来源与研究地点。</p>
    </div>
  </main>;
}
