import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false},appType:'custom',logLevel:'error'});
after(()=>vite.close());

test('real C01 has no unavailable status filter or permanently disabled paging',async()=>{
 const {RealClinicalRegistries}=await vite.ssrLoadModule('/pages/c01/src/RealClinicalRegistries.jsx');
 const html=renderToStaticMarkup(React.createElement(RealClinicalRegistries));
 assert.doesNotMatch(html,/研究状态（暂不可用）|研究状态筛选|上一页|下一页/);
 assert.match(html,/<th>研究状态<\/th>/);
 assert.match(html,/当前可见/);
});

test('real E01 keeps the applied search and evidence views without inactive controls',async()=>{
 const {RealEvidence}=await vite.ssrLoadModule('/pages/e01/src/RealEvidence.jsx');
 const html=renderToStaticMarkup(React.createElement(RealEvidence));
 assert.doesNotMatch(html,/排序（暂不可用）|来源顺序|>图表<|>主要结果<|>引用网络<|>相关研究</);
 for(const text of ['应用筛选','清空全部','摘要','研究设计','选中论文预览'])assert(html.includes(text));
});

test('real G02 source review retains the knowledge link and hides inactive reports and date controls',()=>{
 const source=readFileSync(new URL('../src/platform-shell.js',import.meta.url),'utf8');
 const code=source.slice(source.indexOf("if (pageId === 'g02') {",source.indexOf('function mountContextHeader')));
 const config=code.slice(0,code.indexOf("if (pageId === 'e01')"));
 assert.match(config,/知识库治理.*'k01'.*view: null/);
 assert.doesNotMatch(config,/下载治理报告|日期范围/);
});
