// Operator-only, never loaded by the application. The local schema installer
// depends on a fixture database; package its reviewed SQL as data, not code.
import {readFileSync} from 'node:fs';

export function studyMediaMaterials(){
 const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
 const source=read('./ai-session-eeglab-schema.mjs');
 const constraints=JSON.parse(source.match(/const constraintsUp=(\[[\s\S]*?\n\]);/)[1].replace(',\n]',']'));
 const guard=read('../server/ai-agent/session-eeglab-guard.sql');
 return {constraints,guard};
}

// Self-contained for execution in the release container. Caller must use the
// verified deployment owner transaction and propagate any error without commit.
export async function restoreStudyMedia(tx,{materials,expectedFingerprint,schemas,mode,targetFingerprint,catalogFingerprintSql}){
 const {createHash}=await import('node:crypto');
 const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
 const ensure=(ok,code)=>{if(!ok)throw Error('STUDY_MEDIA_'+code);};
 const valid=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
 ensure(mode==='rehearse'||mode==='apply'&&valid(targetFingerprint),'MODE');
 ensure(valid(expectedFingerprint)&&Array.isArray(schemas)&&schemas.includes('rh_ai')&&schemas.includes('public'),'INPUT');
 const source=JSON.parse(JSON.stringify(materials));
 const sqlHash=sha({constraints:source.constraints,guard:source.guard});
 ensure(sqlHash==='e6555e48eb86c0e4adeba38acbc7d35c9584382750e706bb3e93dc516692bd81','SQL');
 const run=sql=>tx.$executeRawUnsafe(sql),read=sql=>tx.$queryRawUnsafe(sql);
 const fingerprint=async()=> (await read('SELECT ('+catalogFingerprintSql(schemas)+') AS fingerprint'))[0]?.fingerprint;
 const inspect=async()=>{
  const defs=await read(`SELECT conname,pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid='rh_ai.session_media_uploads'::regclass AND conname IN ('session_media_uploads_extension_check','session_media_mime') AND contype='c' AND convalidated ORDER BY conname`);
  ensure(defs.length===2,'CHECKS');
  const [fn]=await read(`SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') AS body_hash,
   proacl::text AS acl,oid::text AS id FROM pg_proc
   WHERE oid='rh_ai.check_session_media_ingest()'::regprocedure AND NOT prosecdef AND proconfig=ARRAY['search_path=pg_catalog']
    AND proowner=current_user::regrole AND prorettype='trigger'::regtype`);
  ensure(fn,'GUARD');
  const relations=await read(`SELECT c.relname,c.oid::text AS id,c.relacl::text AS acl,pg_relation_filenode(c.oid)::text AS file,t.oid::text AS trigger_id
   FROM pg_class c JOIN pg_trigger t ON t.tgrelid=c.oid
   WHERE c.relnamespace='rh_ai'::regnamespace AND c.relowner=current_user::regrole AND c.relrowsecurity AND c.relforcerowsecurity
   AND NOT t.tgisinternal AND t.tgenabled='O' AND t.tgtype=23 AND
    (c.relname='session_media_uploads' AND t.tgname='session_media_guard' AND t.tgfoid='rh_ai.check_session_media()'::regprocedure OR
     c.relname IN ('session_media_ingests','session_media_ingest_access') AND t.tgname=c.relname||'_guard' AND t.tgfoid='rh_ai.check_session_media_ingest()'::regprocedure)
   ORDER BY c.relname`);
  ensure(relations.length===3,'PROTECTIONS');
  return {constraintHash:sha(defs.map(({conname,def})=>({conname,def}))),bodyHash:fn.body_hash,identity:sha([relations,fn.id,fn.acl])};
 };
 const isTarget=s=>s.bodyHash==='2b6551d9734ba16aeeff8ef41f57deccd3f152f4cc7d9b8db86194551696959b'&&
  s.constraintHash==='64bdd1df8b8e83d0d299a91ce6336edb4d91d61ed81953ed7969f7480522c91f';
 await run('SET LOCAL search_path=pg_catalog');
 await run("SET LOCAL lock_timeout='2s'");
 await run("SELECT pg_advisory_xact_lock(hashtextextended('researchhub-deployment-migrations',0))");
 await run("SELECT pg_advisory_xact_lock(hashtextextended('rh-ai-session-media-v1',0)),pg_advisory_xact_lock(hashtextextended('hub-media-ingest-v1',0))");
 await run('SAVEPOINT study_media_upgrade');
 await run('LOCK TABLE rh_ai.session_media_uploads IN ACCESS EXCLUSIVE MODE');
 await run('LOCK TABLE rh_ai.session_media_ingest_access,rh_ai.session_media_ingests IN SHARE ROW EXCLUSIVE MODE');
 const beforeFingerprint=await fingerprint(),prior=await inspect();
 const installed=mode==='apply'&&beforeFingerprint===targetFingerprint&&isTarget(prior);
 if(!installed){
  ensure(beforeFingerprint===expectedFingerprint,'BASELINE');
  ensure(prior.constraintHash==='19ed43241fe226667a7afcc9a847c8fdf89717d6aaa3a9a492a5d2369b0ec2e5','OLD_CHECKS');
  ensure(prior.bodyHash==='071ba719ba5d0fdba12fa9baaa01a849df8a42f9039feccba26055a5f2724ff3','OLD_GUARD');
  for(const sql of [...source.constraints,source.guard])await run(sql);
 }
 const after=await inspect(),afterFingerprint=await fingerprint();
 ensure(isTarget(after)&&prior.identity===after.identity,'POSTCHECK');
 ensure(valid(afterFingerprint)&&(installed||afterFingerprint!==beforeFingerprint)&&(mode==='rehearse'||afterFingerprint===targetFingerprint),'TARGET');
 if(mode==='rehearse'){
  await run('ROLLBACK TO SAVEPOINT study_media_upgrade');
  ensure(await fingerprint()===beforeFingerprint&&sha(await inspect())===sha(prior),'ROLLBACK');
 }
 await run('RELEASE SAVEPOINT study_media_upgrade');
 return {changed:mode==='apply'&&!installed,rehearsed:mode==='rehearse',beforeFingerprint,afterFingerprint,sqlHash,priorConstraintHash:prior.constraintHash,constraintHash:after.constraintHash,bodyHash:after.bodyHash};
}
