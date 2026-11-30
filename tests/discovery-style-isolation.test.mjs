import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import postcss from 'postcss';
test('shared opportunity component never loads the legacy global page stylesheet',()=>{
 const source=readFileSync(new URL('../pages/shared/RealResearchOpportunities.jsx',import.meta.url),'utf8');
 assert(!source.includes("import '../o01/src/style.css'"));
 assert(source.includes("import './discovery-opportunity-base.css'"));
});
test('all opportunity visual rules stay in their O01/O02 page scope',()=>{
 const css=readFileSync(new URL('../pages/shared/discovery-opportunity-base.css',import.meta.url),'utf8');
 let count=0;
 postcss.parse(css).walkRules(rule=>{
  if(rule.parent.type==='atrule'&&/keyframes$/.test(rule.parent.name))return;
  for(const selector of rule.selectors){assert(selector.startsWith(':where(body[data-platform-page="o01"],body[data-platform-page="o02"])'),selector);count++;}
 });
 assert(count>20);
});
