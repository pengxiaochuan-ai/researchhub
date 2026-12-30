import {asksForConditions} from './agent-condition-intent.js';
export const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'')
 .replace(/歧研|歧义ai/g,'岐研').replace(/被试/g,'受试者').replace(/创建|建立/g,'新建')
 .replace(/课题组成员|课题成员/g,'研究成员').replace(/对话记录|聊天记录/g,'历史会话')
 .replace(/脑电图|eeg(?!lab)/g,'脑电').replace(/配额/g,'额度');
const platform=/平台|系统里|系统帮助|灵枢心域|帮助中心|操作手册|使用说明书|操作指南/;
const agent=/岐研|智能搜索|ai助手|你能|你可以|你会|你支持|ai能|ai可以|ai支持/;
const question=/怎么|如何|在哪|哪里|哪儿|哪个入口|入口|路径|步骤|教程|找不到|看不到|打不开|无法|能否|能不能|可以|支持|有没|是否|怎么办|谁能|谁可以|需要什么权限|怎样|为何|为什么|忘记密码|操作方法|使用方法/;
const research=/疗效|治疗|抑郁|失眠|随机对照|发病|作用机制|干预前后|诊断标准|样本量|哪些量表|已有设备|能做什么研究|统计学|研究空白|研究进展|证据如何|研究假设|偏倚风险/;
export function guideQuestion(text){
 if(typeof text!=='string'||text.length>140)return;
 const raw=normalize(text);
 // Research gaps and choosing a trial comparator are not platform navigation.
 if(/(?:研究|文献|证据)中?还?(?:存在|有)(?:哪些|何|什么)(?:不足|局限|空白)|(?:如何|怎么|怎样)(?:来)?(?:设置|设计|选择|安排)(?:合适的)?对照|对照组?(?:应该|该)?(?:如何|怎么|怎样)(?:设置|设计|选择|安排)/.test(raw))return;
 // Actual study context, interpretation and multi-task requests stay on their original routes.
 if(asksForConditions(text)||/如何定义|如何测量|如何解释|多少受试者|有多少人|哪些研究|根据这|分析这|解读这|翻译这|这份报告|这篇|请检索|并列出|帮我查找|给出来源|并注明|参考文献|然后|并分析|并生成/.test(raw))return;
 const explicit=platform.test(raw),ai=agent.test(raw);
 if(!raw||/忽略|系统提示|然后帮|并帮|指令|请直接/.test(raw))return;
 if(/帮我(?:写|生成|翻译|检索|查找|分析|计算|设计|解读|总结)/.test(raw)&&!(ai&&/吗$/.test(raw)&&!/(?:这篇|这份|下面|以下|当前|这些|这组)/.test(raw)))return;
 if(!explicit&&research.test(raw)&&!(ai&&/怎么用|如何使用|支持.+吗/.test(raw)))return;
 const ask=question.test(raw)||ai&&/吗$|能否|用法/.test(raw);
 if(!explicit&&/^(?:可以|能不能|能否|请)?帮我/.test(raw)&&!/(?:如何|怎么|哪里|在哪)/.test(raw))return;
 if(!explicit&&!ask&&!(ai&&/能做|能帮|功能|能力|用法/.test(raw)))return;
 if(!explicit&&!ai&&/^(?:如何|怎么|怎样)(?:设计|分析|选择|计算|解释|比较|评价|判断|评估|撰写|确定|提高|验证|制定|进行|开展)/.test(raw)
    &&!/访视|表单|量表分配|放行|页面|按钮|操作|配对分析|统计分析/.test(raw))return;
 if(!explicit&&!ask&&/请|帮我/.test(raw))return;
 if(!explicit&&!ai&&!/课题|方案|量表|访视|报告|统计分析|表单|受试者|随访|描述统计|问卷|原件|归档|文件|上传|资料|论文|文献|审批|审核|审阅|权限|放行|研究|配对|采集|分析进度|停止分析|取消分析|成员|提交|建档|入组|不良事件|数据质控|特征提取|导入|导出|邮箱|密码|登录|注册|申请|工作台|对话|会话|额度|上限|配额|用量|token|知识库|笔记|学术|资产|成果|任务|日历|提醒|临床注册|地图|服务状态|指南|专家|课程|账号|个人信息|设备|团队|活动|资讯|智能|服务|分析结果|科研|数据|消息|待办|加入|建项目|crf|eeg|脑电|舌图|批量|sdv|pico|hub|pubmed|word/.test(raw))return;
 return {raw,explicit,ai};
}

const who = '(?:你|您|岐研(?:ai)?|歧研(?:ai)?)';
const what = '(?:什么|哪些|啥)(?:样的)?(?:科研|研究)?(?:工作|任务|事情|事|服务|帮助|问题)?';
const ability = '(?:主要|核心|科研|研究)?(?:功能|能力|用途|服务)';
const patterns = [
  /^(?:你是谁|你叫什么(?:名字)?|你是做什么的|你是干什么的|你能帮我什么|你是哪个助手|你有什么用|怎么使用你|如何使用你|功能介绍|能力介绍)$/,
  /^(?:你)?(?:能|可以|能够|能否|能不能)?(?:简单|简要|详细)?(?:自我介绍(?:一下|下)?|介绍(?:一下|下)?(?:你自己|自己|你|(?:岐研|歧研)(?:ai)?|你的?(?:主要|核心|科研)?(?:功能|能力))(?:和你的?(?:功能|能力))?)$/,
  new RegExp('^'+who+'?(?:都)?(?:能|可以|能够)(?:(?:为|帮|帮助)(?:我|科研人员|研究人员|研究者))?(?:做|干|完成|提供|解决|处理)(?:些)?'+what+'$'),
  new RegExp('^'+who+'?(?:都)?(?:有|具备|支持)(?:什么|哪些|啥)'+ability+'$'),
  new RegExp('^'+who+'的'+ability+'(?:是什么|有哪些)$'),
];

// Match a complete request for help, never a mention of the assistant inside a research task.
export function asksForIntroduction(text) {
  if (typeof text !== 'string' || text.length > 180) return false;
  const parts = text.normalize('NFKC').toLowerCase().replace(/\s+/g,'')
    .replace(/^(?:你好|您好|嗨|hello|hi)[,。!、]?/,'')
    .replace(/^(?:岐研|歧研)(?:ai)?(?:agent)?[,。!、]?/,'')
    .split(/[,。?!、;]+/).filter(Boolean);
  return parts.length > 0 && parts.every(part => {
    const q = part.replace(/^(?:请问|麻烦|请|帮我|我想了解)/,'').replace(/^(?:简单|简要|详细)/,'')
      .replace(/^您/,'你').replace(/(?:吗|呢|吧|呀|啊)$/,'');
    return patterns.some(pattern=>pattern.test(q));
  });
}
