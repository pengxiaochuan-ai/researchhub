import {displayDate} from '../../src/display-date.mjs';
import React,{useEffect,useState} from 'react';
import {Card,Stats,Button} from './Components.jsx';
import {RESEARCH_ASSET_LABELS} from '../../src/research-assets-session.js';
import {makeCatalogAssetUrl} from '../../src/research-assets-catalog-session.js';
import {AssetMainView,AssetRecommendations,AssetTrend,AssetPreviewExtra,AssetCollaborationViews} from './ResearchAssetViews.jsx';
import './real-workspace-entry.css';
import './real-entry-layouts.css';
import './research-assets-catalog.css';

export const ASSET_STATE_LABELS={draft:'草稿',in_review:'待审核',changes_requested:'待修订',approved:'已审核',released:'已发布',withdrawn:'已撤回',expired:'已到期'};
const scopeLabels={private:'私有',received:'收到的共享',sent:'发出的共享'};
const sourceLabels={author:'手工整理',knowledge:'知识资料',artifact:'已有科研产物',upload:'上传文件'};
const mainTabs={list:'资产列表',graph:'资产图谱',contributions:'我的贡献',collaborations:'共享与协作',trash:'回收站'};
const detailTabs={basic:'基本信息',versions:'版本历史',relations:'关联资产',citations:'引用情况'};
const showDate=v=>displayDate(v,'second');
function Collaborations({value,blocked,onUsage,onPage}){
 const labels={pending:'待处理',approved:'已授予',rejected:'已拒绝',revoked:'已撤销',expired:'已到期'},purposeLabels={read_body:'阅读正文',cite:'书目引用'};
 if(blocked)return <p>当前内容不可用，请先处理页面提示。</p>;
 if(!value)return <p role="status">正在核对当前用途申请…</p>;
 return <><div className="real-asset-table" tabIndex={0} aria-label="用途申请与许可，可横向滚动"><table><thead><tr>{['资产名称','固定版本','接收人','使用目的','用途','状态','到期时间','操作'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{value.items.map(r=><tr key={r.requestId}><td>{r.title}</td><td>v{r.version}</td><td>{r.recipientName}</td><td>{r.purpose}</td><td>{r.actions.map(a=>purposeLabels[a]).join('、')}</td><td>{labels[r.state]}</td><td>{showDate(r.expiresAt)}</td><td>{r.canProcess&&r.state==='pending'?<Button onClick={()=>onUsage?.({assetId:r.assetId,version:r.version,action:'decide',requestId:r.requestId})}>处理申请</Button>:r.canManage&&['pending','approved'].includes(r.state)?<Button onClick={()=>onUsage?.({assetId:r.assetId,version:r.version,action:'revoke',requestId:r.requestId})}>撤销许可</Button>:'—'}</td></tr>)}{!value.items.length&&<tr><td colSpan={8}>暂无符合当前条件的用途申请或许可。</td></tr>}</tbody></table></div><div className="pagination"><span>共 {value.total} 条 · 第 {value.page} 页</span><Button disabled={value.page<=1} onClick={()=>onPage(value.page-1)}>上一页</Button><Button disabled={value.page*value.pageSize>=value.total} onClick={()=>onPage(value.page+1)}>下一页</Button></div></>;
}

function Preview({value,route,status,message,onSelect,returnTo,onEdit,onGovernance,onUsage,onLifecycle,onRecover,recovery}){
 const [more,setMore]=useState(false);useEffect(()=>setMore(false),[value?.id,value?.version]);
 const assetScope=value?{studyGroupId:value.studyGroupId,researchProjectId:value.researchProjectId}:route.scope;
 const href=value&&makeCatalogAssetUrl(assetScope,value.id,value.version,returnTo);
 return <Card className="form-block"><header className="card-head"><h2>资产详情</h2>{href&&<a href={href}>查看详情 →</a>}</header>
  <h3>{value?.metadata.title??'选择资产后预览'}</h3>
  {value&&<><div className="tag-row"><span className="pill">{RESEARCH_ASSET_LABELS[value.kind]}</span><span className="pill">{ASSET_STATE_LABELS[value.state]??'状态待核对'}</span><span className="pill">v{value.version}{value.isHistorical?' · 历史版本':''}</span>{value.metadata.analysisNature==='method_description'&&<span className="pill">方法说明 · 未执行</span>}</div><p>{value.metadata.summary}</p></>}
  <div className="ui-tabs">{Object.entries(detailTabs).map(([key,label])=><button type="button" key={key} className={route.previewTab===key?'active':''} aria-pressed={route.previewTab===key} onClick={()=>onSelect?.({previewTab:key})}>{label}</button>)}</div>
  {status==='loading'?<p role="status">正在读取固定版本…</p>:message?<p role="alert">{message}</p>:!value?<p>从左侧选择需要核对的资产。</p>:route.previewTab==='basic'?<div className="detail-list">
   {[['版本','v'+value.version],['负责人',value.owner?.displayName??'未提供'],['作者',value.metadata.author??'未提供'],['用途',value.metadata.purpose??'未提供'],['适用限制',value.metadata.limitations??'未提供'],['来源',sourceLabels[value.sourceKind]??'待核对'],['版本时间',showDate(value.createdAt)]].map(([k,v])=><p key={k}><span>{k}</span><b>{v}</b></p>)}
   <p>{value.bodyAccess==='restricted'?'当前可查看摘要；查看正文需获得本版使用许可。':'正文可从详情页核对。'}</p>
  </div>:route.previewTab==='versions'?<ul>{value.versions.map(v=><li key={v.version}><button type="button" onClick={()=>onSelect?.({selectedAssetId:value.id,selectedVersion:v.version})}>v{v.version}</button> · {showDate(v.createdAt)}</li>)}</ul>:<AssetPreviewExtra value={value} tab={route.previewTab} scope={assetScope} onSelect={onSelect}/>}
  <div className="tag-row">{value?.canActions.includes('cite')&&<Button onClick={()=>onUsage?.({assetId:value.id,version:value.version,action:'cite'})}>引用此资产</Button>}{value?.canActions.includes('request_access')&&<Button onClick={()=>onUsage?.({assetId:value.id,version:value.version,action:'request'})}>申请使用</Button>}{(recovery||value?.canActions?.some(a=>['edit','submit','review','release','withdraw','share','manage_access','trash'].includes(a)))&&<Button aria-expanded={more} onClick={()=>setMore(v=>!v)}>更多操作</Button>}</div>
  {more&&(value||recovery)&&<div className="tag-row">{recovery&&<Button onClick={()=>{setMore(false);onRecover?.();}}>继续上次操作</Button>}{value?.canActions.includes('edit')&&<Button onClick={()=>{setMore(false);onEdit?.({assetId:value.id,version:value.version});}}>修订内容</Button>}{Object.entries({submit:'提交审核',review:'审核资产',release:'发布摘要',withdraw:'撤回发布'}).filter(([key])=>value?.canActions.includes(key)).map(([action,label])=><Button key={action} onClick={()=>{setMore(false);onGovernance?.({assetId:value.id,version:value.version,action});}}>{label}</Button>)}{Object.entries({share:'指定共享',manage_access:'用途申请与许可'}).filter(([key])=>value?.canActions.includes(key)).map(([key,label])=><Button key={key} onClick={()=>{setMore(false);onUsage?.({assetId:value.id,version:value.version,action:key==='share'?'share':'manage'});}}>{label}</Button>)}{value?.canActions.includes('trash')&&<Button danger onClick={()=>{setMore(false);onLifecycle?.({assetId:value.id,version:value.version,action:'trash'});}}>移入回收站</Button>}</div>}
 </Card>;
}

export default function ResearchAssetCatalog({state,route,scopes=[],onChange,onSelect,onRetry,onEdit,onGovernance,onUsage,onLifecycle,onNextRecommendation,onRetryRecommendations,onRecover,recovery,notice,returnTo='/pages/a01/',rootRef,onClickCapture}){
 const [search,setSearch]=useState(route.query.q);useEffect(()=>setSearch(route.query.q),[route.query.q]);
 const ready=state.status==='ready',catalog=ready?state.catalog:null;
 const change=(key,value)=>onChange?.({[key]:value,page:1,selectedAssetId:null,selectedVersion:null,scroll:0});
 const filters=[['kind','资产类型',RESEARCH_ASSET_LABELS],['domain','研究领域',Object.fromEntries((catalog?.filterOptions.domains??[]).map(x=>[x,x]))],['status','资产状态',ASSET_STATE_LABELS],['scope','共享范围',scopeLabels],['source','来源',sourceLabels]];
 const sort=key=>onChange?.({sort:key,direction:route.query.sort===key&&route.query.direction==='asc'?'desc':'asc',page:1});
 const pages=Math.max(1,Math.ceil((catalog?.total??0)/route.query.pageSize));
 return <main ref={rootRef} onClickCapture={onClickCapture} className="platform-main real-workspace-entry real-asset-entry research-asset-catalog"><div className="content stack">
  {notice&&<p role="alert">{notice}</p>}
  <Stats items={['all',...Object.keys(RESEARCH_ASSET_LABELS)].map(key=>({label:key==='all'?'全部资产':RESEARCH_ASSET_LABELS[key],value:catalog?String(catalog.stats[key]):'—'}))}/>
  <div className="two-col real-assets-grid"><div className="stack"><Card>
   <div className="ui-tabs">{Object.entries(mainTabs).map(([key,label])=><button key={key} type="button" className={route.tab===key?'active':''} aria-pressed={route.tab===key} onClick={()=>onChange?.({tab:key,page:1})}>{label}</button>)}</div>
   <div className="toolbar toolbar-split"><form className="asset-catalog-search" onSubmit={e=>{e.preventDefault();change('q',search.trim());}}><label>搜索资产<input type="search" maxLength={120} value={search} onChange={e=>setSearch(e.target.value)} placeholder="题名或摘要"/></label><Button type="submit">搜索</Button></form>
    {filters.map(([key,label,options])=><label key={key}>{label}<select value={route.query[key]} disabled={!ready} onChange={e=>change(key,e.target.value)}><option value="all">全部</option>{Object.entries(options).map(([v,text])=><option key={v} value={v}>{text}</option>)}</select></label>)}
   </div>
   <div className="real-asset-study"><label>研究筛选<select aria-label="研究筛选" disabled={state.status==='loading'||state.status==='signed-out'} value={route.scope?route.scope.studyGroupId+':'+route.scope.researchProjectId:''} onChange={e=>{const scope=scopes.find(x=>x.studyGroupId+':'+x.researchProjectId===e.target.value);onChange?.({studyGroupId:scope?.studyGroupId??null,researchProjectId:scope?.researchProjectId??null,selectedAssetId:null,selectedVersion:null,page:1});}}><option value="">全部可访问研究</option>{scopes.map(x=><option key={x.studyGroupId+':'+x.researchProjectId} value={x.studyGroupId+':'+x.researchProjectId}>{x.label}</option>)}</select></label></div>
   {state.status==='error'?<div role="alert" className="form-block"><p>{state.message}</p><Button onClick={onRetry}>重新读取</Button></div>:state.status==='signed-out'?<p role="status">请先<a href={'/pages/p003/?returnTo='+encodeURIComponent(returnTo)}>登录</a>。</p>:state.status==='choose-study'?<p role="status">选择一个已授权研究，查看资产。</p>:state.status==='loading'?<p role="status">正在核对当前资产…</p>:null}
   {route.tab==='list'?<><div className="real-asset-table" tabIndex={0} aria-label="科研资产表格，可横向滚动"><table><thead><tr>{['资产名称','资产类型','相关研究/来源','版本','状态','共享范围','负责人','更新时间','操作'].map((text,i)=><th key={text} aria-sort={[0,1,7].includes(i)?route.query.sort===({0:'title',1:'kind',7:'updatedAt'})[i]?route.query.direction==='asc'?'ascending':'descending':'none':undefined}>{[0,1,7].includes(i)?<button type="button" onClick={()=>sort(({0:'title',1:'kind',7:'updatedAt'})[i])}>{text}{route.query.sort===({0:'title',1:'kind',7:'updatedAt'})[i]?(route.query.direction==='asc'?' ↑':' ↓'):''}</button>:text}</th>)}</tr></thead><tbody>
    {catalog?.items.map(row=><tr key={row.id} className={route.selection?.id===row.id?'selected':''}><td><button className="asset-catalog-name" type="button" onClick={()=>onSelect?.({selectedAssetId:row.id,selectedVersion:row.version,previewTab:'basic'})}>{row.title}</button></td><td>{RESEARCH_ASSET_LABELS[row.kind]}</td><td>{row.sourceStudy.name}</td><td>v{row.version}</td><td>{ASSET_STATE_LABELS[row.state]}</td><td>{scopeLabels[row.scope]}</td><td>{row.owner.displayName}</td><td>{showDate(row.updatedAt)}</td><td><a href={makeCatalogAssetUrl(row.assetScope??route.scope,row.id,row.version,returnTo)}>查看</a></td></tr>)}
    {catalog&&!catalog.items.length&&<tr><td colSpan={9}>{catalog.stats.all===0?'当前范围暂无可查看的资产。':'没有符合当前条件的资产。'}</td></tr>}
   </tbody></table></div><div className="pagination"><span>{catalog?'共 '+catalog.total+' 条 · 第 '+catalog.page+' 页':'—'}</span><label>每页<select value={route.query.pageSize} onChange={e=>change('pageSize',e.target.value)}>{[5,10,20,50].map(n=><option key={n} value={n}>{n} 条</option>)}</select></label><Button disabled={!catalog||catalog.page===1} onClick={()=>onChange?.({page:catalog.page-1})}>上一页</Button><Button disabled={!catalog||catalog.page>=pages} onClick={()=>onChange?.({page:catalog.page+1})}>下一页</Button></div></>:route.tab==='collaborations'?<><AssetCollaborationViews value={state.collaborations} view={route.collaborationView} onChange={view=>onChange?.({collaborationView:view,page:1})}/><Collaborations blocked={!ready&&state.status!=='loading'} value={state.collaborations} onUsage={onUsage} onPage={page=>onChange?.({page})}/></>:<AssetMainView blocked={!ready&&state.status!=='loading'} type={route.tab} value={state.mainView?.value} error={state.mainView?.error} scope={route.scope} onSelect={onSelect} onLifecycle={onLifecycle} onPage={page=>onChange?.({page})} onRetry={onRetry}/>}
  </Card><Card title="推荐资产"><AssetRecommendations blocked={!ready&&state.status!=='loading'} value={state.recommendations?.value} error={state.recommendations?.error} scope={route.scope} onSelect={onSelect} onNext={onNextRecommendation} onRetry={onRetryRecommendations}/></Card></div>
  <div className="stack"><Preview value={state.preview} route={route} status={state.previewStatus} message={state.previewError} onSelect={onSelect} returnTo={returnTo} onEdit={onEdit} onGovernance={onGovernance} onUsage={onUsage} onLifecycle={onLifecycle} onRecover={onRecover} recovery={recovery}/><Card title="资产使用趋势"><AssetTrend blocked={!ready&&state.status!=='loading'} value={state.trend?.value} error={state.trend?.error} onRetry={onRetry}/></Card></div></div>
 </div></main>;
}
