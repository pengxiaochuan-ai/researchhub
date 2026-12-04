export const RESEARCH_DESIGN_URLS=Object.freeze({
 M1:'https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-08',
 M2:'https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-23',
 M3:'https://www.consort-spirit.org/',
 M4:'https://www.strobe-statement.org/',
 M5:'https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-25',
 M6:'https://www.ncbi.nlm.nih.gov/sites/books/NBK126187/',
});
export function researchDesignLinks(message){
 const p=message?.meta?.provenance?.hubResearchDesign;
 if(message?.role!=='assistant'||message.meta?.sourceStatus!=='current'||p?.schema!=='hub-design-fit.v1'||!Array.isArray(p.methodology))return[];
 return [...new Set(p.methodology.filter(m=>Object.hasOwn(RESEARCH_DESIGN_URLS,m?.id)&&m.url===RESEARCH_DESIGN_URLS[m.id]).map(m=>m.url))];
}
