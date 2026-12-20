import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {captureHeader} from '../src/formal-capture-session.js';
import {subjectHeader} from '../src/research-subjects-session.js';
import {analysisHeader} from '../src/formal-analysis-session.js';
import {readResearchProjectRoute} from '../src/research-projects-session.js';
import {readSubjectRoute} from '../src/research-subjects-session.js';

const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite'))('esbuild');
const bundle=await build({entryPoints:['src/platform-shell.js'],bundle:true,loader:{'.css':'empty'},write:false,platform:'node',format:'cjs',define:{'import.meta.env':'{}'}});
function render(page,search,header){
  const calls=[];
  const location={pathname:'/pages/'+page+'/',search,assign:href=>calls.push(href)};
  const document={createElement:tag=>({
    tag,dataset:{},children:[],setAttribute(k,v){this[k]=v;},append(n){this.children.push(n);},
    insertAdjacentHTML(){},addEventListener(name,fn){this[name]=fn;}
  })};
  const context={module:{exports:{}},require,URL,URLSearchParams,location,window:{location,addEventListener(){}},document};
  vm.runInNewContext(bundle.outputFiles[0].text,context);
  const {crumbs}=header({},page,search);
  const row=context.module.exports.createBreadcrumb(crumbs,page);
  return {calls,buttons:row.children.filter(n=>n.tag==='button'),current:row.children.at(-1)};
}
const id='rh-study-'+'x'.repeat(151);
for(const [page,mode,extra,header] of [
  ['s03','formalSubjects','',subjectHeader],
  ['s04','formalSubjects','&subjectId=SUB-2',subjectHeader],
  ['s09','formalCapture','',captureHeader],
  ['s09','formalCapture','&visitId=v1&assignmentId=ass1',captureHeader],
  ['s09','formalCapture','&assignmentId=ass1&revisionNo=2&responseId=R1&contentHash='+'e'.repeat(64),captureHeader],
  ['s05','formalCapture','&assignmentId=ass1&queryId=q',captureHeader],
  ['s05','formalAnalysis','&planId=P',analysisHeader],
]){
  test(page+' '+mode+extra.slice(0,22)+' keeps only the target study',()=>{
    const {calls,buttons,current}=render(page,'?'+mode+'=1&studyId='+id+extra,header);
    assert.equal(current['aria-current'],'page');
    assert.equal(current.tag,'span');
    for(const b of buttons)b.click({});
    const expected=['/pages/p01/','/pages/s01/?researchStudy=1&studyId='+id];
    if(page==='s04')expected.push('/pages/s03/?formalSubjects=1&studyId='+id);
    assert.deepEqual(calls,expected);
    assert.equal(readResearchProjectRoute('s01',calls[1].split('?')[1]).id,id);
    if(page==='s04')assert.equal(readSubjectRoute('s03',calls[2].split('?')[1]).studyId,id);
  });
}
test('invalid or ambiguous subject and capture URLs do not link to a guessed study',()=>{
  for(const [page,mode,h] of [['s04','formalSubjects',subjectHeader],['s09','formalCapture',captureHeader]]){
    for(const extra of ['','&studyId=x&studyId=y','&studyId=x&view=foreign','&studyId=bad%2Fid']){
      const {buttons}=render(page,'?'+mode+'=1'+(page==='s04'?'&subjectId=S':'')+extra,h);
      assert.deepEqual(Array.from(buttons,b=>b.textContent),['我的工作台']);
    }
  }
});
test('subject leave dialog can intercept the same exact destination without an early navigation',()=>{
  const {buttons,calls}=render('s04','?formalSubjects=1&studyId=S&subjectId=X',subjectHeader);
  assert.deepEqual(Array.from(buttons,b=>b.dataset.studyHref),['/pages/p01/','/pages/s01/?researchStudy=1&studyId=S','/pages/s03/?formalSubjects=1&studyId=S']);
  for(const b of buttons)b.click({defaultPrevented:true});
  assert.deepEqual(calls,[]);
});
