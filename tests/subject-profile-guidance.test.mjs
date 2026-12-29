import test from 'node:test';
import assert from 'node:assert/strict';
import {profileUploadHint,profilePreparationMessage} from '../src/subject-profile-import-session.js';

test('single XLSX profile guidance is conditional and describes the pseudonymous route',()=>{
  const file={name:'baseline.XLSX'};
  const hint=profileUploadHint([file]);
  assert.match(hint,/如导入.*档案.*首张工作表.*被试编号.*首发年龄/);
  assert.doesNotMatch(hint,/身份证|姓名/);
  for(const files of [[],[file,file],[{name:'baseline.xlsx.csv'}],[{name:'image.png'}]])assert.equal(profileUploadHint(files),'');
});

test('native routing errors give a correction path without overwriting access or recovery errors',()=>{
  const message=profilePreparationMessage({code:'PROFILE_IMPORT_ROUTE_UNSUPPORTED',message:'格式不支持'});
  assert.match(message,/首张工作表.*被试编号.*首发年龄/);
  assert.match(message,/请勿推算|不可推算|不得推算/);
  assert.doesNotMatch(message,/补零|姓名|代填/);
  for(const code of ['PROFILE_IMPORT_SOURCE_CHANGED','PROFILE_IMPORT_SUBJECT_FORBIDDEN','PROFILE_IMPORT_TARGET_CHANGED',undefined]){
    assert.equal(profilePreparationMessage({code,message:'原操作待核对'}),'原操作待核对');
  }
});
