import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite'))('esbuild');
const bundle=await build({entryPoints:['src/platform-navigation.js'],bundle:true,write:false,platform:'node',format:'cjs'});
const sidebarBundle=await build({entryPoints:['pages/shared/Shell.jsx'],bundle:true,write:false,platform:'node',format:'cjs',external:['react','lucide-react']});

function navigation(search='?view=token-reconciliation',pathname='/pages/g02/'){
  const calls=[];
  const context={module:{exports:{}},URL,URLSearchParams,window:{location:{pathname,search,assign:route=>calls.push(route)}}};
  vm.runInNewContext(bundle.outputFiles[0].text,context);
  return {...context.module.exports,calls};
}

test('all five primary destinations discard the source page query, including governance view',()=>{
  for(const search of ['?view=token-reconciliation','?view=directory-review&projectId=PRJ-1&subjectId=SUB-1&returnTo=%2Fpages%2Fs09%2F','?assetId=A-1&outputId=O-1&unknown=1']){
    for(const [label,id] of [['我的工作台','p01'],['领域研究','h01'],['岐研 AI','ai01'],['科研资产','a01'],['管理与治理','g02']]){
      const n=navigation(search);n.goToNav(label);assert.deepEqual(n.calls,['/pages/'+id+'/']);
    }
  }
});

test('workspace navigation only allows the existing primary modules',()=>{
  const n=navigation();
  assert.equal(typeof n.goToWorkspace,'function');
  for(const id of ['s09','missing','https://other.example/','toString'])assert.throws(()=>n.goToWorkspace(id),/未知平台入口/);
  for(const label of ['不存在','toString'])n.goToNav(label);
  assert.deepEqual(n.calls,[]);
});

test('business navigation still inherits validated context and permits explicit overrides',()=>{
  const n=navigation('?projectId=PRJ-1&subjectId=SUB-1&view=source-review&returnTo=%2Fpages%2Fs09%2F&unknown=1');
  n.goToPage('s04',{subjectId:'SUB-2',view:null});
  const u=new URL(n.calls[0],'https://hub.pengxc.com');
  assert.equal(u.pathname,'/pages/s04/');assert.equal(u.searchParams.get('projectId'),'PRJ-1');
  assert.equal(u.searchParams.get('subjectId'),'SUB-2');assert.equal(u.searchParams.get('returnTo'),'/pages/s09/');
  assert(!u.searchParams.has('view'));assert(!u.searchParams.has('unknown'));
});

test('same clean module homepage does not reload; a selected subview returns to homepage',()=>{
  const same=navigation('','/pages/a01/');same.goToNav('科研资产');assert.deepEqual(same.calls,[]);
  const child=navigation('?view=token-reconciliation');child.goToNav('管理与治理');assert.deepEqual(child.calls,['/pages/g02/']);
});

test('React sidebar callbacks and AI shortcut use clean destinations and stop duplicate delegation',()=>{
  const calls=[];
  const context={module:{exports:{}},require,URL,URLSearchParams,window:{location:{pathname:'/pages/g02/',search:'?view=token-reconciliation',assign:route=>calls.push(route)}}};
  vm.runInNewContext(sidebarBundle.outputFiles[0].text,context);
  const aside=context.module.exports.Sidebar({active:'管理与治理'});
  const buttons=aside.props.children[0].props.children;
  let stopped=0;
  for(const button of buttons)button.props.onClick({stopPropagation:()=>stopped++});
  aside.props.children[2].props.onClick({stopPropagation:()=>stopped++});
  assert.deepEqual(calls,['/pages/p01/','/pages/h01/','/pages/ai01/','/pages/a01/','/pages/g02/','/pages/ai01/']);
  assert.equal(stopped,6);
});

test('directory tabs start their own filters without carrying a detail return or study scope',()=>{
  const source='?team=a&returnTo='+encodeURIComponent('/pages/t01/?q=针灸#team-a');
  const n=navigation(source,'/pages/t02/');
  n.goToPage('r01');
  assert.deepEqual(n.calls,['/pages/r01/']);
  const other=navigation('?hubId=lingshu-xinyu&view=asset&projectId=p&returnTo=%2Fpages%2Fr01%2F','/pages/r02/');
  other.goToPage('t01');
  other.goToPage('r01');
  assert.deepEqual(other.calls,['/pages/t01/?hubId=lingshu-xinyu','/pages/r01/?hubId=lingshu-xinyu']);
  const unrelated=navigation('?hubId=unsupported&subjectId=id');
  unrelated.goToPage('t01',{view:'map'});
  assert.deepEqual(unrelated.calls,['/pages/t01/?view=map']);
});
