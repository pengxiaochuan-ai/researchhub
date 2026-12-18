import React from 'react';
import {createRoot} from 'react-dom/client';
import QuestionnaireH5 from '../shared/QuestionnaireH5.jsx';
const root=createRoot(document.getElementById('root'));
let sequence=0;
const openInvitation=()=>root.render(<QuestionnaireH5 key={++sequence}/>);
openInvitation();
// Switching links in one tab must discard the previous assignment and answers.
window.addEventListener('hashchange',openInvitation);
