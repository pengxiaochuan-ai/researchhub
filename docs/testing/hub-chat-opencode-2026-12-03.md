# 普通Hub问答OpenCode与单次预算 · 实施验证 · 2026-12-03

## 2026-12-04 · 已发布，唯一真实问答及来源回看完成

实现候选0dd99a6a保留原fa84导航成果。重试发布47151929235实际使用1f7c4b42a3b262b64ffdc3108fb2409cd3c86b1c（其父0dd，仅另一轮导航文档／证据补充）；server/src/pages/deploy/scripts/.github/integrations/skill/package/Dockerfile与0dd无运行差异，保留等价证明。成对apply、公开浏览器、finalize及整次success。正式pair `hub-runtime-1f7c4b42-47151929235001`，manifest `0c8f2f8923b9fcebf947262cf008967dd671a3af01255702dd8bbe2dde3572ff`；实际后端1f7，前端复用fa84，核心2826fd、API3GiB/OOM0/重启0保持，databaseChanged=false。此前首轮上传50分钟取消没有切版，历史完整保留。

原账号／原会话通过原页面只提交一次纠正的新问题。新job `cmx7sht5s0003p807js2q4ce6` completed；1次页面POST、1次Provider请求，真实OpenCode2.4.3／persisted-final，session `ses_dc3308e1bffeB7uiNWbVXh7k8L`，固定输入hash与最终响应hash已封存。Hub当前资料检索工具真实执行，6条固定来源均current，逐条来源GET200；点击首篇E02看到对应题名／摘要，再返回及刷新原会话仍可读。原错字与原失败job未改写，两个任务一failed一completed。未改变布局、角色、权限、配额、原数据或旧服务，未再次调用模型。

实际用量2373输入＋955输出＝3328 Tokens；原生usage_record callCount1／usedMock=false，持久attempt为started→completed(HTTP200)→sealed各1条，同一预留status=settled、actualTokens3328，无本轮未知用量或待对账预留。未执行手工结算、充值或额度变更。旧usage_record.runtime仍为外层`kb-agent`，真正内层执行证明是assistant.provenance.hubOpenCode，不用外层标签否定或冒充实际链路。

费用必须分开：派发前保守上界235044微元（0.235044元）；按返回真实Token和本轮已核最高单价重新计算的上界47142微元（0.047142元），均低于500000微元授权。旧原生costEstimate=0.012087来自原估价表，不能当作Provider实际人民币扣费；本轮不扩为历史计价表迁移或独立账单查询。预算槽位已用1任务／1请求，不重置，不自动追加。

## 事实与专业核对

独立只读复核确认：6来源的规范版本／审核版本／AI版本／片段hash与模型前输入全字段deep equal，每段SHA256一致；86例、4周、随机数字表法及ChiCTR2400081227均在[1]原摘要，6 DOI逐项与来源元数据一致，未发现P1编造或错引。

可限定评价为“已获准资料的可追溯初步梳理可用”，不代签完整研究设计能力或用户专业验收。仍有P2质量限制：6条选段不能推断全领域“常见”频率；随机对照与古籍／经验／机制／综述的分类层级混合；机制摘要不足以确认理论与实验设计；缺少设计适用条件及偏倚比较；注册号来自论文摘要，尚未独立核对注册库，回答末尾通用登记提醒可能让人误当仅注册记录。保留原回答，不改写既有助手消息，不用追加模型调用掩盖这些局限。

四层准确状态：代码验证通过；生产启用通过；指定真实OpenCode／DeepSeek执行与引用回看通过；事实核对通过、完整设计建议与正式Skill装配未完成，用户最终专业验收待本人确认。下一步优先为研究设计Skill的正式路由、分类及适用条件／偏倚比较与方法学来源补齐，不扩大共享底座。

证据：`docs/testing/evidence/hub-chat-opencode-20261204/`包含准确发布、只读元数据、脱敏用量及回答PNG；含原摘要的详情截图和完整WebM在忽略目录`.tmp/hub-chat-opencode-20261203/browser/`本机留存，未另公开科学原文。敏感配置／Cookie／完整受保护响应不入Git/Notion。执行检查47153812971，用量只读47158424902。下方实施／未完成条目为此前历史，以本节为准。

用户已批准[最小规格](../technical/hub-chat-opencode-2026-12-03.md)，沿用原会话`cmx7ghmiq0007o607snjro0s8`、原admin、纠正后的新问题，最多1新任务／1实际请求／0.50元，不自动重试或充值。原失败、原账本、角色／权限与页面不改。

## 当前免费验证

精确静态候选59项定向回归与构建通过；另有真实OpenCode免费进程3项／约15秒通过，合成PG原生入队及持久防重2条回滚断言通过。独立只读复核31项无阻断，后加实际HTTP输入篡改／二次fetch／截断反例亦已通过。不是全仓测试或生产真实问答通过。

发布前独立只读探针47130713526发现当前生产已由另一轮更新到fa84af6955e65c7827e71f2abb82d1bdc8644937，pair `hub-runtime-fa84af69-47126991519001`，manifest `a32af1247be47d542635314d59a2a4b79fcd3c920cfec41587161606b5a4a210`。因此旧候选f31ac505不发布：先在私有索引合并已上线导航成果与main的既有检索发布文档，基线548ce511；与fa84相比server/src/pages/deploy/scripts完全不变。再叠加本轮17文件，64项定向回归（含导航门禁）及构建通过，不覆盖在途并行成果。

同一探针核对当前有效科研Agent模型：配置v2、deepseek-v4-pro、maxTokens1536、fallback0、standard及模型启用；只输出凭证是否存在，未读出或更改凭证。原会话当前仍只有原历史失败任务，未发生本轮新付费任务。API3GiB、核心2826fd、OOM0／重启0保持。准确回退使用上述最新完整pair，而非更旧6d版本。

## 2026-12-04 · 首次发布在上传前置阶段取消

准确候选0dd99a6a已快进main，run47138382732的Linux OpenCode免费门禁、3GiB合成父进程及制品封装通过；15:29UTC进入OSS upload后一直未完成，16:15UTC被50分钟job时限取消，apply／生产浏览器／finalize均未执行。本轮未上线该候选、未发送验收问题，不能把候选在main当作生产已启用。

保留失败和部分制品，不重置账本、额度或删除旧任务。先只读重核现网，再仅用新runner重试一次相同已批准发布；不改业务／发布配置、不自动重复AI请求。若再次失败，停止发布重试并交接准确阻断，不无限扩大底座或发布工具改造。本轮已批1任务／1请求／0.50元仍完全未使用。

预算／执行适配先有RED，再实现；任务与实际HTTP各有同步防重，最终核对OpenCode persisted-final及Provider已知用量。来源／claim／权限重验仍在，失败不直连降级。普通Hub默认启用固定证据OpenCode综合；不是全部Skill自动装配或自主联网流程。

已通过定向单元回归、真实OpenCode免费合成Provider／persisted-final，以及专用合成PG回滚：原native enqueue同事务封预算；同键不能改大、改小或移除；原生持久attempt阻断第二次派发；新会话／任务／临时预留全部回滚，0提交写入／模型调用。首次PG夹具复用了旧全局contextKey，触发原会话唯一约束后全事务回滚；改用新具名conversation后通过，未修改旧会话或唯一约束。

既有chat-controller测试Mock缺少当前projectHub投影，基线独立复现失败后仅补齐测试替身，没改业务投影。静态归档首次找不到`.private/core`不作产品故障，提供同一封存依赖路径后重验；工作区已有3项chat差异及chat-status改动不进入本候选。

本轮已重新打开[官方中文价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)，按v4-pro最高未命中输入9／输出27元每百万Token核算；缓存／非高峰节省不用于放宽上限。本轮有限快照在2026-12-04T13:00Z过期；过期仅阻断显式maxCostMicroCny，不把验收预算当作全部用户长期额度。保守输入Token上界为实际两条messages的UTF8 JSON字节×2＋4096，价格上界与输出上限在发送前核对并记录；尚无新增真实模型任务／请求。

当前适配明确要求deepseek-v4-pro；其他模型不能套用此固定身份或冒称执行成功。原正常模型配置及原生Token额度不改，目标有效路由仍需生产只读核对。

## 发布／真实复验门槛

精确候选与独立复核通过后，用既有成对发布流程，不新增云资源、DB迁移、权限或核心版本。先免费核对实际源码、配置和当前来源；随后通过原页面发送唯一纠正新问题，并在该次请求带500000微元可选上限。真实Provider只有一次、无fallback；本机私有执行意向防止脚本二次提交，重连仅GET原状态。

成功须同时保留：新job/assistant、实际OpenCode版本/session/persisted-final/providerCalls、真实用量和持久attempt、费用上界、当前固定来源、浏览器截图录屏及引用回看。逐项核科研可用性，不能把Mock全绿、OpenCode启动、单次DeepSeekHTTP200或来源6条当作全部能力交付。失败或未知用量即停，不自动新增任务或进行未获批的对账。

证据暂存`.tmp/hub-chat-opencode-20261203/`，不入库Cookie、凭证、受保护完整响应或科学原文。最终发布与真实业务结果随后在本页追加，不代签用户专业验收。
