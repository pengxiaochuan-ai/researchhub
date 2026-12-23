# 访视量表 · 真实浏览器与接口验证

## 2026-12-23 · 生产发布与复测

[生产发布任务 51341186546](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/51341186546) 已成功结束，前后端同源版本 aa275ba。北京时间 21:22:18–21:24:04 完成成套应用，无数据库迁移，随后通过公开页浏览器检查与发布确认，21:25:22 结束。[步骤和版本](evidence/visit-instruments-2026-12-23/production/release.json)

普通研究人员从[研究概览](evidence/visit-instruments-2026-12-23/production/entry.png)进入「准备研究」。[切换前](evidence/visit-instruments-2026-12-23/production/warm-before.png)已打开的页面[普通刷新](evidence/visit-instruments-2026-12-23/production/warm-after.png)后身份不变，研究配置脚本从 CUt159c- 切换为 BYa78VPy，搜索 GAD7 命中一个可选版本。

[可用性与超时观察](evidence/visit-instruments-2026-12-23/production/observations.log)。旧版额外的会话查询一次 30 秒超时，另一次进页等候“添加访视”超过 65 秒。重新打开后进入正常。跨版本浏览器记录中两次配置读取被浏览器取消，后续查询成功。切换前后共做 [31 轮登录和匿名抽查](evidence/visit-instruments-2026-12-23/production/continuity.jsonl)，59/62 符合预期，切换前 2 次、切换后 1 次连接断开。按采样记录时间，应用步骤内 13 轮均得到登录 200 和匿名 401。发布后首次研究人员独立登录请求 45 秒超时，随后直接连接时研究方案文档加载超时，恢复默认网络重新进入成功。未观测到 502 或 503，不能据此推断网络全程无中断或确认超时原因。

| 生产身份 | 原有方案 / 固定表单 | 选入并试填 | 记录 |
|---|---|---|---|
| 普通研究人员 | 1 / 1，复查无变化 | 18 个版本、215 个输入值 | [录屏](evidence/visit-instruments-2026-12-23/production/owner-test-1798032461002.webm) · [选表](evidence/visit-instruments-2026-12-23/production/owner-selected.png) · [逐表结果](evidence/visit-instruments-2026-12-23/production/owner-after.json) |
| 租户管理员 | 1 / 1，复查无变化 | 18 个版本、215 个输入值 | [录屏](evidence/visit-instruments-2026-12-23/production/admin-test-1798032439287.webm) · [窄屏](evidence/visit-instruments-2026-12-23/production/admin-compact.png) · [逐表结果](evidence/visit-instruments-2026-12-23/production/admin-after.json) |

两种身份均为有配置权的合成账号。各选入 18 个版本并按输入控件逐项试填，字段、来源、版本、计分定义及渠道与本机构建一致。158 条检索目录同源，仅供查阅的项目未被列为可分配问卷。两个浏览器流程均核对同一访视互斥、双渠道限制与预览，720×480 主区域无横向溢出。比较试填前后的完整方案与固定表单，未出现研究写请求，未在生产提交答卷。未使用真实受试者资料，未做临床有效性或施测许可签认。

## 生产复测方法

用原有「生产合成验收 1222 · 方案与双访视采集」研究的两种现有身份，对比切换前后实际配置。在研究概览的「准备研究」核对刷新前后相同身份与资源版本。在研究方案的「配置研究方案」临时增加两个访视，将同一量表的登记版和计分版分开。逐版本比较字段、来源、版本、计分规则和渠道，再检查只读目录、试填值与已有方案、固定表单是否变化。试填不点击保存，不改执行中的版本。仅在本机合成研究中执行写入与回读。

## 追加验收范围

沿用五次访视的合成研究，补齐样本采集、中医证候基线及复评、HAMD-17/24、HAMA-14、PSQI、SF-12v2、PGIC、EQ-5D-5L 的逐表填写。后七项为原表结果登记。逐一检查提交前校验、确认、刷新回读及当前答卷修订，核对合成值并检查是否误计分。全部验证后发布配套前后端，并在生产核对运行版本与研究人员选表入口，不改正在执行的课题。

## 2026-12-23 · 补齐 10 个版本

21:12–21:13（北京时间）。19501 Chrome 在同一已启用合成研究的五次访视进入现场采集。每张表先触发一次无效输入，确认拦截且没有发出提交请求，再修正并通过确认框提交。共 10 次提交响应 200、页面异常 0。每次重新进入原访视，逐字段核对 125 个已填值和 14 个留空项。数据库只读核对答卷和修订内容、访视、方案版本及固定表单，均只有第 1 份修订。本次 10 份均按登记或记录处理，额外计算分均为空。与前 8 个版本合计 18/18 逐表完成填写及回看。

| 版本 | 首次校验拦截 | 修正后提交与回读 | 已填 / 核对字段 |
|---|---|---|---:|
| [样本采集](evidence/visit-instruments-2026-12-23/record/sample-collection-v1-read.png) | [未采集未注明原因](evidence/visit-instruments-2026-12-23/record/sample-collection-v1-invalid.png) | 血液 7.5 mL，粪便未采并登记原因 | 10 / 13 |
| [HAMD-24 逐项分登记](evidence/visit-instruments-2026-12-23/record/hamd24-record-v1-read.png) | [总分与逐项合计不一致](evidence/visit-instruments-2026-12-23/record/hamd24-record-v1-invalid.png) | 24 项均为 1，登记总分 24 | 25 / 26 |
| [中医证候基线](evidence/visit-instruments-2026-12-23/record/tcm-baseline-v1-read.png) | [判定主证未填名称](evidence/visit-instruments-2026-12-23/record/tcm-baseline-v1-invalid.png) | 21 项中有、无、未评分别保留，主证及舌脉可回看 | 31 / 33 |
| [HAMA-14 结果](evidence/visit-instruments-2026-12-23/record/hama14-record-v1-read.png) | [结果与原因均空](evidence/visit-instruments-2026-12-23/record/hama14-record-v1-invalid.png) | 14 分 | 1 / 2 |
| [PSQI 结果](evidence/visit-instruments-2026-12-23/record/psqi-record-v1-read.png) | [22 分越界](evidence/visit-instruments-2026-12-23/record/psqi-record-v1-invalid.png) | 7 分 | 1 / 2 |
| [SF-12v2 结果](evidence/visit-instruments-2026-12-23/record/sf12v2-record-v1-read.png) | [结果与原因均空](evidence/visit-instruments-2026-12-23/record/sf12v2-record-v1-invalid.png) | 心理健康综合评分 48.25 | 1 / 2 |
| [HAMD-17 逐项分登记](evidence/visit-instruments-2026-12-23/record/hamd17-record-v1-read.png) | [有总分但第 2 项空缺](evidence/visit-instruments-2026-12-23/record/hamd17-record-v1-invalid.png) | 17 项均为 1，登记总分 17 | 18 / 19 |
| [中医证候复评](evidence/visit-instruments-2026-12-23/record/tcm-recheck-v1-read.png) | [判定主证未填名称](evidence/visit-instruments-2026-12-23/record/tcm-recheck-v1-invalid.png) | 主证相同、基线主证及附注可回看 | 34 / 36 |
| [PGIC 结果](evidence/visit-instruments-2026-12-23/record/pgic-record-v1-read.png) | [缺选项原文](evidence/visit-instruments-2026-12-23/record/pgic-record-v1-invalid.png) | 3 级及合成选项原文 | 2 / 3 |
| [EQ-5D-5L 结果](evidence/visit-instruments-2026-12-23/record/eq5d5l-record-v1-read.png) | [缺价值集版本](evidence/visit-instruments-2026-12-23/record/eq5d5l-record-v1-invalid.png) | 0.812 和合成价值集 v1 | 2 / 3 |

[完整录屏](evidence/visit-instruments-2026-12-23/record/fill.webm) · [逐表核对日志](evidence/visit-instruments-2026-12-23/record/actual.log)。合成输入仅用于检查记录、校验和回看。定向回归重跑 204 项全部通过，前端重建成功，仍有构建分块大小提示。

生产发布前，研究人员和租户管理员分别读取同一正在执行的合成研究配置，已有 1 张固定表单、1 个执行中方案，内置候选和检索目录均为 0。发布后按相同对象复查，结果见上表。

## 2026-12-23 · 首轮 8 个版本核验

本机 19501 / 19502，合成资料，Chrome 与 PostgreSQL。

- 三个本地合成研究。普通研究人员在空白方案选两张表并保存，原请求重放后仍为 1 个方案、2 份固定表单版本、2 条固定审计。跨研究引用、伪造名称、同访视重复版本、评定表自填均被拒绝，拒绝后无新增记录。
- 管理与研究人员两个本机身份在两次及五次访视的合成方案走过独立审核、批准、启用与入组。五次合成时点为 0、7、28、56、140 天，用于覆盖跨访视选择，未替真实课题设定时点。包含 18 个内置版本和 1 张复用的个人表单。各访视要求数 7、3、4、3、3，个人表单使用两次。基线 6 张现场表自动分配，允许双渠道的 GAD-7 单独选自填。
- 现场实测 GAD-7 原始合计 9 分、CES-D 登记 0 分、耳部生命体征未自动加总、方格表 5 含不适用时未出总分。逐项录入 HAMD-17 第 16 项未评估保留原码且总分留缺，HAMA-14 全 1 分合计 14，CES-D 原始选项全 0 时四个反向项换算后合计 12。原表总分登记与逐项计分分别核对。
- 手机宽度 390 的 H5 实际提交 PHQ-9 和 GAD-7，回看分别为 9 分和 7 分，成功提示各一次。仅在本机合成发送回执，未发送邮件。实际服务端创建邀请、浏览器提交、研究端回读均使用原有流程。
- 执行准备五访视的校验来自组件录屏与转入契约。浏览器持久化、审核与采集验证使用正式配置入口。全部 18 个版本均验证选入、保存、刷新和启用。首轮已试填 8 个版本，余下 10 个的追加核对见上表。

## 环境及证据

前端固定 19501、后端 19502。前端 Vite 构建成功。本轮 204 项定向测试通过，未据此断言全仓测试通过。源资料取自本机 docs/study，3 份历史计分夹具从原工作区只读链接到当前工作树的忽略路径。回归发现项目路径含符号链接时旧模块名和实际解析路径不相等，已统一按实际解析路径加载，使研究计分与写入使用同一份规则。此改动不修改旧系统代码或全局模块。

- [研究人员直接选择](evidence/visit-instruments-2026-12-23/researcher/search.png)及[窄屏](evidence/visit-instruments-2026-12-23/researcher/compact.png)，720×480 主区域无横向溢出。[操作录屏](evidence/visit-instruments-2026-12-23/researcher/researcher.webm)
- [五访视选表与保存](evidence/visit-instruments-2026-12-23/visits/choose.webm)、[审核](evidence/visit-instruments-2026-12-23/workflow/04-review.png)、[启用](evidence/visit-instruments-2026-12-23/workflow/06-active.png)、[访视清单](evidence/visit-instruments-2026-12-23/visits/case-01-visits.png)
- [执行准备组件](evidence/visit-instruments-2026-12-23/preparation/visit-editor.png)、[第五次访视字段映射](evidence/visit-instruments-2026-12-23/preparation/mappings.png)
- [三份逐项表单录入及回看](evidence/visit-instruments-2026-12-23/ratings/fill.webm)、[CES-D 合计](evidence/visit-instruments-2026-12-23/ratings/cesd-items-v1-read.png)、[HAMD-17 未评估](evidence/visit-instruments-2026-12-23/ratings/hamd17-items-v1-read.png)
- [GAD-7 H5](evidence/visit-instruments-2026-12-23/phone/gad7-h5.webm)、[PHQ-9 H5](evidence/visit-instruments-2026-12-23/phone/phq9-h5.webm)
- [定向测试记录](evidence/visit-instruments-2026-12-23/tests.log)及[权限、冲突、重放检查](evidence/visit-instruments-2026-12-23/researcher/log)。首轮本机验证没有真实受试者、外部投递或生产变更。

## 可重复检查

需有项目已核验的私有核心及历史定版测试资料。定向命令如下。

```sh
NODE_PATH=$PWD/.private/core/node_modules node --test --test-concurrency=4 server/research-capture/{form-policy,form-core-adapter,fang-table5-policy,source-profiles,hamd17-simulation,hamd17-writer,visit-*}.test.mjs server/research-execution/{forms-mode,protocols,preparation-handoff,protocol-templates.behavior,protocol-templates,crf-materials,visit-*}.test.mjs src/preparation-handoff.test.mjs tests/{phq9-presentation,form-capture-mode-ui}.test.mjs server/research-studies/{agent-conditions,execution-candidates}.test.mjs scripts/research-execution-preparation-contract.test.mjs
```

在有配置权限的本机研究中，按[用户验证与操作手册](../product/用户验证与操作手册.md)选择未占用的量表并保存，核对研究配置和当前版本。已执行版本只能查阅，另开草稿再调整。业务验收前仍需确认研究所用中文版本、适用人群、临床使用许可和缺失处理。
