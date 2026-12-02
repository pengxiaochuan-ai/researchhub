# OpenCode 2.4.3升级与本机真实验收

## 2026-12-02 生产已发布，线上业务回答待用户验收

本轮单篇文献解读已于 **2026-12-02 15:05（Asia/Shanghai）**完成前后端成对发布与成功指针确认。源码 `13aa5bb767dadd5d96b5cf3b2ebc270fe27a2161`，版本 `hub-runtime-13aa5bb7-46828484939001`。包含OpenCode 2.4.3、v11来源核对/部分交付与只读阅读投影；保持原布局、来源和科学数值规则。

生产只读核对：独立researchhub库、standard执行配置、OpenCode 2.4.3二进制完整性、现有管理员的医学文献解读Skill装配/审核/来源hash均通过。不是九项Skill全部装配或全体账号/配额/模型准入证明。未补权、未自动安装其他Skill、未新增真实模型请求或费用。

生产Playwright公开冒烟、截图和录屏通过；登录页/领域页/公开目录一致性及无效注册/找回链接等9项检查无页面异常。原生Chrome复查登录与H01显示正常。生产登录会话已过期，因此未登录回看受保护历史，也未发起线上新DeepSeek问题；不能以这些检查代替生产回答专业验收。历史回答不重写，需登录后主动新发问题体验新规则。

发布记录：[GHA 46828484939](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/46828484939)，[只读装配核对](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/46829994561)。旧服务和历史任务保持，无数据库迁移。精确回退基线与证据见下方发布记录。

### 先前实施与验证记录（历史保留）


2026-12-01（Asia/Shanghai）。用户明确要求“直接升级opencode版本依赖，再检查是否可以解决”。仅Hub自有依赖与必要适配，原19501/19502环境，专用合成库；未触及旧服务、旧源码或真实发布。

## 结论与四层状态

| 层级 | 实证与限制 |
| --- | --- |
| 代码实现 | 固定官方稳定`@opencode/cli` 2.4.3，V2原生配置与受限客户端；来源/数值/权限/计费不放松 |
| 目标启用 | 本机日常环境已重载；二进制SHA256及子进程`/api/info`版本、PID、工作目录核验。生产未升级 |
| 实际执行 | 新任务`cmx4p7o0w0005lui93tuvhi0l`真实完成，回执版本2.4.3，DeepSeek V4Pro 1请求、usedMock=false，9466 Token，原生预留settled |
| 业务结果 | 10段7938字符选段对应的中文结果解释有条件通过独立专业复核；仍有摘要/正文方案差异提示P2，用户未签收。不是完整全文审阅，也不代表所有Skill自动调用能力已验收 |

此前1.18.27、1.19.6在14秒延迟免费Provider出现高CPU/超时，pure一次成功后重复失败。升级2.4.3后同型14秒两轮、30秒延迟以及一次真实请求均通过，说明本轮故障已无法在这些验证中复现；不能外推为永久稳定或正式环境已修复。

## 准确实施范围

- `deploy/opencode-runtime.json`固定Darwin arm64和Linux x64 baseline的官方npm归档URL、SHA512、二进制SHA256。新版发行包为`@opencode/cli`，不是旧`opencode-ai`渠道。
- 安装器校验来源、大小、目录清单、包名、版本与二进制；不覆盖现有安装。仅精确更新release-policy内这两个升级文件的hash，其他私有core摘要和守门保持。
- 新`opencode-v2-client.mjs`使用V2 `/api`、每次独立进程的临时Basic认证、归属会话集合、单次prompt和真实持久化最终助手消息，不重复提交不确定请求；仅允许声明工具。
- 配置切换原生`providers/agents/permissions`，独立XDG目录；实际Provider密钥不进入OpenCode子进程，子进程仅获本次受控loopback能力。旧V1纯模式参数移除。
- 就绪不仅检查端口：校验实际版本和PID、工作目录，再等待`qiyan`装配完成，避免V2端口先就绪却使用默认Agent的竞态。
- 共同综合与smart-search使用Hub固定二进制和自有客户端，不再引用旧系统绝对路径。原来源、科学数值、人工治理、取消、已知用量和最终授权不变。
- 页面布局未改；真实任务经原AI01输入提交一次，刷新与来源定位只读回看。

## 验证及证据

证据目录：[opencode-v2-upgrade-20261201](evidence/opencode-v2-upgrade-20261201)。所有延迟测试为本机假Provider、无付费请求，不冒称真实模型结果。

| 检查 | 结果／证据 |
| --- | --- |
| 14秒延迟，实际2.4.3 | 两轮各2项通过，约15.18/15.21秒；ready-fixed-delayed.log、v2-delayed-repeat-2.log |
| 30秒延迟，实际2.4.3 | 30.883秒，单次假Provider，峰值子进程RSS713856KiB；delay-30-result.json |
| 安装、客户端、隔离、取消、失败、共同综合、smart-search | 24项通过；v2-common-regression.log。错误案例仅1次受控Provider，不自动增加真实费用 |
| 原生MCP、独立认证、版本/PID、双进程/工作目录 | 3项通过；v2-runtime-integration-green.log。首次测试误按V1对象读取MCP状态导致失败，按V2官方数组状态契约修正；原失败日志保留 |
| 打包及依赖闭包 | 6项通过；package-closure.log |
| 文章响应、历史回放、PG及UI状态契约 | 107项通过；article-contracts.log |
| 其他调用分支 | 22通过、1项旧视频PG夹具拒绝；six-branches-regression.log。只读核实owner/admin原临时许可均于2026-11-24 01:05:41.010Z过期，未续权、未改夹具；video-grants-readonly.json |
| 构建 | 5.52秒通过；build.log，既有大于500kB告警保留 |

当前构建与针对性门禁通过，不称全仓测试全绿。Linux归档与二进制完整性已核验，安装器双平台契约通过；未执行Linux原生运行或云端发布验证。

## 总评后最小修补与复验

独立技术总评确认1项P1：并发send在权限PATCH等待期间可越过sent检查，导致同一会话双派发。新增并发RED测试实际2次Prompt；占用移到首个await前后，GREEN为1成功＋1拒绝、1次Prompt。独立复验一致，指定升级范围无遗留已确认技术阻断。日志concurrent-red.log／concurrent-green.log（客户端＋真实隔离/MCP共6项）。

最后补丁已重载到原日常运行PID93726，19501–19507原服务全部就绪；浏览器再次刷新恢复同一已完成回答，无新模型请求。证据browser-final-reload-ax.txt／browser-final-reload.png。

最后补丁后再跑30秒实际OpenCode假Provider：30.915秒完成、单次请求、0付费、峰值RSS394112KiB，见delay-30-postreview-result.json。保留前一次30秒结果，不覆盖历史。Release Guard五项测试通过，所有当前精确源码hash匹配，未执行prepare/release或云端操作。

## 真实浏览器与费用

科研人员通过原AI01提交“解读下研究结果”一次，任务约10.95秒完成。真实回执固定文章PMC13456779.1、审核article:433、相同原文hash；已装配医学文献Skill的方法、问题和证据包均绑定执行回执。真实记录见`actual-article-task.json`。

浏览器实测：完成状态、四段中文解释、原文依据、刷新恢复原任务、展开10段证据、点击fragment-9定位正文偏移8991/长度981，再返回同一回答。旧两笔失败仍保留，返回时短暂恢复核对后正常显示已完成；未点击重试或再发模型请求。截图包括browser-answer-readable.png、browser-evidence.png、browser-source-location.png，状态文本browser-restored-ax.txt。Chrome扩展连接不可用后使用原生Chrome完成本次UI操作；不把截图称为Playwright录屏，既有前序自动化证据另存原目录。

本次请求8947输入＋519输出＝9466 Token，原生估算0.025766元，原生预留已settled；按当前公开最高输入9/输出27元每百万Token保守核算0.094536元。本轮累计6次实际请求（含2次已知用量的执行后失败），保守费用0.542070元／2元。6次自限已用完，不自动续额、充值或再试。账本仅追加，原5元及其他历史账本不变。

## 独立专业复核与剩余项

最新实际回答的PSQI方向、针刺＋耳穴＋电针排名、睡眠时长／潜伏期比较和主观睡眠质量排名，分别有fragment-8/9/10支持；已补“睡眠效率未显著差异”，没有解释为等效。直接/间接比较、排名不等于效应量或临床重要性，以及风险偏倚、人群与长期局限均有来源。AI建议明确标注推断，未生成新统计数值；未见P1事实错误。

P2仍未闭合：摘要fragment-1写针刺＋耳穴＋穴位埋线，正文fragment-9写针刺＋耳穴。中文解释本次按正文组合，但只泛泛建议核查成分，没有明确指出已存在的来源差异。后续应为新交付补具体差异提示，不修改已付历史回答、不自动追加付费试跑。

## 安装与回退边界

本机当前`.private/bin/opencode`为2.4.3，SHA256 `2e6df47d81d3e5783a4d559ae9d502efe6f62c0a29a9497daa931106366c10f8`。1.18.27备份在`.private/bin/opencode-1.18.27-20261201`，SHA256 `f35111b79296714194653fc8e74f28f6732589bacf0fbf59504c592ef6a727b6`；切换回执local-switch.json。全局OpenCode安装未变。

V2配置/API与V1不兼容，回退必须配对恢复Hub客户端、配置、pin与二进制，不能只换旧二进制。当前工作区未提交改动保留；未执行回退或声称已具备经过演练的完整配对发布包。生产发布前须构建精确配对产物、Linux真实运行检查及回退验证，交用户确认后才实际发布。

依据：[官方2.4.3发布](https://github.com/anomalyco/opencode/releases/tag/v2.4.3)、[V1迁移说明](https://opencode.ai/docs/migrate-v1/)、[V2 API](https://opencode.ai/docs/api)、[公开模型价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)。决策见[ADR-0017](../decisions/0017-opencode-v2-runtime.md)。
