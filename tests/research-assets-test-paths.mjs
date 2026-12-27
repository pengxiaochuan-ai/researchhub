// This worktree and the historical baseline fixtures can be in different directories.
// Use only with the test runner. Resolve dependencies without copying fixture data.
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const root=process.env.RH_TEST_WORKSPACE_ROOT;
if(!root)throw Error('RH_TEST_WORKSPACE_ROOT is required');
const app=pathToFileURL(resolve(root,'app/server')+'/').href;
const sibling=new URL('../../app/server/',import.meta.url).href;
const archive='docs/planning/research-assets-completion-2026-11-16/evidence/business-';
registerHooks({
 resolve(specifier,ctx,next){
  if(ctx.parentURL?.startsWith('file:')&&specifier.startsWith('.')){
   const url=new URL(specifier,ctx.parentURL).href;
   if(url.startsWith(sibling))return next(app+url.slice(sibling.length),ctx);
  }
  return next(specifier,ctx);
 },
 load(url,ctx,next){
  const r=next(url,ctx);
  if(url.endsWith('/scripts/research-assets-uploads.test.mjs'))
   return {...r,source:r.source.toString().replaceAll('../../app/server/',app)};
  if(/\/tests\/research-assets-business-(recipients-)?migration\.test\.mjs$/.test(url))
   return {...r,source:r.source.toString().replaceAll('../'+archive,pathToFileURL(resolve(root,'researchhub',archive)).href)};
  return r;
 }
});
