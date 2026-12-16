import {lstatSync,openSync,writeFileSync,fsyncSync,closeSync,linkSync,unlinkSync,readFileSync,constants} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {join} from 'node:path';
function validate(path){const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{const s=lstatSync(path);if(!s.isFile()||s.isSymbolicLink()||s.size!==32||(s.mode&0o077)||s.uid!==process.getuid())throw Error('HUB_DIAGNOSTIC_KEY_INVALID');if(readFileSync(fd).length!==32)throw Error('HUB_DIAGNOSTIC_KEY_INVALID');}finally{closeSync(fd);}}
// The existing Hub-only persistent ledger mount also holds this independent key.
// Atomic link publishes a complete key; another starter's key is never replaced.
export function provisionDesignDiagnosticKey(directory){
 const d=lstatSync(directory);if(!d.isDirectory()||d.isSymbolicLink()||(d.mode&0o077)||d.uid!==process.getuid())throw Error('HUB_DIAGNOSTIC_DIRECTORY_INVALID');
 const path=join(directory,'research-design.key');try{validate(path);return path;}catch(e){if(e.code!=='ENOENT')throw e;}
 const temporary=join(directory,'.design-key-'+randomUUID());let fd;
 try{fd=openSync(temporary,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);writeFileSync(fd,randomBytes(32));fsyncSync(fd);closeSync(fd);fd=undefined;try{linkSync(temporary,path);}catch(e){if(e.code!=='EEXIST')throw e;}validate(path);return path;}finally{if(fd!==undefined)closeSync(fd);try{unlinkSync(temporary);}catch(e){if(e.code!=='ENOENT')throw e;}}
}
