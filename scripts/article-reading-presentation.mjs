import {createHash} from 'node:crypto';
import {renderArticleNumericFact} from './article-numeric-evidence.mjs';
import {renderArticleSourceReview} from './article-source-review.mjs';

const hash=v=>createHash('sha256').update(v).digest('hex');
const titles=['结论','依据与来源','局限与下一步','研究参考价值'];
const numberWarning='待核对：相关句含尚未核实的数量、测量值或计算，未作为结论交付；请对照右侧原文。本轮未执行新增计算。';
const transition='### 原文表述核对\n\n摘要与正文的逐项对应关系尚未核齐，以下保留待核对项，不能据此判断全文一致。';

function readableReview(review){
 return{...review,items:review.items.map(item=>{
  let text=item.text;
  if(item.kind==='planned-primary-outcome'&&item.state==='source-fact'&&item.sources.some(s=>/^The primary outcome is the cycle ovulation rate \(COR\) at Week \d+, verified via transvaginal ultrasound\.$/.test(s.quote))){
   text=text.replace('cycle ovulation rate (COR)','周期排卵率（cycle ovulation rate，COR）').replace('transvaginal ultrasound','经阴道超声（transvaginal ultrasound）');
  }
  if(item.kind==='negative-finding'&&item.outcome==='sleep efficacy'&&item.sources.some(s=>/\bSleep efficiency\b/i.test(s.locator?.section??''))){
   text=text.replace('在 sleep efficacy 方面','在睡眠效率（原文此处写作 sleep efficacy）方面');
  }
  return{...item,text};
 })};
}

// Call only after verifyArticleResponse and current authorization/source checks.
// This disposable projection never changes a sealed answer or its receipt.
export function articleReadingProjection(accepted,pack){
 const {text,validation,numericEvidence}=accepted??{};
 if(!['rh-article-response.v11','rh-article-response.v12'].includes(validation?.schema)||typeof text!=='string'||hash(text)!==validation.textHash||!Array.isArray(validation.sourceReview?.items)||!['complete','partial'].includes(validation.delivery?.status)||!Array.isArray(numericEvidence))return null;
 const headings=[...text.matchAll(/^## (.+)$/gm)];
 if(headings.length!==4||headings.some((m,i)=>m[1]!==titles[i]))return null;
 const sections=headings.map((m,i)=>({title:m[1],body:text.slice(m.index+m[0].length,headings[i+1]?.index??text.length).trim()}));
 const appendix=[];
 for(const fact of numericEvidence){
  const quote=renderArticleNumericFact(fact),matches=sections.filter(s=>s.body.includes(quote));
  if(matches.length!==1||matches[0].body.split(quote).length!==2)return null;
  appendix.push({title:matches[0].title,quote});matches[0].body=matches[0].body.replace(quote,'').trim();
 }
 const warningSections=[];
 for(const section of sections){
  const paragraphs=section.body.split('\n\n');
  if(paragraphs.includes(numberWarning)){warningSections.push(section.title);section.body=paragraphs.filter(p=>p!==numberWarning).join('\n\n');}
 }
 const review=validation.sourceReview,displayReview=readableReview(review);
 for(const [key,index]of [['observations',1],['limitations',2]]){
  const oldBlock=renderArticleSourceReview(review,key);if(!oldBlock)continue;
  if(sections[index].body.split(oldBlock).length!==2)return null;
  let body=sections[index].body.replace(oldBlock,'').trim();
  const pending=key==='limitations'&&review.items.some(i=>i.kind==='composition-alignment');
  if(pending)body=body.replace(transition,'').trim();
  let block=renderArticleSourceReview(displayReview,key);
  if(key==='observations')block=block.replace('### 原文核对要点','### 阴性结果核对');
  if(pending)block=block.replace('### 原文核对要点','### 摘要与正文待核对')+'\n\n本次仅核对所选片段，不能据此判断全文一致。';
  sections[index].body=key==='observations'&&review.items.some(i=>i.kind.startsWith('planned-'))?block+'\n\n### 解读\n\n'+body:body+'\n\n'+block;
 }
 if(warningSections.length)sections[2].body='**本次未交付内容**\n\n'+warningSections.join('、')+'中的部分模型数值转述未交付。未交付的是AI转述，不表示原文数值已被判定错误；'+(appendix.length?'原文依据仍完整保留在末尾':'请核对右侧固定原文')+'，本轮未新增计算。\n\n'+sections[2].body;
 let intro=text.slice(0,headings[0].index).trim();
 if(pack&&pack.packHash===validation.packHash&&Array.isArray(pack.fragments)){
  const roles={abstract:'摘要',methods:'方法',results:'结果',discussion:'讨论',limitations:'局限',table:'表格',body:'正文'};
  const labels=new Map(pack.fragments.map((f,i)=>[f.id,(Object.hasOwn(roles,f.role)?roles[f.role]:Object.hasOwn(roles,f.field)?roles[f.field]:'原文')+'第 '+(i+1)+' 段']));
  for(const section of sections){
   section.body=section.body.replace(/^依据片段：(fragment-\d+(?:、fragment-\d+)*) \[1\]$/gm,(line,list)=>{
    const ids=list.split('、');
    return ids.every(id=>labels.has(id))?'核对依据：'+ids.map(id=>labels.get(id)).join('、')+' [1]':line;
   });
  }
  const tables=pack.fragments.filter(f=>f.field==='table').length;
  intro+='\n\n本次选段共 '+pack.fragments.length+' 段，'+(tables?'含 '+tables+' 段表格内容':'未选入表格')+'。序号按本次选段顺序排列，不代表全文。';
 }
 const readingText=intro+'\n\n'+sections.map(s=>'## '+s.title+'\n\n'+s.body.trim()).join('\n\n')+(appendix.length?'\n\n---\n\n**附：原文数值依据**\n\n'+appendix.map(a=>'对应原回答：'+a.title+'\n\n'+a.quote).join('\n\n'):'');
 return{schema:'rh-article-reading.v1',sourceTextHash:validation.textHash,textHash:hash(readingText),deliveryStatus:validation.delivery.status,text:readingText};
}
