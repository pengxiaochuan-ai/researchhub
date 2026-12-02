import test,{after}from'node:test';import assert from'node:assert/strict';import{createServer}from'vite';
const server=await createServer({configFile:false,esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false},appType:'custom',logLevel:'error'});after(()=>server.close());
const api=await server.ssrLoadModule('/pages/shared/ArticleAgentPanel.jsx');
test('reference selection uses only current fixed-pack structured citations in original source order',()=>{
 assert.equal(typeof api.articleCitedFragmentIds,'function');
 const m={meta:{sourceStatus:'current',provenance:{
  articleEvidence:{fragments:[{id:'fragment-1'},{id:'fragment-2'},{id:'fragment-3'}]},
  articleResponseValidation:{response:{researchType:{fragmentIds:['fragment-3','missing']},observations:{fragmentIds:['fragment-2','fragment-3']}}},
 }}};
 assert.deepEqual(api.articleCitedFragmentIds(m),['fragment-2','fragment-3']);
 assert.deepEqual(api.articleCitedFragmentIds({...m,meta:{...m.meta,sourceStatus:'restricted'}}),[]);
 assert.deepEqual(api.articleCitedFragmentIds({meta:{sourceStatus:'current',provenance:{articleEvidence:{fragments:[{id:'first'}]}}}}),[]);
});
function fixture(){
 const details={open:false};const outer={scrollTop:900,scrollHeight:1800,clientHeight:600,overflowY:'auto',parentElement:null};
 const rail={scrollTop:250,scrollHeight:1500,clientHeight:500,overflowY:'auto',parentElement:outer,getBoundingClientRect:()=>({top:100})};
 const first={getAttribute:()=> 'fragment-1',parentElement:rail,getBoundingClientRect:()=>({top:150}),focus(options){this.focusOptions=options;}};
 const second={...first,getAttribute:()=> 'fragment-2',getBoundingClientRect:()=>({top:450}),focus(options){this.focusOptions=options;}};
 const root={ownerDocument:{defaultView:{getComputedStyle:e=>({overflowY:e.overflowY})}},querySelector:()=>details,querySelectorAll:()=>[first,second]};return{root,details,outer,rail,first,second};
}
test('reveal opens evidence and focuses/scolls its nearest scroll container, including repeated clicks',()=>{
 assert.equal(typeof api.revealArticleEvidence,'function');const f=fixture();
 api.revealArticleEvidence(f.root,['fragment-2']);assert.equal(f.details.open,true);assert.deepEqual(f.second.focusOptions,{preventScroll:true});assert.equal(f.rail.scrollTop,592);assert.equal(f.outer.scrollTop,900);
 f.details.open=false;api.revealArticleEvidence(f.root,['fragment-2']);assert.equal(f.details.open,true);
});
test('missing historical citation opens its first existing fragment without inventing a target',()=>{
 const f=fixture();api.revealArticleEvidence(f.root,['nonexistent']);assert.deepEqual(f.first.focusOptions,{preventScroll:true});assert.equal(f.rail.scrollTop,292);
 assert.doesNotThrow(()=>api.revealArticleEvidence(null,[]));
});
test('source comparison includes both validated sides but never another pack fragment',()=>{
 const message={meta:{sourceStatus:'current',provenance:{articleEvidence:{fragments:[{id:'fragment-1'},{id:'fragment-2'},{id:'fragment-3'}]},articleResponseValidation:{
  response:{limitations:{fragmentIds:['fragment-1']}},
  sourceComparison:{pairs:[{abstract:{fragmentId:'fragment-2'},body:{fragmentId:'fragment-3'}},{body:{fragmentId:'foreign'}}]},
 }}}};
 assert.deepEqual(api.articleCitedFragmentIds(message),['fragment-1','fragment-2','fragment-3']);
});
