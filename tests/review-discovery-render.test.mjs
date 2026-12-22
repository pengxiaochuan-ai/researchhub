import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const require=createRequire(import.meta.url);
const esbuild=createRequire(require.resolve('vite/package.json'))('esbuild');
const entry=fileURLToPath(new URL('../pages/shared/ReviewDiscovery.jsx',import.meta.url));
const bundle=esbuild.buildSync({entryPoints:[entry],bundle:true,write:false,platform:'node',
 format:'cjs',packages:'external',loader:{'.css':'empty'}});
const mod={exports:{}};
new Function('require','module',bundle.outputFiles[0].text)(require,mod);
const render=result=>renderToStaticMarkup(React.createElement(mod.exports.DiscoveryOutcome,{
 record:{at:'2026-12-22T07:55:00Z',result:{limitations:[],...result}}
}));

function trend(){
 const years=[2024,2025];
 const trends=[{index:'europepmc',previous:221,current:247,change:26},{index:'pubmed',previous:229,current:274,change:45}];
 const receipts=trends.flatMap(row=>years.map((year,i)=>({index:row.index,year,status:'complete',
  total:i?row.current:row.previous,returned:10,crossDuplicates:0,identifierConflicts:0})));
 return {kind:'trend',status:'partial',years,trends,receipts};
}
const paper=(id,match)=>({title:'论文 '+id,index:'pubmed',match,overlap:false,url:'https://pubmed.ncbi.nlm.nih.gov/'+id+'/'});

test('all four counts survive a date exclusion and the reader can see which year and index excluded it',()=>{
 const result=trend();
 Object.assign(result.receipts[2],{status:'partial',omitted:1,omissions:{dateOutsideRange:1},returned:9});
 const html=render(result);
 assert.match(html,/年度命中数已取得，部分题录未纳入/);
 assert.match(html,/PubMed 2024 年 · 排除 1 条题录（日期超出检索年份 1 条）/);
 assert.match(html,/PubMed 2024 · 命中 229 条，通过校验 9 条/);
 assert.match(html,/<td>229<\/td><td>274<\/td><td>\+45<\/td>/);
 assert.doesNotMatch(html,/部分检索未完成|读取失败/);
});

test('missing counts are not zero, and a valid zero remains comparable',()=>{
 const result=trend();
 Object.assign(result.receipts[2],{status:'failed',reason:'RESEARCH_INDEX_TIMEOUT',total:null});
 Object.assign(result.receipts[3],{total:0,returned:0});
 Object.assign(result.trends[1],{previous:null,current:0,change:null});
 const html=render(result);
 assert.match(html,/部分年度命中数未核实/);
 assert.match(html,/<td>未核实<\/td><td>0<\/td><td>未核实<\/td>/);
 assert.match(html,/索引响应超时/);
 assert.doesNotMatch(html,/年度命中数已取得|排除/);
 result.receipts.splice(2,1);
 assert.doesNotMatch(render(result),/年度命中数已取得/);
});

test('novelty groups are mutually exclusive and candidate evidence retains the original quote and link',()=>{
 const papers=[{...paper(1,'candidate'),quote:'原始分组句。',overlap:true,previousIds:['W4']},
  paper(2,'different'),paper(3,'unclear'),paper(4,'unclear')];
 const html=render({kind:'novelty',status:'complete',papers,receipts:[]});
 assert.match(html,/去重后共 4 篇，相似对照候选 1 篇，对照不同 1 篇，信息不足 2 篇/);
 assert.match(html,/分组相似不代表研究人群相同/);
 assert.match(html,/原文中的研究人群、分组和结局，不能据此认定为首创/);
 assert.match(html,/原清单 W4/);
 assert.match(html,/<blockquote>原始分组句。<\/blockquote>/);
 assert.ok(html.includes('href="'+papers[0].url+'"'));
 assert.doesNotMatch(html,/未检出同类对照/);
});

test('ambiguous, empty and failed searches never imply novelty or invent candidates',()=>{
 const result={kind:'novelty',status:'complete',papers:[paper(1,'unclear')],receipts:[]};
 assert.match(render(result),/候选 0 篇，对照不同 0 篇，信息不足 1 篇/);
 result.papers=[];
 assert.match(render(result),/无可供比较的题录，无法判断/);
 result.status='failed';
 result.receipts=[{index:'pubmed',status:'failed',reason:'RESEARCH_INDEX_DESTINATION'}];
 const html=render(result);
 assert.match(html,/网络地址未能通过核对/);
 assert.doesNotMatch(html,/未检出|候选|去重后共|可供比较/);
});
