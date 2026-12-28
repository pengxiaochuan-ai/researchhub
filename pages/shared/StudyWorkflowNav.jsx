import React from 'react';
import {Button} from './Components.jsx';
import {studyWorkflowStages} from '../../src/study-workflow-stages.js';

function revealFocusedStep(event){
 const node=event.target;
 const top=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--layout-topbar'))||0;
 if(node.getBoundingClientRect().top<top+12)node.scrollIntoView({block:'center',inline:'nearest'});
}

export default function StudyWorkflowNav({item,studyId,onRetry,active}){
 let stages;
 try{stages=studyWorkflowStages(item,studyId);}
 catch(e){return <div role="alert"><p>{e.message}</p><Button onClick={onRetry}>重新读取概览</Button></div>;}
 return <nav onFocusCapture={revealFocusedStep} className="rh-study-flow" aria-label="当前课题流程">
  <ol>{stages.map((stage,index)=>{
   const content=<><span>{index+1}. {stage.label}</span>{!stage.href&&<p>{stage.detail}</p>}</>;
   return <li key={stage.key}>{stage.href
    ? <a href={stage.href} aria-current={stage.key===active?'step':undefined}>{content}</a>
    : <div aria-disabled="true">{content}</div>}</li>;
  })}</ol>
 </nav>;
}
