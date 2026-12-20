import React,{useState} from 'react';
import {readResearchProjectRoute} from '../../src/research-projects-session.js';
import {useResearchDirectory} from './research-directory-hooks.js';
import ProjectDirectory from './ProjectDirectory.jsx';

export default function ResearchProjects(){
 let routeError;try{readResearchProjectRoute('q02',location.search);}catch(error){routeError=error.message;}
 const [query,setQuery]=useState('');
 const directory=useResearchDirectory({limit:20,query,onIdentityReset:()=>setQuery('')});
 return <ProjectDirectory directory={directory} query={query} onQuery={setQuery} routeError={routeError}/>;
}
