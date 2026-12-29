import {verifiedStageLink} from './guide-conversation.js';
import {researchProjectUrl,researchProjectsUrl} from './research-projects-session.js';
import {academicHref,publicAcademicHref} from './academic-content-route.js';

export const HELP_UPDATED='2026-11-19';
export const HELP_CATEGORIES=['开始使用','领域资料','课题与协作','采集与分析','知识与AI','管理与治理','功能规划'];
export const HELP_STATUS={available:'使用指南',restricted:'按权限使用',planned:'尚未开放'};
const projects={label:'查看我的课题',href:researchProjectsUrl};

export const HELP_ARTICLES=[
 {id:'start',category:'开始使用',status:'available',audience:'所有用户',title:'从我的工作台开始',summary:'找到课题、待办和知识积累，沿四个阶段继续研究。',keywords:['首页','我的科研','工作台','入门','新手'],sections:[
  {title:'先找到自己的工作',steps:['登录后进入“我的工作台”，查看待办与“我的课题”。','已有课题可直接进入；需要查找更多课题时点“查看更多课题”。','进入研究概览后，按当前状态选择“准备研究”“完成访视”“分析结果”或“审核交付”。','已有结果先回看，只有确实需要新操作时才继续办理。']},
  {title:'为什么有些入口看不到',paragraphs:['页面按当前账号、课题角色和工作状态提供操作。加入灵枢心域不等于自动获得全部私有课题权限。']}
 ],action:{label:'打开我的工作台',href:'/pages/p01/'}},
 {id:'account',category:'开始使用',status:'available',audience:'新用户及已有账号用户',title:'注册、登录与加入审核',summary:'完成邮箱验证后查看加入进度，无需再填一份入会申请。',keywords:['注册','入会','申请','准入','密码','找回','补充','拒绝'],sections:[
  {title:'首次加入',steps:['在注册页填写邮箱，按页面提示查收验证邮件。','从原邮件打开链接，填写展示名称并设置密码，完成账号创建。','加入申请会随账号创建进入审核；登录后按页面显示查看状态。','如需补充，只补页面指出的内容；通过后继续进入我的工作台。']},
  {title:'已有账号或忘记密码',paragraphs:['已有账号直接登录，不需要重新注册。忘记密码时从登录页选择“找回密码”；尚未绑定验证邮箱的旧账号请联系管理员。','请到提交的邮箱查收邮件，并在 15 分钟内完成验证或密码重置。拒绝后是否可重新申请，以本人状态页的说明为准。']}
 ],action:{label:'前往登录',href:'/pages/p003/'}},
 {id:'privacy',category:'开始使用',status:'available',audience:'所有用户',title:'哪些资料会被别人看到',summary:'区分公开资料、Hub内部成员内容、私有课题与演示样例。',keywords:['公开','隐私','权限','成员可见','合成','演示','真实数据'],sections:[
  {title:'看清资料范围',paragraphs:['公开资料可供访客浏览；标为“hub内部成员可见”的资讯和活动需要相应成员资格。','个人及课题资料按实际授权访问，不会因注册、关注领域、上传或保存而自动公开。资产的审核、共享、公开及AI使用许可也分别核对。']},
  {title:'示例与正式研究',paragraphs:['标为合成或演示的业务数据用于体验流程，不能作为真实受试者记录或科研结论。演示模式的浏览器内草稿不能跨设备同步。','正式研究请按所在机构的数据、伦理及授权要求办理；不要在演示样例中填写真实受试者个人信息。']}
 ]},
 {id:'troubleshooting',category:'开始使用',status:'available',audience:'所有用户',title:'遇到错误、无权限或结果不确定时怎么办',summary:'先保留输入并核对原操作，避免重复提交或重复运行。',keywords:['失败','报错','刷新','重试','超时','没权限','登录过期','联系','客服'],sections:[
  {title:'按页面提示继续',steps:['登录过期时重新登录，再返回原页面；不要重新建立同一个课题或申请。','无权限时先确认账号和当前课题，再联系研究负责人或管理员。','保存或运行结果不确定时，使用原页的“核对上次操作结果”等入口；未确认前不要重复提交。','读取失败可用原页的重试按钮。离开前先保存仍未提交的输入。']},
  {title:'需要协助时提供什么',paragraphs:['记录页面名称、操作步骤、发生时间和提示文字，必要时提供不含敏感信息的截图，交由研究负责人或平台管理员处理。不要提供密码、验证码或受试者个人信息。']}
 ],action:{label:'返回我的工作台',href:'/pages/p01/'}},
 {id:'evidence',category:'领域资料',status:'available',audience:'访客及领域研究者',title:'查找领域文献、指南和研究资料',summary:'先选领域，再按问题筛选已收录、获准使用的资料。',keywords:['搜索','检索','论文','文献','指南','共识','临床注册','研究证据'],sections:[
  {title:'从领域开始',steps:['从“领域研究”进入针灸防治情志病领域，查看当前收录资料及研究方向。','在相应的研究论文、指南或临床研究目录设置关键词和筛选条件。','需要“应用筛选”的页面，选好条件后再应用；打开结果核对题名、来源与适用范围。']},
  {title:'收录范围与可读内容',paragraphs:['目录反映平台当前收录及获准展示的资料，不代表整个领域的全部文献。题录可见不等于全文、原图或附件均可读取；缺失或受限内容以页面提示为准。']}
 ],action:{label:'浏览领域资料',href:'/pages/h01/?hubKey=lingshu-xinyu'}},
 {id:'reading',category:'领域资料',status:'available',audience:'需要阅读和引用论文的用户',title:'阅读论文并核对来源',summary:'从检索结果进入详情，核对原文、图表和引用位置。',keywords:['全文','原文','摘要','图表','图片','引用','来源','单篇解读'],sections:[
  {title:'阅读与引用',steps:['在研究论文列表选择目标论文，进入详情。','按可用范围阅读摘要、正文、图表或原站资料，核对来源与版本。','使用AI解读时，沿引用回到对应原文，区分原文事实与AI推论。']},
  {title:'为什么有的内容打不开',paragraphs:['全文、图表及附件受资料范围和使用依据限制。没有内容或授权时，不应把摘要或AI概括当成完整原文；可按页面提供的原站链接继续核对。']}
 ],action:{label:'打开研究论文',href:'/pages/e01/'}},
 {id:'events',category:'领域资料',status:'available',audience:'访客及Hub内部成员',title:'查看资讯、通知与学术活动',summary:'按内容类型、活动状态和关键词找到当前信息与回顾。',keywords:['活动','讲座','通知','资讯','研究进展','回放','报名'],sections:[
  {title:'查找与回看',steps:['进入公开学术动态，选择资讯、研究进展、项目通知或活动。','按标题或摘要搜索；活动还可以按即将举行、进行中或回顾等状态查看。','打开详情核对实际时间、地点或方式，并使用获准提供的资料链接。']},
  {title:'可见范围',paragraphs:['公开学术动态只展示已公开内容；Hub内部成员内容需在登录后的领域研究中按资格查看。已经结束的活动可作为回顾查看；是否提供回放或原资料，以活动实际链接及使用范围为准。','目前主要提供信息与资料浏览，不提供报名支付、会议签到或视频会议服务。']}
 ],action:{label:'查看学术动态',href:publicAcademicHref()}},
 {id:'directory',category:'领域资料',status:'available',audience:'查找领域团队与研究者的用户',title:'查找研究团队、研究者与地图位置',summary:'使用目录和地图了解研究力量，核对详情及资料来源。',keywords:['专家','学者','研究者','团队','医院','机构','地图','地区'],sections:[
  {title:'查找研究力量',steps:['在研究团队目录搜索，并按方向、地区或机构等条件筛选。','需要了解分布时切换地图；从结果进入详情，核对团队资料及来源。','需要查找个人时，进入“研究者”目录搜索，再查看其已收录的研究方向、关联团队与成果。']},
  {title:'不要把目录当成授权或排名',paragraphs:['公开介绍不等于已加入团队、获得指导或取得课题资料权限。地图中的城市参考位置不是精确地址；成果数量是当前收录关联，不是个人生涯总成果或影响力排名。']}
 ],action:{label:'浏览研究团队',href:'/pages/t01/'}},
 {id:'draft',category:'课题与协作',status:'restricted',audience:'有课题创建权限的研究者',title:'新建课题并保存草稿',summary:'从我的工作台建立研究问题，保存后继续研究准备。',keywords:['创建','新建课题','草稿','题名','PICO','研究组'],sections:[
  {title:'从问题开始',steps:['在我的工作台右侧“我的课题”中点“新建课题”。','填写课题题名、核心研究问题与已有研究信息。','资料尚不完整时先保存草稿；准备继续时使用“保存并准备研究”等原页入口。','之后可从“我的课题”重新打开，不需要重复新建。']},
  {title:'创建与启用不是同一步',paragraphs:['没有创建入口时，请核对当前账号权限。建立课题或保存设计草稿不等于方案已经批准、采集已经启用；后续仍按研究状态与审核要求办理。']}
 ],action:{label:'新建研究课题',href:researchProjectUrl()}},
 {id:'design',category:'课题与协作',status:'restricted',audience:'课题负责人及设计协作者',title:'完善研究设计并准备执行方案',summary:'核对问题、证据和方案，再按审核要求启用执行安排。',keywords:['方案','设计','科学问题','PICO','模板','访视计划','批准','启用'],sections:[
  {title:'设计与准备',steps:['从当前课题进入研究设计，核对研究问题、PICO与已有证据。','使用建议时逐项采纳、修改或拒绝，再保存自己的设计判断。','在研究概览点“准备研究”，核对访视、采集表单及执行要求。','如使用已有方案，先核对带入内容与当前课题的差异；按权限提交审核，由有权者批准并启用。']},
  {title:'需要保持的区别',paragraphs:['个人设计草稿和正式执行方案各有状态。AI建议或模板不会自动成为批准方案，资料不足的内容需要继续确认；复制方案也不继承原课题的审批。']}
 ],action:projects},
 {id:'team',category:'课题与协作',status:'restricted',audience:'研究负责人、受邀成员及管理员',title:'公开团队与课题成员有什么不同',summary:'公开目录用于了解研究力量，私有课题通过邀请与角色授权协作。',keywords:['邀请','成员','协作','加入团队','权限','接受邀请'],sections:[
  {title:'加入课题协作',steps:['研究负责人或有权管理者从当前课题的成员入口发出邀请。','受邀者使用匹配邮箱的账号登录，核对课题与授权范围后明确接受。','回到原课题，按分工处理可访问的任务和资料。']},
  {title:'范围以实际授权为准',paragraphs:['浏览公开团队、关注领域或通过Hub加入审核，不会自动获得私有课题资料。成员可做的操作取决于实际授权，不能凭一封邀请推定可审批、发布或导出。','如未收到验证邮件，可检查垃圾邮件箱，再按页面提示重新申请。']}
 ],action:projects},
 {id:'tasks',category:'课题与协作',status:'restricted',audience:'任务执行者及课题管理者',title:'处理执行任务与分工',summary:'从本人任务开始、提交证据，再由有权者验收。',keywords:['任务','待办','分派','截止日','验收','退回','进度'],sections:[
  {title:'处理自己的任务',steps:['从工作台待办或当前课题进入执行任务，打开本人负责或可协作的任务。','按任务状态开始工作，完成后提交要求的材料或证据。','查看验收结果；被退回时按意见补充后再提交。']},
  {title:'管理者与任务完成范围',paragraphs:['有权管理者可创建、编辑、分派及验收任务。任务验收不自动完成访视，也不代替方案审核或报告发布；任务中的固定证据需要核对来源。']}
 ],action:projects},
 {id:'capture',category:'采集与分析',status:'restricted',audience:'有采集权限的课题成员',title:'建档、入组与填写访视表单',summary:'在当前课题核对筛选与同意，再按适用渠道完成本次采集。',keywords:['被试','受试者','建档','筛选','同意','入组','访视','量表','问卷','H5','CSV','采集'],sections:[
  {title:'进入本次采集',steps:['在当前课题完成被试建档，分别核对筛选结论、研究参与同意和数据使用同意；符合要求后确认入组。','从研究概览点“完成访视”，选择今日待访视或全部访视中的目标。','按当前状态开始或继续，选择该表单适用的现场填写、H5或CSV渠道。','保存草稿后核对答案，再按要求提交；不需要把同一表单在所有渠道重复填写。']},
  {title:'真实状态与缺失信息',paragraphs:['同意不能默认勾选；不合格、未知或撤回状态不能当作已满足入组条件。答案缺失不自动补值，零和“否”也不能当成空值。演示样例不得作为真实受试者记录。']}
 ],action:projects},
 {id:'review',category:'采集与分析',status:'restricted',audience:'采集人员及有审阅权限的人员',title:'集中审阅并完成一次访视',summary:'先处理需关注项，再核对整份表单和访视完成条件。',keywords:['质控','质量','审阅','锁定','完成访视','关注项','检查'],sections:[
  {title:'核对到完成',steps:['在本次访视打开“集中审阅本次访视”，先查看需关注项。','逐份核对原题与答案，明确选择已核对的表单。','由当前研究中有权者按分工审阅或锁定。','必采要求齐备后，再明确点“完成访视”；已有完成记录可直接回看。']},
  {title:'不要用一个状态代替另一个',paragraphs:['系统检查不等于人工批准；任务验收也不等于访视完成。切换范围或来源发生变化后，需要重新核对相关选择与完成依据。质量统计、SDV等增强能力另见功能规划。']}
 ],action:projects},
 {id:'analysis',category:'采集与分析',status:'restricted',audience:'有分析操作权限的研究者',title:'确认数据、开始分析并回看进度',summary:'沿批准计划与当前数据运行已开放方法，已有结果先回看。',keywords:['分析','统计','计算','运行','停止','进度','恢复','放行','结果'],sections:[
  {title:'运行与核对',steps:['从当前课题概览进入“分析结果”，核对分析计划、数据来源及需要处理的问题。','计划已批准、条件满足且有操作权限时，按提示确认数据并开始分析。','离开或刷新页面后，从原课题回看进度与结果，不重复创建同一次运行。','完成后核对统计输出；需要停止时使用原页的停止操作并查看实际结果。']},
  {title:'方法与结论范围',paragraphs:['只运行当前课题已开放、适用的方法。AI解释不能代替统计计算，也不能凭文字补出缺失的数值、阈值或结论；正式采用前仍须核对计划、输入与输出。']}
 ],action:projects},
 {id:'reports',category:'采集与分析',status:'restricted',audience:'报告编写者、审核者及有导出权限的成员',title:'审核报告、下载Word与更正后交付',summary:'区分预览、保存、审核、发布和导出，保留版本与来源。',keywords:['报告','Word','下载','导出','审核','发布','更正','重新交付','结果'],sections:[
  {title:'形成并交付报告',steps:['核对分析结果后打开“查看报告预览”，或从“审核交付”选择已有报告。','检查正文、表格与附录；需要形成记录时再保存报告。','按研究分工审核、发布。已发布且来源有效、有导出权限时，点击“下载Word”。']},
  {title:'数据更正后怎么处理',paragraphs:['预览不等于保存，保存不代替审核或发布，下载也不代替上述流程。刷新页面不会自动再下载。','数据更正后，从原记录的“更正影响与重新交付”核对需要重做的审阅、访视或分析，再按需重新审核发布。系统不会自动覆盖旧结果与旧报告；更正不是日常必经步骤。']}
 ],action:projects},
 {id:'knowledge',category:'知识与AI',status:'restricted',audience:'需要积累资料与笔记的研究者',title:'整理个人知识库、文献与笔记',summary:'从自己的知识入口积累资料，核对解析状态与使用范围。',keywords:['个人知识库','知识资料','笔记','文献管理','上传','归档','搜索'],sections:[
  {title:'积累自己的知识',steps:['从我的工作台的知识入口或科研资产进入已有资料；需要研究范围时，先选有权访问的研究。','按页面提供的方式导入文献或新增笔记，核对内容、来源与处理状态。','用关键词查找资料，继续编辑或整理自己的想法。','需要让资料参与AI或共享使用时，先核对相应用途和权限。']},
  {title:'资料不是上传后立即对外使用',paragraphs:['上传、审核、AI可用及公开是不同状态。个人或课题私有资料不会因保存自动公开；解析失败或缺少内容时，先处理状态提示，不把文件名当作已读取全文。']}
 ],action:{label:'打开我的工作台',href:'/pages/p01/'}},
 {id:'asset',category:'知识与AI',status:'restricted',audience:'资产作者、研究者及审核人员',title:'把成果整理为科研资产并复用',summary:'保留来源、版本与用途，将已有积累带入下一次研究。',keywords:['资产','复用','复制','应用方案','方法工具','附件','评论','许可'],sections:[
  {title:'整理与使用资产',steps:['从科研资产目录查看可访问的文献、笔记、方案或研究产物。','需要登记报告成果时，从当前报告进入登记，按要求完善说明并提交审核。','退回后按意见修订；批准后核对来源与固定版本。','复用时检查适用范围；复制或应用方案会形成独立草稿，仍按目标课题要求确认。']},
  {title:'批准与共享的区别',paragraphs:['批准不等于公开、共享或自动允许AI使用。相关材料与AI用途需分别核对许可，来源或许可失效时按页面提示处理。固定依据检索也不等于已经生成完整AI回答。']}
 ],action:{label:'打开科研资产',href:'/pages/a01/'}},
 {id:'ai',category:'知识与AI',status:'restricted',audience:'有AI使用权限和可用额度的用户',title:'使用岐研AI并核对回答依据',summary:'围绕问题提问，区分资料回答、智能搜索与研究判断。',keywords:['AI','人工智能','智能搜索','检索','问答','额度','Token','引用','推论'],sections:[
  {title:'提问与采用',steps:['进入岐研AI，说明研究问题和希望完成的任务；涉及私有资料时先核对可用范围。','如页面提供“智能搜索”且需要外部检索，按提示主动开启；普通提问不会因此自动搜索外部资料。','核对回答的来源、原句与适用范围，区分原文事实和AI推论。','只采用经过判断的内容；结果不确定时先查看原问题状态，不重复发起同一操作。']},
  {title:'可用范围',paragraphs:['权限、使用额度、资料范围及已开放工具决定当前可做的操作。智能搜索不保证覆盖全部网站或全文；没有读到的内容不能视为已核实。','如页面提示暂不可用或额度不足，按提示处理或联系管理员。演示回答不能作为科研结论；AI文字也不能代替医学诊疗或统计分析。']}
 ],action:{label:'打开岐研AI',href:'/pages/ai01/'}},
 {id:'files',category:'知识与AI',status:'restricted',audience:'需要使用文档、表格或音视频资料的用户',title:'上传文件并核对可用状态',summary:'按页面支持的文件类型上传，再决定预览、提问或用于研究。',keywords:['文件','Excel','表格','图片','视频','音频','上传','解析','导入','附件'],sections:[
  {title:'先核对文件用途',steps:['从当前会话、知识资料或课题的相应入口选择页面支持的文件。','上传后查看处理状态，核对预览或内容是否与原文件一致。','需要提问、整理表格或用于课题时，使用该文件当前可用的操作，并核对目标研究与使用范围。']},
  {title:'上传成功不代表处理完成',paragraphs:['文件上传、内容读取和进入研究采集是不同步骤。表格是否可导入、音视频是否可预览或提问，以实际状态为准；摘要不能代替原始资料、诊断或统计结果。不要把文件中未能读取的内容当作已分析。']}
 ],action:{label:'从工作台进入资料',href:'/pages/p01/'}},
 {id:'admin-members',category:'管理与治理',status:'restricted',audience:'平台管理员',title:'审核加入申请与核对访问权限',summary:'按固定材料处理申请，明确补充或拒绝原因。',keywords:['管理员','用户','加入审核','入会审批','补充','拒绝','权限','角色'],sections:[
  {title:'处理加入申请',steps:['从“管理与治理”的用户与权限入口打开待审核申请。','核对申请人的当前材料；通过时按原页办理，不需要为同一判断重复确认。','需要补充或拒绝时，清楚指出原因，由申请人按本人状态页继续。','核对处理结果与记录，不用切换成申请人的账号代办。']},
  {title:'准入不是全部授权',paragraphs:['加入审核、专业身份认证及私有课题授权分别办理。管理员在自己的管理范围内操作，不能因页面可见而推定可以访问其他范围的资料。']}
 ],action:{label:'打开用户与权限',href:'/pages/g03/'}},
 {id:'publish',category:'管理与治理',status:'restricted',audience:'当前有效管理员',title:'编辑、发布和撤下资讯活动',summary:'在同一内容入口完成草稿、预览、范围核对与发布。',keywords:['发布','资讯','活动','编辑','更新','撤下','通知','回放','来源'],sections:[
  {title:'从草稿到发布',steps:['进入管理与治理的“资讯与活动”，新增或打开已有内容。','选择资讯、研究进展、项目通知或活动，填写标题、说明、正文和来源；活动还需核对时间、组织及地点或方式。','预览后核对来源依据与可见范围。默认“hub内部成员可见”，改为公开前先确认内容及资料链接可公开使用。','发布或更新后按成功提示回到列表核对；需要停止展示时使用撤下。']},
  {title:'内容与资料范围',paragraphs:['草稿不公开，撤下后不继续交付。来源目录审核通过不等于正文、素材或回放均可公开。活动原资料链接应有相应依据，不把内部材料放到公开范围。']}
 ],action:{label:'打开资讯与活动管理',href:academicHref({management:true})}},
 {id:'sources',category:'管理与治理',status:'restricted',audience:'有相应治理权限的管理员',title:'维护来源、团队与研究者资料',summary:'核对依据和当前版本，再保存、审核或处理异常。',keywords:['来源审核','团队维护','研究者维护','证据','退回','版本','恢复'],sections:[
  {title:'维护与核对',steps:['从管理与治理进入来源审核或团队资料维护，找到目标记录。','核对原资料与当前展示内容，补全必要信息或按依据修订。','保存与审核按原页状态办理；保存草稿不等于立即替换已公开内容。','原提交结果不确定时先核对结果；遇到版本变化，保留输入并对照最新已保存内容。']},
  {title:'不能替代的依据',paragraphs:['目录介绍、机构关系和研究成果需要可核对来源。没有依据的姓名、职务、位置或成果不补造；审核与历史记录按原流程保留。']}
 ],action:{label:'打开管理与治理',href:'/pages/g02/'}},
 {id:'planned-guidance',category:'功能规划',status:'planned',audience:'希望获得专家指导及学习资料的用户',title:'专家答疑与学习资料的后续方向',summary:'专家指导记录、经典资料及课程内容仍在后续完善范围。',keywords:['专家答疑','指导记录','咨询','经典','课程','学习','规划'],sections:[
  {title:'当前可以使用',paragraphs:['可以浏览已收录的团队与研究者资料，查阅获准展示的文献和指南，关注已发布的学术活动。']},
  {title:'尚未开放',paragraphs:['面向专家的问题提交、答疑记录，以及更系统的经典资料和课程组织属于后续完善方向。当前不提供统一的专家咨询或课程学习办理入口。开放范围明确后，再补充相应使用指引。']}
 ]},
 {id:'planned-resources',category:'功能规划',status:'planned',audience:'关注领域资源关联与日程的用户',title:'资源关联、日历与提醒的后续方向',summary:'当前先用团队地图、工作台待办与课题安排，更多关联和日程能力后续完善。',keywords:['地图','学者','医院','专科','课题地图','日历','日程','自动提醒','规划'],sections:[
  {title:'当前可以使用',paragraphs:['团队地图用于查看当前收录的团队分布。工作台待办、任务日期和访视安排用于继续手头的研究。']},
  {title:'后续完善范围',paragraphs:['跨学者、医院专科、课题与临床研究的更完整关联，以及独立日历、自动到期提醒等属于后续完善方向。当前不要把团队地图当作全部资源地图，也不要将一条提醒记录理解为已自动送达。']}
 ]},
 {id:'planned-quality',category:'功能规划',status:'planned',audience:'关注课题质量管理的用户',title:'增强质量管理的后续方向',summary:'现有访视核对可以使用，更完整的质量统计、SDV与趋势管理尚未开放。',keywords:['质量统计','SDV','批量','分派','趋势','质量报告','质量AI','规划'],sections:[
  {title:'当前可以使用',paragraphs:['可按当前课题流程核对表单、处理需关注项、集中审阅并确认访视完成要求。']},
  {title:'尚未开放',paragraphs:['通用质量统计、SDV、批量问题分派、趋势及质量专用报告等增强能力属于后续完善方向。当前流程中的基础检查，不代表这些能力已经全部具备。开放后将补充具体操作和适用条件。']}
 ]}
];

export function helpSearchText(article){
 return [article.title,article.summary,article.category,HELP_STATUS[article.status],...article.keywords,...article.sections.flatMap(section=>[section.title,...(section.paragraphs??[]),...(section.steps??[])])].join(' ').toLowerCase();
}
export function searchHelpArticles(query='',category='全部'){
 const terms=String(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
 return HELP_ARTICLES.filter(article=>(category==='全部'||article.category===category)&&terms.every(term=>helpSearchText(article).includes(term)));
}
export function getHelpArticle(id){return HELP_ARTICLES.find(article=>article.id===id);}

// Agent replies carry only a route key. Never render a URL from the question or answer.
const guideActions = [
 {label:'打开用户与权限',href:'/pages/g03/'},
 {label:'打开审核待办',href:'/pages/g01/?reviewTab=pending'},
 {label:'打开 AI 用量与对账',href:'/pages/g02/?view=token-reconciliation'},
 ...HELP_ARTICLES.map(a=>a.action).filter(Boolean),
];
export function guideLinks({help,entry,stage}){
 const article=getHelpArticle(help);
 if(stage&&verifiedStageLink(stage.href,stage.studyId))
  return [{label:stage.label,href:stage.href},...(article?[{label:'查看帮助 · '+article.title,href:'/pages/p009/?article='+article.id}]:[])];
 const action=guideActions.find(item=>item.href===entry);
 return [
  ...(article && article.status!=='planned' && action?[action]:[]),
  article?{label:'查看帮助 · '+article.title,href:'/pages/p009/?article='+article.id}
         :{label:'打开帮助中心',href:'/pages/p008/'},
 ];
}
