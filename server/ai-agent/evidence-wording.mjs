// Only remove a complete question about the evidence. Do not strip 如何
// independently: it can introduce a comparator or an additional restriction.
export function stripEvidenceWording(text){
 return text.replace(/(?:现有|目前的?|临床)?(?:研究)?证据\s*(?:情况)?(?:如何|怎么样|怎样)(?:呢|吗)?(?=\s*(?:[？?，,。！!；;]|$))/gu,' ');
}
