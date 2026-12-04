import test from 'node:test';
import assert from 'node:assert/strict';
import {researchDesignLinks,RESEARCH_DESIGN_URLS} from './research-design-links.js';
test('only exact backend-verified method references become clickable in the existing answer',()=>{
 const message={role:'assistant',meta:{sourceStatus:'current',provenance:{hubResearchDesign:{schema:'hub-design-fit.v1',methodology:[{id:'M1',url:RESEARCH_DESIGN_URLS.M1}]}}}};
 assert.deepEqual(researchDesignLinks(message),[RESEARCH_DESIGN_URLS.M1]);
 for(const m of [{...message,role:'user'},{...message,meta:{...message.meta,sourceStatus:'restricted'}},{...message,meta:{sourceStatus:'current',provenance:{hubResearchDesign:{schema:'hub-design-fit.v1',methodology:[{id:'M1',url:'https://evil.example'},{id:'M99',url:RESEARCH_DESIGN_URLS.M1}]}}}}])assert.deepEqual(researchDesignLinks(m),[]);
});
