// These script runs predate the acceptanceFixture marker. Limit cleanup to
// identified runs and their original tasks. Never infer this from a title prefix.
const novemberRuns=new Map([
 ['cmweo917d000elu3qyya46bb7','PHQ-9电子表单独立合成核对 · rh-study-form-7f86dc4f'],
 ['cmwj36oxr000zluck6xo6uu3t','访视采集、集中审阅与完成 · 独立合成演练 rh-visit-qa-d3646f9f'],
 ['cmweoksaz000uluwfikxsnp0s','表5合成操作策略软件验证 · rh-table5-form-f925b281'],
 ['cmwuo4nkl0001ludp5okeb5r2','BN-01 合成多中心验收 · bn01-5e234445'],
 ['cmwersodv000plujs0us552v3','表5已确认项目操作规则合成验证 · rh-rule-confirm-7f40287f'],
 ['cmwuo6yil0001lu6i5t8fm5su','BN-01 合成多中心验收 · bn01-728f4bb0'],
 ['cmwuo7okx001zlu6iysp16lkz','BN-01 合成多中心验收 · bn01-67b0be85'],
 ['cmwf3fg0q0009lumcusoriyes','GENERAL-UNIT-20261113 合成单位验收'],
 ['cmwcc7ft60002lua6zkvh0mxj','科研流程合成贯通 · T05 rh-t05-http-f75b3165'],
 ['cmwcefd7b0001lunqopt4tgpz','历史转版合成验收 · rh-t05-migration-http-d2847f1d'],
 ['cmwcefys7001plunq1y78fdfp','历史转版合成验收 · rh-t05-migration-http-a8554a3d'],
 ['cmwcf4l000001lub0yi88lnob','筛选与同意合成验收 · rh-t06-http-2294468a'],
 ['cmwuo95fl008ylu6ixu0udmhm','BN-01 合成多中心验收 · bn01-c1b40de9'],
 ['cmwczp5hk0003lud9lsla5b75','通用科研流程合成验收 · rh-workflow-benchmark-747c689d'],
 ['cmwd4648j00etlubh0d1juevf','通用科研流程合成验收 · csv-multiline-c758b8ea']
]);

export function withoutLegacyTaskFixtures(projects){
 const archivedRuns=projects.filter(p=>novemberRuns.has(p.id)&&novemberRuns.get(p.id)===p.name).map(p=>p.id);
 const excluded=[];
 if(archivedRuns.length)excluded.push({researchProjectId:{in:archivedRuns},OR:[
  {taskType:'data_capture'},
  {taskType:'custom',id:{in:['cmwcxsy3h0001luhgaq4kqumz','cmwcze95e0020luyznmj4yl4l','cmwczei8f002xluyziayj99r7']}}
 ],createdAt:{gte:new Date('2026-11-01T00:00:00Z'),lt:new Date('2026-12-01T00:00:00Z')}});
 // The S08 test shared a project with other work. Exclude only the two known rows.
 const researchProjectId='rh-kb-local-b0e2af9d-project';
 if(projects.some(p=>p.id===researchProjectId))excluded.push(
  {researchProjectId,id:'cmvzctoga0008luff0slikx83',name:'rh-s08-1c6165b1-浏览器编辑已保存'},
  {researchProjectId,id:'cmvzclpao0003luffob05xtgu',name:'rh-s08-1c6165b1-接口编辑已保存'}
 );
 return excluded.length?{NOT:excluded}:{};
}
