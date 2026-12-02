// This link opens the current user's permitted catalog; it never grants Hub inclusion.
export const HUB_ASSET_SUBMISSION_HREF='/pages/a01/?status=approved';
export function hubAssetSubmissionState(asset,user){
 if(asset?.family!=='business'||!user?.accountId||asset.ownerAccountId!==user.accountId)return 'hidden';
 return asset.hubSourceStudyId?'ready':'unbound';
}
