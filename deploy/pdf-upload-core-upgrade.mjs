import{readFileSync,writeFileSync,mkdirSync,existsSync,realpathSync}from'node:fs';import{join,resolve,dirname,basename}from'node:path';import{createHash}from'node:crypto';
import{verifyCoreBundle,sealCoreBundle}from'./core-bundle.mjs';import{verifyBackendPackage}from'./backend-package.mjs';
export const PDF_UPLOAD_CORE_SOURCE='5ae81a684c60472a31a71bdfbde1f2b7b22f2ac7b5f7132ca278d51ded6f7222';
export const PDF_UPLOAD_CORE_TARGET='2826fd6ef0106a40e253584d5fb28d1f99abeed04752f5693869aaa845ec2d03';
const signaturePath='src/sessions/chat-upload-signature.ts';const hash=s=>createHash('sha256').update(s).digest('hex');
export function pdfUploadCoreEdits(before){
 const needle="  if (asciiAt(bytes, 0, '%PDF-')) return { family: 'pdf' };";
 if(before.split(needle).length!==2)throw Error('PDF_UPLOAD_CORE_BASELINE_DRIFT');
 return before.replace(needle,`  // Permit only a short ASCII whitespace prefix, never arbitrary embedded PDFs.
  // Keep the original bytes for executable checks, hashing, storage and parsing.
  let pdfOffset = 0;
  while (pdfOffset < 16 && [0x20, 0x09, 0x0a, 0x0d, 0x0c].includes(bytes[pdfOffset])) {
    pdfOffset++;
  }
  if (asciiAt(bytes, pdfOffset, '%PDF-')) return { family: 'pdf' };`);
}
function freshOutput(source,output){
 source=realpathSync(resolve(source));output=join(realpathSync(dirname(resolve(output))),basename(resolve(output)));
 if(existsSync(output)||output===source||output.startsWith(source+'/')||source.startsWith(output+'/'))throw Error('PDF_UPLOAD_CORE_OUTPUT_REJECTED');return{source,output};
}
export function preparePdfUploadCore({source,output}){
 ({source,output}=freshOutput(source,output));const proof=JSON.parse(readFileSync(new URL('./runtime-adaptations/pdf-upload-header.json',import.meta.url),'utf8'));
 const files=verifyCoreBundle(source,PDF_UPLOAD_CORE_SOURCE).files;
 if(proof.sourceCoreDigest!==PDF_UPLOAD_CORE_SOURCE||proof.signature.path!==signaturePath)throw Error('PDF_UPLOAD_CORE_PROOF_REJECTED');
 const before=readFileSync(join(source,signaturePath),'utf8');if(hash(before)!==proof.signature.beforeSha256)throw Error('PDF_UPLOAD_CORE_BASELINE_DRIFT');
 const after=pdfUploadCoreEdits(before);if(hash(after)!==proof.signature.afterSha256)throw Error('PDF_UPLOAD_CORE_ADAPTER_DRIFT');
 for(const file of files){const p=join(output,file.path);mkdirSync(dirname(p),{recursive:true,mode:0o700});writeFileSync(p,readFileSync(join(source,file.path)),{mode:0o600});}
 writeFileSync(join(output,signaturePath),after,{mode:0o600});const p=join(output,'prisma/runtime-adaptations/pdf-upload-header.json');mkdirSync(dirname(p),{recursive:true,mode:0o700});writeFileSync(p,JSON.stringify(proof,null,2)+'\n',{mode:0o600});
 const sealed=sealCoreBundle(output);if(sealed.digest!==PDF_UPLOAD_CORE_TARGET)throw Error('PDF_UPLOAD_CORE_DIGEST_CHANGED');verifyCoreBundle(output,PDF_UPLOAD_CORE_TARGET);return sealed;
}
export function upgradeFrozenPdfUploadCore({source,output}){
 ({source,output}=freshOutput(source,output));const release=verifyBackendPackage(source);if(release.coreDigest!==PDF_UPLOAD_CORE_SOURCE)throw Error('PDF_UPLOAD_CORE_BASELINE_REJECTED');
 mkdirSync(output,{mode:0o700});const sealed=preparePdfUploadCore({source:join(source,'core'),output:join(output,'core')});
 const save=(name,bytes)=>{const p=join(output,name);mkdirSync(dirname(p),{recursive:true,mode:0o700});writeFileSync(p,bytes,{mode:0o600});};
 for(const f of release.hubFiles)save('hub/'+f.path,readFileSync(join(source,'hub',f.path)));for(const n of['Dockerfile','.dockerignore'])save(n,readFileSync(join(source,n)));
 const result={...release,coreDigest:sealed.digest,compatibleHubCoreDigest:PDF_UPLOAD_CORE_SOURCE,adaptations:[...release.adaptations,'pdf-bounded-leading-whitespace']};save('release.json',JSON.stringify(result,null,2)+'\n');verifyBackendPackage(output);return result;
}
