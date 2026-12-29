import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {projectAudit,projectProof} from '../server/governance-audit/contract.mjs';
const server=await createServer({configFile:false,plugins:[react()],optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false},appType:'custom'});
after(()=>server.close());
const {AuditDetail}=await server.ssrLoadModule('/pages/shared/GovernanceAudit.jsx');
const render=(action,meta)=>{
 const log={id:'r',action,meta,target:'opaque-id',createdAt:new Date()};
 const evidence=projectProof(log,null);
 const detail={...projectAudit(log,'管理员',evidence),evidence,objectLabel:'合成课题一'};
 return renderToStaticMarkup(React.createElement(AuditDetail,{detail}));
};
test('audit detail presents verified changes and keeps technical identifiers collapsed',()=>{
 const html=render('hub.academic.publish',{changes:[{key:'status',before:'draft',after:'published'}],memo:'SECRET'});
 assert.match(html,/操作前/);assert.match(html,/操作后/);assert.match(html,/草稿/);assert.match(html,/已发布/);
 assert.match(html,/合成课题一/);assert(!html.split('<details>')[0].includes('opaque-id'));assert(!html.includes('SECRET'));
});
test('no change table for a login or when nothing was recorded',()=>{
 const html=render('login',{});
 assert.match(html,/身份验证通过/);assert(!html.includes('操作前'));assert(!html.includes('其他操作'));
 const legacy=render('unknown_action',{changes:[{key:'status',before:'active',after:'disabled'}]});
 assert(!legacy.includes('操作前'));assert(!legacy.includes('已停用'));
});
