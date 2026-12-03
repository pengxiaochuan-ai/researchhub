# 普通Hub问答OpenCode与单次预算 · 实施验证 · 2026-12-03

用户已批准[最小规格](../technical/hub-chat-opencode-2026-12-03.md)，沿用原会话`cmx7ghmiq0007o607snjro0s8`、原admin、纠正后的新问题，最多1新任务／1实际请求／0.50元，不自动重试或充值。原失败、原账本、角色／权限与页面不改。

## 当前免费验证

精确静态候选59项定向回归与构建通过；另有真实OpenCode免费进程3项／约15秒通过，合成PG原生入队及持久防重2条回滚断言通过。独立只读复核31项无阻断，后加实际HTTP输入篡改／二次fetch／截断反例亦已通过。不是全仓测试或生产真实问答通过。

发布前独立只读探针47130713526发现当前生产已由另一轮更新到fa84af6955e65c7827e71f2abb82d1bdc8644937，pair `hub-runtime-fa84af69-47126991519001`，manifest `a32af1247be47d542635314d59a2a4b79fcd3c920cfec41587161606b5a4a210`。因此旧候选f31ac505不发布：先在私有索引合并已上线导航成果与main的既有检索发布文档，基线548ce511；与fa84相比server/src/pages/deploy/scripts完全不变。再叠加本轮17文件，64项定向回归（含导航门禁）及构建通过，不覆盖在途并行成果。

同一探针核对当前有效科研Agent模型：配置v2、deepseek-v4-pro、maxTokens1536、fallback0、standard及模型启用；只输出凭证是否存在，未读出或更改凭证。原会话当前仍只有原历史失败任务，未发生本轮新付费任务。API3GiB、核心2826fd、OOM0／重启0保持。准确回退使用上述最新完整pair，而非更旧6d版本。

预算／执行适配先有RED，再实现；任务与实际HTTP各有同步防重，最终核对OpenCode persisted-final及Provider已知用量。来源／claim／权限重验仍在，失败不直连降级。普通Hub默认启用固定证据OpenCode综合；不是全部Skill自动装配或自主联网流程。

已通过定向单元回归、真实OpenCode免费合成Provider／persisted-final，以及专用合成PG回滚：原native enqueue同事务封预算；同键不能改大、改小或移除；原生持久attempt阻断第二次派发；新会话／任务／临时预留全部回滚，0提交写入／模型调用。首次PG夹具复用了旧全局contextKey，触发原会话唯一约束后全事务回滚；改用新具名conversation后通过，未修改旧会话或唯一约束。

既有chat-controller测试Mock缺少当前projectHub投影，基线独立复现失败后仅补齐测试替身，没改业务投影。静态归档首次找不到`.private/core`不作产品故障，提供同一封存依赖路径后重验；工作区已有3项chat差异及chat-status改动不进入本候选。

本轮已重新打开[官方中文价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)，按v4-pro最高未命中输入9／输出27元每百万Token核算；缓存／非高峰节省不用于放宽上限。本轮有限快照在2026-12-04T13:00Z过期；过期仅阻断显式maxCostMicroCny，不把验收预算当作全部用户长期额度。保守输入Token上界为实际两条messages的UTF8 JSON字节×2＋4096，价格上界与输出上限在发送前核对并记录；尚无新增真实模型任务／请求。

当前适配明确要求deepseek-v4-pro；其他模型不能套用此固定身份或冒称执行成功。原正常模型配置及原生Token额度不改，目标有效路由仍需生产只读核对。

## 发布／真实复验门槛

精确候选与独立复核通过后，用既有成对发布流程，不新增云资源、DB迁移、权限或核心版本。先免费核对实际源码、配置和当前来源；随后通过原页面发送唯一纠正新问题，并在该次请求带500000微元可选上限。真实Provider只有一次、无fallback；本机私有执行意向防止脚本二次提交，重连仅GET原状态。

成功须同时保留：新job/assistant、实际OpenCode版本/session/persisted-final/providerCalls、真实用量和持久attempt、费用上界、当前固定来源、浏览器截图录屏及引用回看。逐项核科研可用性，不能把Mock全绿、OpenCode启动、单次DeepSeekHTTP200或来源6条当作全部能力交付。失败或未知用量即停，不自动新增任务或进行未获批的对账。

证据暂存`.tmp/hub-chat-opencode-20261203/`，不入库Cookie、凭证、受保护完整响应或科学原文。最终发布与真实业务结果随后在本页追加，不代签用户专业验收。
