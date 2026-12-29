import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {withVisitInstruments} from '../server/research-execution/visit-instruments.mjs';
import {withScores} from '../server/research-capture/forms.mjs';

const require=createRequire(import.meta.url);
const protocol=(id,status,n)=>({
 id,status,versionNumber:n,revision:'revision-'+id,title:'模拟方案 '+id,purpose:'模拟研究',
 primaryOutcomes:[],secondaryOutcomes:[],methodsSummary:'',populationSummary:'',statisticsSummary:'',visitPlans:[]
});

// Controlled responses in an isolated Chrome context. No research is written.
test('S11 opens the executing version, starts a separate draft, recovers interrupted create and keeps dirty edits pinned',
 {skip:process.env.RH_FEATURE_UI_TEST!=='1'},async()=>{
 const {build}=createRequire(require.resolve('vite'))('esbuild');
 const {outputFiles}=await build({
  bundle:true,write:false,outfile:'preview.js',define:{'import.meta.env':'{}','process.env.NODE_ENV':'"production"'},
  stdin:{loader:'jsx',resolveDir:process.cwd(),contents:[
   'import React from "react";import {createRoot} from "react-dom/client";',
   'import {setPlatformUser} from "./src/platform-user.js";',
   'import "./src/design-tokens.css";import "./pages/shared/workflow-pages.css";',
   'import FormalPreparation from "./pages/shared/FormalPreparation.jsx";',
   'setPlatformUser({id:"owner",authenticated:true,authVersion:1});',
   'createRoot(document.getElementById("root")).render(<FormalPreparation pageId="s11"/>);'
  ].join('\n')}
 });
 const {chromium}=process.env.RH_PLAYWRIGHT?require(process.env.RH_PLAYWRIGHT):
  createRequire(homedir()+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const p=await browser.newPage(),errors=[],writes=[];
 p.setDefaultTimeout(4500);
 p.on('pageerror',e=>errors.push(e.message));
 const url='https://feature.invalid/pages/s11/?formalPreparation=1&studyId=study';
 const protocols=[protocol('active','executing',1)];
 const catalogue=withScores(withVisitInstruments({forms:[],scales:[],outcomes:[]},
  {tenantId:'tenant',studyGroupId:'group',executionProjectId:'project',capabilities:{canConfigure:true}}));
 let canConfigure=true;
 const button=name=>p.getByRole('button',{name,exact:true});
 const title=p.getByLabel('方案名称',{exact:true});
 const probe=async()=>{
  const response=p.waitForResponse(r=>r.url().endsWith('/configuration'));
  await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await response;
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 };
 await p.route('**/*',async route=>{
  const req=route.request(),{pathname}=new URL(req.url());
  if(pathname==='/pages/s11/')return route.fulfill({contentType:'text/html',body:
   '<!doctype html><meta charset="UTF-8"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/preview.js"></script>'});
  const file=outputFiles.find(f=>f.path.endsWith(pathname));
  if(file)return route.fulfill({contentType:file.path.endsWith('.js')?'text/javascript':'text/css',body:file.text});
  if(pathname==='/api/research-studies/study/configuration')return route.fulfill({json:{
   viewer:{accountId:'owner',authVersion:1},study:{id:'study',title:'双访视研究'},protocols,...catalogue,capabilities:{canConfigure}
  }});
  if(req.method()!=='GET'){
   const body=req.postDataJSON();writes.push({pathname,method:req.method(),body});
   if(writes.length===1){
    protocols.push({...protocol('new','draft',2),title:body.title});
    return route.abort();
   }
   return route.fulfill({json:{protocol:protocols[1]}});
  }
  return route.fulfill({status:409,json:{message:'未加载审核区'}});
 });
 try{
  await p.goto(url);
  await title.waitFor();
  assert.equal(await title.inputValue(),'模拟方案 active');
  assert.equal(await title.isDisabled(),true);
  assert.equal(await button('保存方案草稿').count(),0);
  await p.getByText('从已审核方案带入',{exact:true}).waitFor();
  await button('新建方案草稿').click();
  await probe();
  assert.equal(await title.inputValue(),'');
  await button('返回原方案').click();
  await p.waitForURL(url+'&protocolId=active');
  await button('新建方案草稿').click();
  await p.waitForURL(url);
  await title.fill('独立新版本');
  await button('保存方案草稿').click();
  await button('核对上次保存结果').waitFor();
  await p.reload();
  await button('核对上次保存结果').waitFor();
  assert.equal(await title.inputValue(),'独立新版本');
  await button('核对上次保存结果').click();
  await p.waitForURL(url+'&protocolId=new');
  assert.equal(writes.length,2);
  assert.equal(writes[0].method,'POST');
  assert.deepEqual(writes[1],writes[0]);
  await p.goto(url);
  await title.fill('编辑原版');
  protocols.push(protocol('another','draft',3));
  await probe();
  assert.equal(await title.inputValue(),'编辑原版');
  await button('保存方案草稿').click();
  await p.waitForURL(url+'&protocolId=new');
  assert.equal(writes[2].method,'PUT');
  assert.equal(writes[2].pathname,'/api/research-studies/study/protocols/new/configuration');
  assert.equal(writes[2].body.expectedRevision,'revision-new');
  await p.goto(url+'&protocolId=unknown');
  await p.getByRole('alert').filter({hasText:'方案不存在'}).waitFor();
  assert.equal(await title.count(),0);
  await p.goto(url+'&protocolId=active');
  await button('继续编辑草稿 v3').click();
  await p.waitForURL(url+'&protocolId=another');
  assert.equal(await title.inputValue(),'模拟方案 another');
  assert.equal(await title.isEditable(),true);
  protocols.push(protocol('pending','pending_review',4));
  // New-draft shortcuts do not inherit approvals or write before an explicit save.
  await p.goto(url+'&protocolId=active');
  await button('新建方案草稿').click();
  await p.waitForURL(url);
  await title.fill('本人拟定的标题');
  await button('沿用执行版 v1 的文字').click();
  assert.equal(await title.inputValue(),'本人拟定的标题');
  assert.equal(await p.getByLabel('研究目的',{exact:true}).inputValue(),'模拟研究');
  await button('安排访视与量表').click();
  await p.getByText('按入组周次批量添加访视',{exact:true}).click();
  const weeks=p.getByLabel('入组后第几周（0 为基线）',{exact:true});
  await weeks.fill('0 2 2');
  await weeks.press('Enter');
  assert(await button('按周次添加').isDisabled());
  assert.equal(writes.length,3);
  await weeks.fill('0, 2, 4, 8');
  await button('添加这 4 次访视').click();
  await button('补齐访视 1 的允许提前天数').click();
  assert.equal(await p.evaluate(()=>document.activeElement.id),'prep-visit-0-windowBeforeDays');
  await p.getByLabel('允许提前（天）',{exact:true}).first().fill('0');
  await p.getByLabel('允许延后（天）',{exact:true}).first().fill('2');
  await button('用本次提前、延后天数补齐其他访视空白项').click();
  assert.equal(await p.getByLabel('允许延后（天）',{exact:true}).last().inputValue(),'2');
  assert.deepEqual(await p.getByLabel('相对起始日（天）',{exact:true}).evaluateAll(rows=>rows.map(r=>r.value)),['0','14','28','56']);
  const search=p.getByLabel('查找表单或量表',{exact:true}).first();
  await search.fill('not-an-instrument');
  await p.getByText('没有可分配的匹配版本',{exact:true}).waitFor();
  await p.getByText('请在「访视安排」中添加表单或量表。').waitFor();
  await search.fill('PHQ-9');
  await button('加入 V1 入组基线').click();
  await button('加入以下 3 次访视').click();
  assert.equal(await button('加入以下 3 次访视').count(),0);
  const assigned=p.getByRole('list',{name:'本方案使用的表单与量表'});
  assert.equal(await assigned.locator(':scope > li').count(),1);
  assert.match(await assigned.innerText(),/V1.*V2.*V3.*V4/);
  const choices=p.locator('select').filter({has:p.locator('option[value="primaryOutcomes"]')});
  assert.equal(await choices.count(),4);
  await choices.last().selectOption('primaryOutcomes');
  await button('填写统计计划').click();
  await button('带入统计提纲').click();
  const summary=p.getByLabel('统计计划',{exact:true});
  assert.match(await summary.inputValue(),/主要结局：V4 第8周复评 · PHQ-9 总分/);
  assert.equal(await button('带入统计提纲').count(),0);
  await choices.first().selectOption('secondaryOutcomes');
  await p.getByText(/已保留原统计提纲/).waitFor();
  assert.doesNotMatch(await summary.inputValue(),/次要结局/);
  await summary.fill('保留本次独立选择');
  await probe();
  assert.equal(await summary.inputValue(),'保留本次独立选择');
  assert.equal(await button('带入统计提纲').count(),0);
  canConfigure=false;
  await probe();
  assert(await title.isDisabled());
  assert.equal(await button('保存方案草稿').count(),0);
  assert.equal(await p.getByLabel('查找表单或量表',{exact:true}).count(),0);
  await p.goto(url+'&protocolId=active');
  await title.waitFor();
  assert.equal(await button('继续编辑草稿 v3').count(),0);
  assert.equal(await button('新建方案草稿').count(),0);
  canConfigure=true;
  protocols.splice(1,2);
  await p.reload();
  await button('查看待审方案 v4').click();
  await p.waitForURL(url+'&protocolId=pending');
  assert.equal(await title.isDisabled(),true);
  const visit={name:'首次复评',sequence:1,code:'V1',anchor:'enrollment',targetDayOffset:14,
   windowBeforeDays:0,windowAfterDays:3,required:true,allowRepeat:false,requirements:[
    {name:'舌图原件',required:true,kind:'modality_file',code:'RAW_TONGUE',config:{sourceKind:'raw',modality:'tongue'}}
   ]};
  protocols[0].visitPlans=[visit];
  await p.goto(url+'&protocolId=active');
  const raw=p.locator('.ep-analysis');
  await raw.getByText(/必采 舌图/).waitFor();
  assert.equal(await raw.locator('input,select,button').count(),0);
  const schedule=p.getByRole('region',{name:'访视安排明细'});
  await schedule.getByText(/入组后 14 天/).click();
  await schedule.getByText(/允许提前 0 天、延后 3 天/).waitFor();
  assert.equal(await button('移除访视').count(),0);
  assert.equal(await button('添加访视').count(),0);
  protocols.length=0;
  await p.goto(url);
  await p.getByText(/可直接填写方案/).waitFor();
  assert.equal(await title.isEditable(),true);
  assert.equal(await button('添加访视').isEnabled(),true);
  await button('添加访视').click();
  const codes=p.getByLabel('访视标识',{exact:true});
  assert.equal(await codes.first().inputValue(),'V1');
  assert.equal(await raw.locator('details[open]').count(),0);
  await raw.locator('summary').first().click();
  await raw.getByLabel('访视 1必采舌图').check();
  await raw.getByLabel('访视 1必采舌图').uncheck();
  assert(await raw.getByLabel('访视 1必采舌图').isVisible());
  await raw.getByLabel('指定统计基线').selectOption('V1');
  await button('添加访视').click();
  assert.deepEqual(await codes.evaluateAll(es=>es.map(el=>el.value)),['BASELINE','V2']);
  await codes.last().fill('');
  await raw.getByLabel('访视 2必采语音').check();
  assert.equal(await raw.locator('input:disabled').count(),0);
  await codes.last().fill('V2');
  const pair=raw.getByLabel('合成研究 · 三模态配对复测');
  await pair.selectOption('V2');
  assert.equal(await raw.getByRole('checkbox').count(),0);
  await pair.selectOption('');
  assert.equal(await raw.locator('input:checked').count(),6);
  assert.equal(writes.length,3);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
