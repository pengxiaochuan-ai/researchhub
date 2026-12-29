import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

const css=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const local=css('pages/shared/real-study-overview.css');

test('S01 leaves the common title card and breadcrumb outside business button rules',()=>{
 assert.doesNotMatch(local,/\.rs-overview\s+button\s*\{|\.qiyan-page-heading\s*\{/);
});

test('S01 header stays aligned when business CSS loads last or first',{skip:!process.env.RH_PLAYWRIGHT},async()=>{
 const {chromium}=createRequire(import.meta.url)(process.env.RH_PLAYWRIGHT);
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage();
  const common=css('src/design-tokens.css')+css('src/platform-shell.css');
  for(const sheets of [[local,common],[common,local]]){
   await page.setContent(`<!doctype html><style>body{margin:0}</style><style>${sheets.join('\n')}</style>
    <main class="rs-overview real-study-overview rh-study-overview">
     <section class="qiyan-page-context" data-page-context="s01">
      <nav class="qiyan-context-breadcrumb"><button>我的工作台</button><button>我的课题</button></nav>
      <div class="qiyan-page-heading"><div class="qiyan-page-title-row"><h1>研究概览</h1></div></div>
     </section>
     <div class="rs-focus rs-workbench"><section class="rs-panel rs-progress">测试课题</section></div>
    </main>`);
   for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:900});
    const metrics=await page.evaluate(()=>{
     const rect=s=>document.querySelector(s).getBoundingClientRect();
     const crumb=getComputedStyle(document.querySelector('.qiyan-context-breadcrumb button'));
     const header=rect('.qiyan-page-heading'),body=rect('.rs-progress');
     return [crumb.borderWidth,crumb.padding,rect('.qiyan-context-breadcrumb').height,header.height,
      header.x-body.x,header.right-body.right,body.y-header.bottom];
    });
    assert.deepEqual(metrics.slice(0,-1),['0px','0px',40,88,0,0]);
    assert.ok(metrics.at(-1)>=16);
   }
  }
 }finally{await browser.close();}
});
