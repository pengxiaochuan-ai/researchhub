import subprocess,json

def container(service):
    ids=subprocess.check_output(['docker','ps','-q','--filter','label=com.docker.compose.project=researchhub-backend','--filter','label=com.docker.compose.service='+service],universal_newlines=True).splitlines()
    assert len(ids)==1
    return ids[0]

pdf="""import pymupdf,sys
with pymupdf.open() as doc:
 for number in range(1,26):
  doc.new_page().insert_text((40,40),'Synthetic API progress sample page '+str(number))
 sys.stdout.buffer.write(doc.tobytes())
"""
buffer=subprocess.check_output(['docker','exec',container('researchhub-doc-parser'),'python','-c',pdf],timeout=15)
js=r'''
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readResearchRuntimeConfig} from './server/research-runtime/config.mjs';
import {runtimeDependencies} from './server/research-runtime/dependencies.mjs';
import {bindRuntimeTransactions,withDeploymentTransaction} from './server/database/transactions.mjs';
import {createRuntimeDocExtractor} from './server/research-runtime/knowledge-parser.mjs';
import {createKnowledgeImportProgress} from './server/research-runtime/knowledge-import-progress.mjs';
import {projectSessionMaterial} from './server/ai-agent/session-materials.mjs';
import {materialStateLabel} from './src/session-material-session.js';

const config=readResearchRuntimeConfig(process.env);
assert.equal(config.identity.database,'researchhub');
const {load}=runtimeDependencies(config.core);
const prisma=new (load('prisma/prisma.service','PrismaService'))();
try {
 const env=bindRuntimeTransactions({prisma,expected:config.identity});
 const rows=await withDeploymentTransaction(env,'direct',tx=>tx.$queryRawUnsafe(
  `SELECT t.status,d.status AS document_status,d.reviewed,
   (SELECT count(*)::int FROM public.knowledge_chunk c WHERE c."docId"=d.id AND c."tenantId"=m.tenant_id) AS indexed_chunks
   FROM rh_ai.session_materials m JOIN public.knowledge_import_task t ON t.id=m.import_task_id
   JOIN public.knowledge_doc d ON d.id=t."docId"
   WHERE m.tenant_id=$1 AND m.session_id=$2 AND t.id=$3`,
  config.identity.tenantId,'cmwz50kfe007fqg077gvbqz2l','cmx4eicio000bn107oqm3xe7f'),
  {readOnly:true});
 assert.equal(rows.length,1);
 assert.equal(rows[0].status,'complete');
 assert(rows[0].indexed_chunks>0);
 console.log(JSON.stringify({originalImport:rows[0]}));
} finally {await prisma.app.$disconnect();await prisma.elevated.$disconnect();}

const module=createKnowledgeImportProgress();
const task={status:'processing',stage:'parsing',progress:45};
const material={id:'synthetic',version:1,deleted_at:null,state:'importing',created_at:new Date(0)};
const labels=[];
const extract=createRuntimeDocExtractor({Native:class{},parserUrl:process.env.KB_DOC_PARSER_URL,resolveMetadata:()=>({}),onPdfProgress:module.report});
const queue={
 async status(){return [task];},
 async process(id){
  await this.progress({id},'parsing',45);
  const result=await extract.extract('progress.pdf',readFileSync(0));
  assert.equal(result.pageCount,25);
  await this.progress({id},'creating_draft',85);
 },
 async progress(claim,stage,percent){
  assert.equal(claim.id,'synthetic');
  Object.assign(task,{stage,progress:percent});
  labels.push(materialStateLabel(projectSessionMaterial(material,{source:{filename:'progress.pdf'},task})));
 }
};
module.attach(queue);
await queue.process('synthetic');
assert.deepEqual(labels,['正在解析','已解析 12 / 25 页','已解析 24 / 25 页','已解析 25 / 25 页','正在建立索引']);
console.log(JSON.stringify({actualParserHttp:true,syntheticProgressLabels:labels,databaseWrites:0,modelCalls:0}));
'''
result=subprocess.run(['docker','exec','-i',container('researchhub-api'),'node','--input-type=module','-e',js],input=buffer,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=55)
print(result.stdout.decode(),flush=True)
if result.returncode:
    print(result.stderr.decode().splitlines()[-8:],flush=True)
raise SystemExit(result.returncode)
