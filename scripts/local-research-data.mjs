import {bindResearchDataControllers} from '../server/ai-agent/research-data-controller.mjs';
import {createLocalMaterialAccess} from './local-session-materials.mjs';import {createNativeResearchDataPreflight} from './ai-research-data-preflight.mjs';
import {createResearchDataStaging} from '../server/ai-agent/research-data-staging.mjs';
import {createLocalResearchDataImports} from './local-research-data-imports.mjs';
import {createLocalSubjectProfileImports} from './local-subject-profile-imports.mjs';
import {researchDataSourceAllowed} from '../server/ai-agent/research-data-origin.mjs';
export function createLocalResearchData({env,ids,load,require,storage}){
 const imports=createLocalResearchDataImports({env,ids,load,require,storage});
 const profiles=createLocalSubjectProfileImports({env,ids,load,storage});
 if(typeof imports.assertSourceCancellationInTx!=='function')throw Error('DATA_IMPORT_CANCEL_GUARD_REQUIRED');
 const service=createResearchDataStaging({access:createLocalMaterialAccess({env,ids,load}),engine:createNativeResearchDataPreflight({load,require}),storage,assertCancellation:async(...args)=>{await imports.assertSourceCancellationInTx(...args);await profiles.assertSourceCancellationInTx(...args);}});
 return bindResearchDataControllers({load,require,service,imports,profiles,researchDataSourceAllowed});
}
