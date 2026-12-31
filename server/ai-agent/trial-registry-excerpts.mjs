// Source catalogue transcribed from public registry fields. No inferred treatment,
// result or quality rating. Keep field name, linkage and provenance together.
export const registerExcerpts=[
 {
  registry:'ANZCTR',identifier:'ACTRN12616001382460',checked:'2027-01-01',
  url:'https://www.anzctr.org.au/Trial/Registration/TrialReview.aspx?id=371590',
  publicationDoi:'10.1016/j.ptsp.2018.10.001',
  protocolDoi:'10.1186/s13063-017-2129-7',
  location:'Description of the comparator or control',field:'comparator',
  quote:'Control group will be advised to continue with their usual activities.',
  translation:'建议对照组维持日常活动，包括既有医疗服务的使用。'
 },
 {
  registry:'WHO ICTRP · ChiCTR',identifier:'ChiCTR-IPR-17010411',checked:'2027-01-01',
  url:'https://trialsearch.who.int/Trial2.aspx?TrialID=ChiCTR-IPR-17010411',
  location:'Primary Outcome(s)',field:'outcomes',
  quote:'abdominal pain;constipation;fecal bacteria;quality of life;',
  translation:'腹痛、便秘、粪便细菌、生活质量。'
 }
];

export function matchRegister(article,records=registerExcerpts){
 const mentioned=new Set(String(article.abstractText??'').toUpperCase().match(/\b(?:ACTRN\d{14}|CHICTR-[A-Z0-9-]+)\b/g));
 const matches=records.filter(r=>r.publicationDoi?
  r.publicationDoi===article.doi?.toLowerCase()&&(!mentioned.size||mentioned.has(r.identifier.toUpperCase())):
  mentioned.size===1&&mentioned.has(r.identifier.toUpperCase()));
 return matches.length===1?matches[0]:null;
}
