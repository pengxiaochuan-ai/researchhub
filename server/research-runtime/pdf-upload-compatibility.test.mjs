import test from 'node:test';import assert from 'node:assert/strict';import{createHash}from'node:crypto';import{mkdtempSync,writeFileSync,rmSync,readFileSync}from'node:fs';import{tmpdir}from'node:os';import{join}from'node:path';
import{runtimeDependencies,coreSourcePath}from'./dependencies.mjs';
const {require}=runtimeDependencies({coreRoot:process.env.HUB_CORE_DIR,digest:process.env.HUB_CORE_MANIFEST_SHA256});
const {validateChatUploadSignature}=require(coreSourcePath('sessions/chat-upload-signature'));
const {assertKnowledgeImportFile,inspectKnowledgeImportFile}=require(coreSourcePath('knowledge/knowledge-file-policy'));
const pdf=Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n','latin1');
const check=(bytes,more={})=>validateChatUploadSignature({bytes,filename:'sample.pdf',declaredMimetype:'application/pdf',declaredModality:'document',...more});
test('ordinary and bounded whitespace PDF headers are accepted without changing bytes',()=>{
 for(const prefix of [Buffer.alloc(0),...[' ','\t','\n','\r','\f','\r\n',' '.repeat(16)].map(x=>Buffer.from(x))]){const bytes=Buffer.concat([prefix,pdf]),before=Buffer.from(bytes);assert.equal(check(bytes).canonicalMimetype,'application/pdf');assert.deepEqual(bytes,before);}
});
test('non-whitespace, overlong, executable, MIME and extension disguises remain rejected',()=>{
 for(const prefix of [' '.repeat(17),'\x00','\v','\ufeff','MZ','\x7fELF','<html>','random-prefix'])assert.throws(()=>check(Buffer.concat([Buffer.from(prefix),pdf])),prefix);
 for(const more of [{filename:'file.png'},{declaredMimetype:'image/png'},{declaredModality:'video'}])assert.throws(()=>check(Buffer.concat([Buffer.from('\n'),pdf]),more));
});
test('buffer and streaming knowledge import preserve the full original SHA including prefix',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'hub-pdf-signature-'));try{const bytes=Buffer.concat([Buffer.from('\n'),pdf]),path=join(dir,'source.pdf');writeFileSync(path,bytes);const hash=createHash('sha256').update(bytes).digest('hex'),input={filename:'sample.pdf',declaredMimetype:'application/pdf',size:bytes.length};const a=assertKnowledgeImportFile({...input,buffer:bytes}),b=await inspectKnowledgeImportFile({...input,path});assert.equal(a.sha256,hash);assert.deepEqual(b,a);assert.deepEqual(readFileSync(path),bytes);}finally{rmSync(dir,{recursive:true});}
});
