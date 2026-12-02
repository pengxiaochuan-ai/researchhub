// Synthetic component fixture on the existing Vite entry; no API or credentials.
import React,{useState}from'react';import{createRoot}from'react-dom/client';
import{ArticleWorkspace}from'../../pages/shared/ArticleAgentPanel.jsx';
import'../../src/design-tokens.css';import'../../pages/ai01/src/style.css';import'../../pages/shared/real-ai-workspace.css';
const binding={recordId:'pmc-PMC99001001',articleVersion:'PMC99001001.1',rawSha256:'a'.repeat(64),reviewVersion:'article:1'};
function pack(key){return{packHash:key,binding,coverage:{notice:'合成定位材料，非科研结论',characters:600},omissions:[],fragments:[1,2,3].map(i=>({id:'fragment-'+i,field:'body',offset:i*200,length:200,text:(key+' 原文段落 '+i+'。').repeat(22),locator:{kind:'jats',section:'合成方法'}}))};}
function message(id,pack,key){return{id,role:'assistant',content:'## 合成回答 '+key+'\n\n用于核对引用定位，不是科研结论。',meta:{sourceStatus:'current',provenance:{articleEvidence:pack,articleResponseValidation:{response:{observations:{fragmentIds:['fragment-'+key]}}}}}};}
const first=pack('甲包'),second=pack('乙包'),messages=[message('answer-1',first,3),message('answer-2',second,2)];
function Fixture(){
 const[mode,setMode]=useState('ready');window.articleReferenceHarness={setMode};
 const article={binding,title:'合成固定文章',coverage:first.coverage,evidence:first,execution:{canStart:false},omissions:[]};
 const role=new URLSearchParams(location.search).get('role')==='admin'?'tenant_admin':'researcher';
 return <div className="real-ai-workspace" style={{height:'100vh',display:'flex',flexDirection:'column'}}><ArticleWorkspace view={{kind:mode==='restricted'?'restricted':'ready',paused:mode==='paused',article,messages:mode==='restricted'?[]:messages,phase:'completed'}} user={{role,displayName:role==='tenant_admin'?'合成管理员':'合成科研人员'}}/></div>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
