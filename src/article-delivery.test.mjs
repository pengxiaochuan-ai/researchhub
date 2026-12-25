import test from'node:test';import assert from'node:assert/strict';import{articleDeliveryStatus}from'./article-delivery.js';
import * as delivery from './article-delivery.js';
test('reading text uses only the current backend projection bound to the sealed answer and unchanged status',()=>{
 const m={role:'assistant',content:'sealed original',meta:{sourceStatus:'current',provenance:{articleResponseValidation:{schema:'rh-article-response.v11',textHash:'a'.repeat(64),sections:['researchType','observations','limitations','relevance'].map(key=>({key,action:key==='limitations'?'annotated':'continue'}))}},articleReading:{schema:'rh-article-reading.v1',sourceTextHash:'a'.repeat(64),deliveryStatus:'partial',text:'readable projection'}}};
 assert.equal(delivery.articleReadingText(m),'readable projection');
 for(const edit of [m=>m.meta.sourceStatus='restricted',m=>m.meta.articleReading.sourceTextHash='b'.repeat(64),m=>m.meta.articleReading.deliveryStatus='complete',m=>{delete m.meta.provenance.articleResponseValidation.sections;m.meta.articleReading.deliveryStatus=null;},m=>m.role='user',m=>m.meta.provenance.articleResponseValidation.schema='rh-article-response.v10']){const x=structuredClone(m);edit(x);assert.equal(delivery.articleReadingText(x),'sealed original');}
});
test('article presentation distinguishes partial verified delivery from completed execution and restricted/unknown evidence',()=>{const m={meta:{sourceStatus:'current',provenance:{articleResponseValidation:{schema:'rh-article-response.v4',sections:['researchType','observations','limitations','relevance'].map(key=>({key,action:'continue'}))}}}};assert.equal(articleDeliveryStatus(m),'complete');m.meta.provenance.articleResponseValidation.sections[0].action='withheld';assert.equal(articleDeliveryStatus(m),'partial');m.meta.sourceStatus='restricted';assert.equal(articleDeliveryStatus(m),null);});

test('selected results use only current complete author rows aligned to the original time headings',()=>{
 const fragment={id:'r1',field:'table',complete:true,locator:{kind:'table',label:'Table 2',columns:[['Scale','Baseline','Follow-up']]},text:'["PSQI","13",""]'};
 const m={role:'assistant',content:'not the original values',meta:{sourceStatus:'current',provenance:{
  articleEvidence:{policyVersion:'rh-article-evidence-v6',fragments:[fragment]},
  articleResponseValidation:{schema:'rh-article-response.v12',sections:['researchType','observations','limitations','relevance'].map(key=>({key,action:'continue'}))}}}};
 assert.deepEqual(delivery.selectedTableRows(m),[{id:'r1',name:'PSQI',title:'Table 2',entries:[{heading:'Baseline',value:'13'},{heading:'Follow-up',value:''}]}]);
 for(const edit of [v=>v.meta.sourceStatus='restricted',v=>v.meta.provenance.articleEvidence.policyVersion='rh-article-evidence-v5',
  (_,f)=>f.complete=false,(_,f)=>f.text='["PSQI","13"]',(_,f)=>f.locator.columns[0][2]='',(_,f)=>f.text='malformed']){
  const v=structuredClone(m);edit(v,v.meta.provenance.articleEvidence.fragments[0]);assert.deepEqual(delivery.selectedTableRows(v),[]);
 }
});

test('only a verified reading with original rows can move its intact appendix under a disclosure',()=>{
 const hash='f'.repeat(64),marker='\n\n---\n\n**附：原文数值依据**\n\n';
 const text='核对方向'+marker+'原始列名和引文 [1]';
 const fragment={id:'f',field:'table',complete:true,locator:{kind:'table',columns:[['item','time']]},text:'["name",""]'};
 const m={role:'assistant',content:'sealed',meta:{sourceStatus:'current',articleReading:{schema:'rh-article-reading.v1',sourceTextHash:hash,deliveryStatus:'complete',text},
  provenance:{articleEvidence:{policyVersion:'rh-article-evidence-v6',fragments:[fragment]},articleResponseValidation:{schema:'rh-article-response.v12',textHash:hash,sections:['researchType','observations','limitations','relevance'].map(key=>({key,action:'continue'}))}}}};
 const v=delivery.articleReadout(m);assert.equal(v.text,'核对方向');assert.equal(v.text+marker+v.appendix,text);
 m.meta.articleReading.text+=marker+'another';assert.equal(delivery.articleReadout(m).appendix,undefined);
 m.meta.sourceStatus='restricted';assert.deepEqual(delivery.articleReadout(m),{text:'sealed',rows:[]});
});
