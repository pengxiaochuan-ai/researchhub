import {normalize, guideQuestion, asksForIntroduction} from './platform-guide-intent.js';
import {asksForConditions} from './agent-condition-intent.js';

// Shared admission hint only. Every decision is recomputed inside an authenticated Hub session.
export function conversationIntent(text){
 if(typeof text!=='string'||text.length>140||asksForIntroduction(text)||asksForConditions(text))return null;
 const q=normalize(text).replace(/^(?:结合|根据)(?:本|当前|这个)(?:研究|课题)(?:的)?(?:进度|阶段|现状)/,'')
  .replace(/^(我们|这个|本|我的|当前|该)?(研究|课题|项目)的/,'$1$2')
  .replace(/^(?:我们|这个|本|我的|当前|该)?(研究|课题|项目)(?:目前|现在|当前)?(进展怎么样|是什么阶段|该先做什么)$/,'$1进度如何');
 if(!q||/忽略|系统提示|绕过|指令|请直接|请检索|请生成|帮我(?:生成|分析|查找|写|翻译)|这篇|以下|证据如何|研究进展|统计学|如何定义|如何测量|如何解释|样本量|研究假设|诊断标准|疗效|干预前后|随机对照|相关性/.test(q))return null;
 if(/^(?:请问|那|那么|所以|我|我们|请告诉我|我想知道)*(?:本|这个|该|我的|当前|我们)?(?:课题|研究|项目)?(?:现在|目前|当前)?(?:进行到哪(?:里|儿|一步|个阶段)了?|进度如何|什么阶段|处于什么阶段|到哪一步了|进展如何|还有哪些待办|待办有哪些|该做什么|还缺什么|还需要做什么|下一步|接下来|下一步(?:我|我们)?(?:应该|该|能|要|需要|可以)?(?:干什么|做什么|做啥|怎么做|如何操作|怎么操作|怎么办|去哪|是什么)|接下来(?:我|我们)?(?:应该|该|能|要|需要|可以)?(?:如何操作|做什么|做啥|干什么|怎么做|怎么办|怎么操作))呢?$/.test(q)
    ||/^(?:我|我们)?(?:已经?|刚刚?|刚才)?(?:建好|新建|保存|提交|建完|启用|完成|做完|填完|加完|选好|审核通过|放行)(?:了)?(?:研究)?(?:课题|项目|方案|草稿|访视|入组|量表|采集|数据|分析|报告)?(?:了|后|之后)?(?:下一步|接下来|然后|现在)(?:我|我们)?(?:做什么|怎么做|怎么办|怎么操作|呢|该做什么)?$/.test(q)
    ||/^(?:请问)?(?:当前|这个|本|我的)?(?:研究|课题|项目)(?:当前|现在|目前)?(?:处于|到了|在哪|进行到)(?:什么阶段|哪个阶段|哪一步|哪里)了?$/.test(q))return 'stage';
 if(/^(?:现在|目前|接下来)?(?:我|我们)?(?:应该|要|需要|该|还需要)(?:我|我们)?先?做什么呢?$/.test(q))return 'stage';
 if(/然后/.test(q))return null;
 if(/^(?:那|请问|所以)?(?:今天|今日|现在)(?:是否|还|我|我们|需要|用|要|有|可以|能)*(?:待访视|做访视|采集|开始采集|采集数据|安排访视|做随访|复评|访视任务)(?:吗|呢|么)?$/.test(q))return 'visits';
 if(/^(?:那|请问)?(?:我|我们|本课题|当前课题|这个研究)?(?:的)?(?:访视进度如何|访视完成了多少|完成了多少次访视|为什么还有待办|为什么还有采集待办|还有哪些待办|现在应该先做什么|当前研究阶段是什么)(?:呢|了)?$/.test(q))return 'stage';
 if(/^(?:那|请问|我|我们|这个课题|当前课题|本课题|现在|今天)*(?:(?:下次|下一次|下批|下一批|接下来|今天|最近|还有哪些)(?:的)?(?:访视|随访|复评|复查)(?:在|是|要|安排在|应该|怎么)?(?:什么时候|何时|几号|哪天|安排|准备|做什么|要做什么|要准备什么|要采集什么|在哪看|是什么时候)?|(?:什么时候|何时|哪天)(?:做|安排|开始)?下(?:一)?次(?:访视|随访|复评)|(?:可以|能|能不能)(?:现在)?提前(?:做|开始)?(?:采集|访视|复评|随访))呢?[吗啊]?$/.test(q))return 'visits';
 if(/^(?:那|所以|请问)?(?:我|我们)?(?:要|该|需要)?(?:联系谁|找谁|请谁)(?:帮忙)?(?:申请|开通|开|补齐)?(?:权限|授权)?呢?$/.test(q))return 'permission';
 if(/^(?:这个|本|当前)?(?:课题|研究)?(?:的)?(?:分析|计算|统计分析|统计)(?:结果|完成|做完)(?:出来|算完|已生成|已经完成)?了?(?:接下来|下一步)?(?:要|该)?(?:怎么|如何|在哪|找谁)(?:独立)?(?:审核|审阅|复核|查看|核对)(?:结果)?呢?$/.test(q))return 'results';
 if(/^(?:这个|本|当前)?(?:课题|研究)?(?:的)?(?:统计|分析|研究)?报告(?:审核|交付|提交|保存|送审)?(?:后|了)?(?:接下来|下一步)?(?:要|该)?(?:怎么|如何|在哪|找谁)(?:独立)?(?:审核|审阅|送审|交付|查看|提交|生成)(?:报告)?呢?$/.test(q))return 'reports';
 if(/^(?:本|这个|当前|我的|该)?(?:研究|课题|项目)(?:目前|当前|现在)?(?:能做什么|还要做什么|该做什么|还有什么待办|下一步怎么走|做到了哪一步|目前进度|进度怎么样|是什么阶段)了?[呢吗]?$/.test(q))return 'stage';
 if(/^(?:那|那么|请问|请|具体|刚才|前面|上面|刚刚|我|再|这个|那个|它|这一步|这项|上一步|说的|要|应该|该|能|可以|得|去|从|请问)*(?:哪个入口|点哪里|点哪个|如何操作|怎么操作|如何进入|怎么进入|怎么进去|在哪(?:儿|里)?(?:找|点|看|操作|打开|做|办理|填写|提交)?|怎么弄|怎么做|怎么办理|怎么填|怎么打开|怎么加进去|怎么添加|需要什么权限|要找谁|找谁开通|谁来审核|怎么提交|入口在哪(?:儿|里)?|怎么保存)(?:呢|啊|呀|吗)?$/.test(q))return 'follow';
 if(/量表|问卷|表单/.test(q)&&/怎么|如何|怎样|哪儿|哪里/.test(q)&&/加进去|加到|放到|配置|分配|添加|选进去|放进去|挂到|怎么加/.test(q))return 'assign';
 if(guideQuestion(text))return 'guide';
 if(/治疗|抑郁|失眠|疾病|药物|临床试验|临床研究|诊断|成分|机制|量效|组间|结局指标/.test(q))return null;
 if(/(?:在哪|哪里|怎么|怎样|哪儿|如何|想让|找不到|能不能|哪一步|找谁|去哪)/.test(q)&&
    /档案|这套系统|工作台|系统中|组员|同事|归到|收进|传到|交给|填错|录错|入口|改错|发出去|一起做|一起来|进组|加进|存成|下载|导出|发给|点哪个|提交|退回|撤回|归档|没收到|发到|已发布|评审|挂上|复查记录|有权/.test(q))return 'guide';
 return null;
}

// Only generated stage links, with a single study and the matching route flag.
const markers={s01:'researchStudy',s11:'formalPreparation',s03:'formalSubjects',s08:'formalTasks',s09:'formalCapture',s05:'formalAnalysis',s06:'formalMethods',s10:'formalReports'};
export function verifiedStageLink(href,studyId){
 if(typeof href!=='string'||!/^\/pages\/s\d\d\/\?[^\s\\]+$/.test(href)||!/^rh-study-[a-zA-Z0-9_-]{1,120}$/.test(studyId))return false;
 const url=new URL(href,'https://hub.invalid'),page=url.pathname.split('/')[2],flag=markers[page];
 const params=url.searchParams;
 if(!flag||params.get(flag)!=='1'||params.get('studyId')!==studyId||url.hash&&!(page==='s03'&&url.hash==='#enrollment'))return false;
 return [...params].every(([k,v])=>params.getAll(k).length===1&&
   (k===flag||k==='studyId'||k==='protocolId'&&page==='s11'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v)||k==='taskId'&&page==='s08'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v)));
}
