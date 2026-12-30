const current={
 p002:'首页',p006:'个人资料',p010:'确认研究邀请',h01:'领域研究',e01:'研究论文',
 g03:'用户与权限',g04:'审计日志',g05:'AI 用量与对账',s01:'研究概览',s05:'分析数据准备',
 s06:'统计分析',s09:'访视与采集',s10:'研究报告',s11:'执行准备配置',q01:'新建课题',
};
export function pageTitle(page,search=''){
 const view=new URLSearchParams(search).get('view');
 const sub=page.id==='g02'?new Map([['token-reconciliation','AI 用量与对账'],['academic-content','资讯与活动']]).get(view):null;
 return (sub||current[page.id]||page.title)+'｜灵枢心域';
}
export function brandPage(html,page){
 const title='<title>'+pageTitle(page)+'</title>';
 if(/<title\b[^>]*>[\s\S]*?<\/title>/i.test(html))return html.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i,title);
 return /<head\b[^>]*>/i.test(html)?html.replace(/<head\b[^>]*>/i,'$&'+title):title+html;
}
