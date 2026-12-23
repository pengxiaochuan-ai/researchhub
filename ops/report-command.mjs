// Prepare operator source locally, without access to any deployment secret.
// The preview is a distinct program: no release code and no arbitrary selector.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const source=name=>readFileSync(new URL(name,import.meta.url),'utf8');
export function program(mode){
 const evidence=source('../server/platform/resolution-evidence.mjs');
 const preview=mode==='preview';
 if(!preview&&mode!=='platform')throw Error('UNSUPPORTED_MODE');
 const shared=preview?source('report-scope.mjs'):[source('../server/platform/resolution-guards.mjs'),source('report-reconcile.mjs')].join('\n');
 const entry=preview?'':source('report-reconcile-cli.mjs').replace('process.argv.length!==2','process.argv.length!==1');
 return [evidence,shared,entry].join('\n')
  .replace(/^(?:import|export) (?:\{[^\n]*\}|\*) from '(?:\.\/report-(?:evidence|reconcile)|\.\/resolution-evidence|\.\.\/server\/platform\/resolution-guards)\.mjs';$/gm,'')
  .replaceAll("from '../server/","from './server/");
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(program(process.argv[2]));
