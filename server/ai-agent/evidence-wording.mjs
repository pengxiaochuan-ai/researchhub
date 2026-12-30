// Only remove a complete question about the evidence. Do not strip 如何
// independently: it can introduce a comparator or an additional restriction.
export function stripEvidenceWording(text){
 return text.replace(/(?:现有|目前的?|临床)?(?:研究)?证据\s*(?:情况)?(?:如何|怎么样|怎样)(?:呢|吗)?(?=\s*(?:[？?，,。！!；;]|$))/gu,' ');
}

// Only one complete, non-semantic heading is presentation. Do not discard
// arbitrary bracketed text such as a population, exclusion or project name.
export function withoutQuestionHeading(text){
 const heading=/^\s*(?:【([^】\n]{1,24})】|\[([^\]\n]{1,24})\])\s*[:：]?\s*(?=\S)/u.exec(text);
 if(!heading)return text;
 const label=(heading[1]??heading[2]).trim();
 if(!/^(?:科研问题|研究问题|问题|提问|文献检索|证据检索|(?:UI|界面|检索|功能|问答)?(?:回归)?测试)(?:\s*#?\d{1,4})?$/iu.test(label))return text;
 return text.slice(heading[0].length);
}
