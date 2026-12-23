// Issuer-specific overview links are derived only from discovered publisher
// URLs. They are empty candidates, never evidence until a real read succeeds.
export const versionQuestion=q=>/指南|guideline/i.test(q)&&/版本|发布|适用|替代|取代|更新|新旧|最新|修订|指南编号|replac|version/i.test(q);
export function issuerOverview(href){
 let u;try{u=new URL(href);}catch{return null;}
 if(u.origin!=='https://www.nice.org.uk'||u.username||u.password)return null;
 const m=u.pathname.match(/^\/guidance\/((?:ng|cg|ph|qs|ta|htg)\d{1,5})(?:\/|$)/i);
 return m?'https://www.nice.org.uk/guidance/'+m[1].toLowerCase():null;
}
export function withIssuerOverviews(candidates){
 const selected=[],seen=new Set();
 for(const c of candidates){
  const link=issuerOverview(c.url);
  if(!link||seen.has(link))continue;
  seen.add(link);
  selected.push({url:link,title:'NICE · '+link.split('/').at(-1).toUpperCase()+' · 发布机构概览（待核对） '+String(c.title??'').slice(0,120),
   text:'',coverage:'publisher-link',derivedFrom:c.url,retrievedAt:c.retrievedAt});
 }
 if(!selected.length)return candidates;
 return [...selected,...candidates.filter(c=>!seen.has(c.url))];
}
export const guideSearchHint='优先检索发布机构的指南概览页。核对版本需要实际打开网页，优先读取与题目匹配的发布机构概览链接，如有发布机构概览（待核对），先选与题意相符的概览。不读下载文件、导航页或证据附录。';
export const guideReadHint='只引用已读的发布机构网页原句。分开说明发布机构、指南编号、适用对象、首次发布日期、复审日期和完整或部分替代的版本。逐项给出短原句，日期沿用发布页原格式，版本关系须有明确替代文字。未知项请说明未核实。不得由检索日期推断最新版，不将共识、综述或证据附录作指南。';
