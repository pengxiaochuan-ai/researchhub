import {captureUrl} from './formal-capture-session.js';
import {formalUrl,selectFormalProtocol} from './formal-preparation-session.js';
import {analysisUrl} from './formal-analysis-session.js';
import {reportsUrl} from './formal-reports-session.js';
export function studyWorkflowStages(item,studyId){
 const c=item?.workflowCapabilities;if(item?.study?.id!==studyId||item.capabilities?.canRead!==true||!c||!['canReadVisits','canReadAnalysis','canReadReports'].every(k=>typeof c[k]==='boolean'))throw Error('研究流程暂不可核对，请重新读取概览。');
 const executing=item.preparation?.executingProtocol;
 const protocol=executing??selectFormalProtocol(item.preparation?.protocols).protocol;
 const version=Number.isSafeInteger(protocol?.versionNumber)?' v'+protocol.versionNumber:'';
 return[
  {key:'prepare',label:executing?'执行方案'+version:'准备研究',href:formalUrl('s11',studyId,protocol?.id),detail:'核对方案、访视和问卷'},
  {key:'visits',label:'访视与采集',href:c.canReadVisits?captureUrl('s09',studyId):null,detail:c.canReadVisits?'查看待访视与采集安排':'需当前研究的访视读取权限'},
  {key:'analysis',label:'分析结果',href:c.canReadAnalysis?analysisUrl(studyId):null,detail:c.canReadAnalysis?'核对计划、来源与计算结果':'需本研究的分析权限'},
  {key:'delivery',label:'审核交付',href:c.canReadReports?reportsUrl(studyId):null,detail:c.canReadReports?'预览、审核与交付固定报告':'需本研究的报告读取权限'},
 ];
}
