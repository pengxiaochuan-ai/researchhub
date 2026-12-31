import {getDocument,GlobalWorkerOptions} from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&url';
import {extractPdfEvidence} from './trial-pdf.mjs';

GlobalWorkerOptions.workerSrc=workerUrl;
export async function readPaper(file,papers,signal){
 if(!file.size||file.size>25*1024*1024)throw Error('文件为空或超过 25 MB。');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(String.fromCharCode(...bytes.slice(0,5))!=='%PDF-')throw Error('请选择有效的 PDF。');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 signal.throwIfAborted();
 const task=getDocument({data:bytes,isEvalSupported:false,useWorkerFetch:false,disableFontFace:true,stopAtErrors:true});
 const stop=()=>{void task.destroy().catch(()=>{});};
 const pages=[];
 let total=0,timeout;
 try{
  const deadline=new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('timeout')),40000);});
  signal.addEventListener('abort',stop,{once:true});
  const pdf=await Promise.race([task.promise,deadline]);
  if(pdf.numPages>120)throw Error('length');
  for(let i=1;i<=pdf.numPages;i++){
   signal.throwIfAborted();
   const page=await Promise.race([pdf.getPage(i),deadline]);
   const content=await Promise.race([page.getTextContent(),deadline]);
   let text='',last;
   for(const item of content.items){
    if(typeof item.str!=='string')continue;
    if(last&&!last.hasEOL&&Math.abs(item.transform[5]-last.transform[5])>Math.max(4,item.height*.75))text+='\n';
    text+=item.str+(item.hasEOL?'\n':'');
    last=item;
    if(total+text.length>1400000)throw Error('length');
   }
   total+=text.length;
   pages.push(text);
   page.cleanup();
  }
 }catch(e){
  if(e.name==='PasswordException')throw Error('文件加密，请选择可直接读取的授权原文。');
  if(e.message==='length')throw Error('超过 120 页或文字过多，请选择单篇论文。');
  throw Error('PDF 解析中断或文件损坏，请检查后重试。');
 }finally{clearTimeout(timeout);signal.removeEventListener('abort',stop);stop();}
 return {...extractPdfEvidence(pages,papers),hash};
}
