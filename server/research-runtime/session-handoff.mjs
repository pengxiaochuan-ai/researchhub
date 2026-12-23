// Started only inside the temporary backend container. The standby frontend
// shares its network namespace, never its environment or filesystem.
import http from 'node:http';
import {once} from 'node:events';
import {readResearchRuntimeConfig} from './config.mjs';
import {runtimeDependencies} from './dependencies.mjs';
import {verifyRuntimeDeployment} from './foundation.mjs';
import {createPrisma,runtimeAuth,installRuntimeGuards} from './main.mjs';
import {closeRuntimeResources} from './shutdown.mjs';

export async function sessionApplication({config,env,prisma,require,load}){
 const {Module}=require('@nestjs/common'),{NestFactory}=require('@nestjs/core');
 let app;
 try{
  if(config.profile!=='full'||config.scope.enabledWorkerKinds.length||config.scope.controlPlaneEnabled||
     config.executionProfile!=='disabled')throw Error('SESSION_HANDOFF_SCOPE');
  const foundation=await verifyRuntimeDeployment({config,env,prisma});
  const {hubAuth,admission}=await runtimeAuth({config,prisma,require,load});
  class SessionModule{}
  Module({controllers:[hubAuth.Controller],providers:[{provide:load('prisma/prisma.service','PrismaService'),useValue:prisma}]})(SessionModule);
  app=await NestFactory.create(SessionModule,{logger:false,bodyParser:false,abortOnError:false});
  installRuntimeGuards({app,config,require,load,foundation,hubAuth,admission,prisma});
  await app.init();
  return app;
 }catch(error){
  await closeRuntimeResources({app,prisma});
  throw error;
 }
}

export function sessionListener({handle,createEntry}){
 // Non-session traffic uses exactly the entry's cancellation, queue bounds and
 // no-replay policy. It can only be released to the verified primary frontend.
 const queue=createEntry({initialMode:'drain'});
 let reads=0,renewals=0;
 const server=http.createServer((req,res)=>{
  const path=req.url.split('?',1)[0];
  if(req.method==='GET'&&path==='/api/auth/me')reads++;
  else if(req.method==='POST'&&path==='/api/auth/renew')renewals++;
  else return queue.server.emit('request',req,res);
  handle(req,res);
 });
 return {server,command:op=>({...queue.command(op),reads,renewals})};
}

export async function startSessionHandoff(createEntry){
 const config=readResearchRuntimeConfig(),{require,load}=runtimeDependencies(config.core);
 const prisma=createPrisma(config,load);
 const app=await sessionApplication({config,env:process.env,prisma,require,load});
 const {server,command}=sessionListener({handle:app.getHttpAdapter().getInstance(),createEntry});
 const socket=http.createServer((req,res)=>{
  const op=req.method==='POST'&&['/live','/drain'].includes(req.url)?req.url.slice(1):'status';
  res.end(JSON.stringify(command(op)));
 });
 socket.listen('/tmp/hub-entry.sock');
 await once(socket,'listening');
 server.listen(19612,'127.0.0.1');
 await once(server,'listening');
 process.once('SIGTERM',()=>{
  socket.close();
  server.close(()=>app.close().then(()=>process.exit(0),()=>process.exit(1)));
 });
}
