import assert from 'node:assert/strict';
import test from 'node:test';
import {restoreStudyMedia,studyMediaMaterials} from './restore-study-media.mjs';

// Catalog definitions only. No record, receipt or credential is part of these fixtures.
const video=[{"conname":"session_media_mime","def":"CHECK ((content_type =\nCASE extension\n    WHEN 'mp4'::text THEN 'video/mp4'::text\n    WHEN 'mov'::text THEN 'video/quicktime'::text\n    ELSE 'video/webm'::text\nEND))"},{"conname":"session_media_uploads_extension_check","def":"CHECK ((extension = ANY (ARRAY['mp4'::text, 'mov'::text, 'webm'::text])))"}];
const multimodal=[{"conname":"session_media_mime","def":"CHECK ((content_type =\nCASE extension\n    WHEN 'mp4'::text THEN 'video/mp4'::text\n    WHEN 'mov'::text THEN 'video/quicktime'::text\n    WHEN 'webm'::text THEN 'video/webm'::text\n    WHEN 'png'::text THEN 'image/png'::text\n    WHEN 'jpg'::text THEN 'image/jpeg'::text\n    WHEN 'jpeg'::text THEN 'image/jpeg'::text\n    WHEN 'wav'::text THEN 'audio/wav'::text\n    WHEN 'mp3'::text THEN 'audio/mpeg'::text\n    WHEN 'm4a'::text THEN 'audio/mp4'::text\n    WHEN 'eeglab'::text THEN 'application/zip'::text\n    ELSE NULL::text\nEND))"},{"conname":"session_media_uploads_extension_check","def":"CHECK (((extension = ANY (ARRAY['mp4'::text, 'mov'::text, 'webm'::text, 'eeglab'::text])) OR ((extension = ANY (ARRAY['png'::text, 'jpg'::text, 'jpeg'::text])) AND (byte_size <= 26214400)) OR ((extension = ANY (ARRAY['wav'::text, 'mp3'::text, 'm4a'::text])) AND (byte_size <= 209715200))))"}];
const original='071ba719ba5d0fdba12fa9baaa01a849df8a42f9039feccba26055a5f2724ff3';
const current='2b6551d9734ba16aeeff8ef41f57deccd3f152f4cc7d9b8db86194551696959b';
const options={materials:studyMediaMaterials(),expectedFingerprint:'a'.repeat(32),schemas:['public','rh_ai'],targetFingerprint:'b'.repeat(32),catalogFingerprintSql:()=>'catalog'};
function harness({installed=false,badPrior=false,badPost=false,badGuard=false,missingTrigger=false}={}){
 let upgraded=installed;
 const ddl=[];
 const tx={
  async $queryRawUnsafe(sql){
   if(sql.includes('AS fingerprint'))return [{fingerprint:upgraded?options.targetFingerprint:options.expectedFingerprint}];
   if(sql.includes('FROM pg_constraint'))return upgraded?(badPost?video:multimodal):(badPrior?multimodal:video);
   if(sql.includes('FROM pg_proc'))return [{id:'1',body_hash:upgraded?current:badGuard?'unexpected':original,acl:'acl'}];
   if(sql.includes('FROM pg_class'))return missingTrigger?[]:[{id:1},{id:2},{id:3}];
   assert.fail('unexpected query');
  },
  async $executeRawUnsafe(sql){
   if(sql.startsWith('ALTER TABLE'))ddl.push(sql);
   else if(sql.includes('CREATE OR REPLACE FUNCTION')){ddl.push(sql);upgraded=true;}
   else if(sql.startsWith('ROLLBACK TO SAVEPOINT'))upgraded=installed;
   else assert.match(sql,/^(SET LOCAL|SELECT pg_advisory|LOCK TABLE|SAVEPOINT|RELEASE SAVEPOINT)/);
  }
 };
 return {tx,ddl,ready:()=>upgraded};
}
test('operator rehearsal validates target and rolls back before returning',async()=>{
 const h=harness();
 const result=await restoreStudyMedia(h.tx,{...options,mode:'rehearse',targetFingerprint:undefined});
 assert.equal(result.rehearsed,true);assert.equal(result.changed,false);assert.equal(result.afterFingerprint,options.targetFingerprint);
 assert.deepEqual(h.ddl,[...options.materials.constraints,options.materials.guard]);assert.equal(h.ready(),false);
});
test('apply requires the exact predicted fingerprint and repeating it is a no-op',async()=>{
 const h=harness(),args={...options,mode:'apply'};
 assert.equal((await restoreStudyMedia(h.tx,args)).changed,true);
 assert.equal((await restoreStudyMedia(h.tx,args)).changed,false);
 assert.equal(h.ddl.length,3);
 await assert.rejects(restoreStudyMedia(harness().tx,{...args,targetFingerprint:'c'.repeat(32)}),/STUDY_MEDIA_TARGET/);
 await assert.rejects(restoreStudyMedia(harness({badPost:true}).tx,args),/STUDY_MEDIA_POSTCHECK/);
});
test('unrecognized constraints, guard, SQL, triggers or version fail before DDL',async()=>{
 for(const [fixture,change]of [[{badPrior:true},{}],[{badGuard:true},{}],[{missingTrigger:true},{}],[{},{materials:{...options.materials,guard:'altered'}}],[{},{expectedFingerprint:'d'.repeat(32)}],[{},{targetFingerprint:''}]]){
  const h=harness(fixture);
  await assert.rejects(restoreStudyMedia(h.tx,{...options,mode:'apply',...change}),/STUDY_MEDIA_/);
  assert.equal(h.ddl.length,0);
 }
});
