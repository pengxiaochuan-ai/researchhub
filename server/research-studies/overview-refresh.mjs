import {createHash} from 'node:crypto';

// Always compute from this request's fully authorized result, never a cached
// permission or a timestamp on the project (task sources may change separately).
export async function readOverview(service,user,studyId,previous){
 const data=await service.overview(user,studyId);
 if(previous!=='full'&&!/^[a-f0-9]{64}$/.test(previous))return data;
 const viewer={accountId:user.accountId,authVersion:user.authVersion};
 const revision=createHash('sha256').update(JSON.stringify([user.tenantId,viewer,studyId,data])).digest('hex');
 return previous===revision?{unchanged:true,revision,viewer}:{...data,revision,viewer};
}
