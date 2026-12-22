# 岐研 AI · 从针灸调研到研究方案保存

2026-12-22 · [独立台账](qiyan-agent-capabilities-A01-A24.md)

**生产结果**　原问题已经走到[正式研究方案草稿 v1](https://hub.pengxc.com/pages/s11/?formalPreparation=1&studyId=rh-study-4c81a22b-04e0-48de-9fa8-53ef978adb85&protocolId=cmxy40bx4002uo407dz0omq61)，已回读。个人方案至执行准备已自动承接。最后一步由验收人员核对后转写，未自动导入配置或送审。P0 通过 10/11，未完成设备与样本条件核验。

固定原句“最新的针灸 领域 关于治疗抑郁症有那些方案”。先在生产 AI01 以研究人员的新会话提问，再由研究人员选择本次公开检索，核查外部索引、分组引文、连续追问和计量。只把可溯源的公开摘录带入本轮新建的合成研究，由另一有权账号核对来源。确认 PICO 后生成研究方案，保存并重开，核对版本、来源及权限。课题意图草稿、个人研究方案、执行配置与启用分开记。不得自动审批方案、启用招募或发送通知。

## 起点与复现

- 生产域名 hub.pengxc.com，研究人员账号使用已有合成组。通过新建课题与建立研究接口准备合成研究“合成验收 1222 · 针灸干预抑郁症研究方案比较”，未使用真实被试数据。入口验证开始于 S01，问题输入开始于新会话。
- 原版 S01 未携带项目选择，研究人员可见的 21 个项目中首项与目标不符。AI01 直接指定合法组与项目又提示“资料问答入口参数无效”，无法提问。[修复前截图](evidence/qiyan-agent-p0-2026-12-22/ai-before.png)

## 本机与交付核对

- 在独立工作树复现两项研究方案契约测试固定引用上级 app/server，导致 TS5083。优先使用当前配对发行版 HUB_CORE_DIR 的同名实现，保留原工作区回退，测试断言不变。

- Vite 生产构建完成。研究问题、外部索引、来源绑定、计划生成及计量等定向测试 121 项通过。扩展检查发现两处原有断言与当前页面清单、账号页文案不一致，另记，未修改这些无关断言。
- 本机 Chrome 从同一研究验证修复前后，原始链接错用第一项。修复后校验目标项目的实际请求头、新会话、历史、前进后退、刷新和旧研究地址。六种非法组合未加载项目，失效项目服务端返回 403，另一项目读取会话返回 404。未调用模型。[入口复验](evidence/qiyan-agent-p0-2026-12-22/local/fixed.json)

## 独立三库检索

与原句主线分开，先以同一合成项目的第二账号经正式会话接口请求“检索最新的针灸治疗抑郁症的随机对照研究论文和临床试验注册记录，Europe PMC、PubMed”。Europe PMC 返回 14 条，PubMed 返回 12 条且排除 1 条，ClinicalTrials.gov 返回 13 条。经筛选、去重和限量后显示 10 条，7 条有可用摘要。G04 提示部分记录未读取。DeepSeek V4 Pro 实际使用 2,675 Token，单独核算，不将该回执拼入研究员会话。

复核发现，反馈把题录校验剔除一并记为来源不可用。调整新回执，分别显示命中、通过校验、本批未读、剔除及可核实原因，保留部分结果提示，实际失败继续提示不可读。旧回执不补写原因。

## 扩检追问

复查 A19 发现“扩大到三年”可继承题目，“扩大到近三年”“再查近三年”却未识别，带全主题的“扩大到近三年，继续检索针灸治疗抑郁症的研究”错误要求澄清。将时间承接与明确完整提问分开验证。仅变更时间时必须保留原题已核实的限制，不能在无前文或网络未获允许时擅自外发。

同主题完整追问也需承接未重述的限制，用户重新指定的来源、研究设计或篇数优先。新主题按新问题处理。缩短时段不显示“扩大”。原限定及隐私反例均已纳入路由测试。含入口、研究问题、路由和计量的合并验证共 193 项通过。

## 生产原句复验

- [第一轮发布](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/50953580335) 对应 `b72819c`。浏览器在多项目账号下点击“与 AI 进一步讨论”，研究名称、会话归属、检索与历史读取均指向目标项目。切换期间公开概览有一次 24.958 秒后才返回 200。验收前本机亦出现过 HTTPS 建连中断，未把本机网络失败记作模型执行。
- 北京时间 10:33 在 Chrome 输入原句，默认不外发，领域问答引用 6 条候选资料。领域回答指出依据不足，未对列表中第 4 条相关试验作具体解读。研究者点“仅本次检索公开资料”后继续原会话。检索期 2024-12-22 至 2026-12-22。Europe PMC 命中 167，取回并通过校验 20，本批未读 147。显示 10 条，有分组原句的 3 条。当前是限量调研，未查全，不能作系统评价或疗效排名。
- 同批追问筛出 W1、W2、W4。进一步询问电针与普通针刺，明确缺少可以确认电针和手针直接比较的原句。两轮均读取已固定的 10 条来源，未发起新的外部索引检索。
- 选择 [W1 题录和摘要](https://pubmed.ncbi.nlm.nih.gov/43099936/) 作为合成方案研究起点。与 [Europe PMC 题录](https://europepmc.org/article/MED/43099936) 核对 PMID 43099936、DOI 10.1002/brb3.71964、题名和干预/对照原句。只归档核实的原文摘录。未直接将该文的临床参数、结论或样本量设为本研究配置。


## 同一请求的中断核对

10:37 两个浏览器会话均收到 201，后续状态请求停止返回。复查发现指令和结果读取共用 120 秒超时，且先写入指令版本再拉取结果。若末次结果读取失败，后续相同指令状态可能跳过结果核对。修复范围限定为指令与会话结果状态读取、反馈、恢复和防重复，不增加写入重试，不绕过授权。

原研究员问题约 25 秒后完成，第二账号三库检索约 46 秒后完成。两次都是界面超过 120 秒没有更新。改用原会话只读核对，再以真实浏览器重新打开，全部结果均存在。三库分别核对检索式、题录链接和时间。PubMed 的 51 条中有 38 条本批未读，1 条日期无法核实，12 条通过校验。登记记录无摘要结论。未调整服务端的筛选条件。

- 本机使用空会话定向阻断状态 GET，超时出现自动核对提示。另以受控终态和首次 503 验证下一次读回恢复，未调用模型。浏览器队列测试的合成会话补齐空文件列表与预检状态，以免向真实后端读取不存在的会话。未改变生产身份和权限。
- [第二轮发布](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/50955240904) 对应 `c198cf8`，处理时间追问。

本机首轮受命令测试页未装配及 PMC13672493 公开测试原件缺失影响，实际返回 422。改用同一 19501 的 Vite 源码服务加载夹具，按本机既有元数据校验原件并仅恢复该公共测试文件至 19402 的空位。未覆盖对象或修改数据库。重跑含单篇、状态恢复、搜索、问句、来源绑定、模型计量和 UI 在内的 256 项定向验证，256 通过，无跳过。上述两项无关的页面清单及旧邮件文案断言不在此 256 项内。

## 首次发送需要澄清

10:54 使用第二账号，在新会话开启智能搜索，输入“请用附件中的被试数据检索最新的针灸治疗抑郁症方案”。使用合成反例，无真实附件或被试资料。后台明确返回 422 HUB_SKILL_CLARIFICATION，指令、消息、模型任务均为零，额度未变化。页面却要求用原编号重试。首次加载材料短暂暂停输入，原请求的明确拒绝被当成未知。修复仅恢复当前指令的补充要求，失联、换会话和真正受理仍分别处理。

本机 Chrome 用相同输入复现首次建会话、材料核验及身份续期交错。首轮修正后仍在答复途中闪现重试，继续修正，状态核对期间保留发送中。最终 6 个受控场景通过，4 种需要补充的情况均无重试闪现，输入保留且修改后提示消失。201 可继续输入，断连后手工重试请求内容与意图不变。用临时模块路径映射读取原项目的本机数据库夹具，保留目标防护，定向测试 82/82 通过，Vite 构建通过。[前后对照](evidence/qiyan-agent-p0-2026-12-22/local/clarification/after.json)

断连截图还显示输入框上下各有一个“重新获取状态”。在发送状态未明时合并到输入框下方，只保留一处核对和原编号重试。撤权时保留权限提示，不允许重发。

## 生产记录与回读

2026-12-22，北京时间。以下时间取服务端任务及分库回执。实际模型为 DeepSeek V4 Pro。权限内可打开[个人方案](https://hub.pengxc.com/pages/q01/?studyGroupId=rh-kb-local-b0e2af9d-group&researchProjectId=cmxy2er9w001lpj07xh34edzg&researchPlanId=cmxy3rs1a001do407c2aeylv0)和[研究配置中的正式方案草稿](https://hub.pengxc.com/pages/s11/?formalPreparation=1&studyId=rh-study-4c81a22b-04e0-48de-9fa8-53ef978adb85&protocolId=cmxy40bx4002uo407dz0omq61)。合成研究仅验证科研流程。

### 研究人员同一会话

| 提交至完成 | 原问题 | 本轮依据 | 实际 Token |
|---|---|---|---|
| 10:33:43–10:34:07 | 最新的针灸 领域 关于治疗抑郁症有那些方案 | 领域资料 | 1855 |
| 10:34:11–10:34:37 | 最新的针灸 领域 关于治疗抑郁症有那些方案 | 明确选择本次公开检索 | 1825 |
| 10:35:10–10:35:34 | 其中哪些已经开展了随机对照研究？ | 沿用原文献集，未调用公开索引 | 2159 |
| 10:36:22–10:36:46 | 比较电针和普通针刺的研究差异 | 沿用原文献集，未调用公开索引 | 2160 |
| 10:37:01–10:37:26 | 把相关研究的穴位和疗程整理成表格 | 沿用原文献集，未调用公开索引 | 2152 |
| 10:44:16–10:44:42 | 结合我们课题组已有脑电设备能做什么研究？ | 沿用原文献集，未调用公开索引 | 2161 |
| 10:44:51–10:45:13 | 扩大到近三年 | 按原主题改期后重检 | 1823 |

四次追问均保留同一批 10 条题录及顺序。先筛选随机对照研究，再核对电针比较，随后按文献列出穴位、频次与疗程的可用原句。设备追问沿用文献，未把内部设备条件传给公开检索。系统没有读取设备台账或核实样本可用性，不能据此判断本组具备实施能力。扩大到近三年后保留针灸和抑郁症，论文起点改为 2023-12-22，命中 233，本批读入 20，未读 213。

### 可复核的公开检索

下表为 research_index 的实际请求条件。研究人员原句和改期分别列示。三库由独立账号用上文专项问题在浏览器内执行。临床试验登记按登记条件检索，不能按论文发表时间解读。

| 时间 | 场景与来源 | 状态 | 命中 / 校验通过 / 未读 / 排除 | 实际检索式 |
|---|---|---|---|---|
| 10:34:12 | 原句 · Europe PMC | complete | 167 / 20 / 147 / 0 | `(TITLE:"acupuncture" OR TITLE:"electroacupuncture" OR TITLE:"moxibustion") AND (TITLE:"depression" OR TITLE:"depressive disorder") AND FIRST_PDATE:[2024-12-22 TO 2026-12-22] sort_date:y` |
| 10:44:52 | 改期 · Europe PMC | complete | 233 / 20 / 213 / 0 | `(TITLE:"acupuncture" OR TITLE:"electroacupuncture" OR TITLE:"moxibustion") AND (TITLE:"depression" OR TITLE:"depressive disorder") AND FIRST_PDATE:[2023-12-22 TO 2026-12-22] sort_date:y` |
| 10:37:17 | 三库 · Europe PMC | complete | 15 / 14 / 1 / 0 | `(TITLE:"acupuncture" OR TITLE:"electroacupuncture" OR TITLE:"moxibustion") AND (TITLE:"depression" OR TITLE:"depressive disorder") AND FIRST_PDATE:[2024-12-22 TO 2026-12-22] AND PUB_TYPE:"Randomized Controlled Trial" sort_date:y` |
| 10:37:24 | 三库 · PubMed | partial | 51 / 12 / 38 / 1 | `("acupuncture"[Title/Abstract] OR "electroacupuncture"[Title/Abstract] OR "moxibustion"[Title/Abstract]) AND ("depression"[Title/Abstract] OR "depressive disorder"[Title/Abstract]) AND 2024/12/22:2026/12/22[Date - Publication] AND "Randomized Controlled Trial"[Publication Type]` |
| 10:37:33 | 三库 · ClinicalTrials.gov | complete | 13 / 13 / 0 / 0 | `(AREA[BriefTitle]("acupuncture" OR "electroacupuncture" OR "moxibustion") OR AREA[Condition]("acupuncture" OR "electroacupuncture" OR "moxibustion") OR AREA[InterventionName]("acupuncture" OR "electroacupuncture" OR "moxibustion")) AND (AREA[BriefTitle]("depression" OR "depressive disorder") OR AREA[Condition]("depression" OR "depressive disorder") OR AREA[InterventionName]("depression" OR "depressive disorder"))` |

原句展示的来源按当次顺序排列。[W1](https://europepmc.org/article/MED/43099936) [W2](https://europepmc.org/article/MED/42694570) [W3](https://europepmc.org/article/MED/42785392) [W4](https://europepmc.org/article/MED/43202109) [W5](https://europepmc.org/article/MED/42997138) [W6](https://europepmc.org/article/MED/42888532) [W7](https://europepmc.org/article/MED/42707709) [W8](https://europepmc.org/article/MED/42779404) [W9](https://europepmc.org/article/PMC/PMC13855519) [W10](https://europepmc.org/article/PMC/PMC13827101)

改期展示的来源按当次顺序排列。[W1](https://europepmc.org/article/MED/43099936) [W2](https://europepmc.org/article/MED/42694570) [W3](https://europepmc.org/article/MED/42785392) [W4](https://europepmc.org/article/MED/43202109) [W5](https://europepmc.org/article/MED/42997138) [W6](https://europepmc.org/article/MED/42888532) [W7](https://europepmc.org/article/MED/42707709) [W8](https://europepmc.org/article/MED/42779404) [W9](https://europepmc.org/article/PMC/PMC13855519) [W10](https://europepmc.org/article/PMC/PMC13827101)

三库展示的来源按当次顺序排列。[W1](https://europepmc.org/article/MED/43099936) [W2](https://pubmed.ncbi.nlm.nih.gov/43113798/) [W3](https://clinicaltrials.gov/study/NCT07946484) [W4](https://europepmc.org/article/MED/42128035) [W5](https://pubmed.ncbi.nlm.nih.gov/42887805/) [W6](https://clinicaltrials.gov/study/NCT07739329) [W7](https://europepmc.org/article/MED/41390393) [W8](https://pubmed.ncbi.nlm.nih.gov/42697250/) [W9](https://clinicaltrials.gov/study/NCT07611487) [W10](https://europepmc.org/article/MED/41172491)

### 从审核摘录到正式研究方案

| 操作 | 结果 |
|---|---|
| 归档与复用 | 研究者从原句 W1 进入核对，提交公开摘录。另一有资料审核权限的账号核对后发布资料 v1。研究者绑定被审核的同文档、版本、片段和引文，复核内容指纹一致。 |
| 个人方案 | v1 建稿。v2 模型候选未给出结局。合成验收在 v3 将“抑郁症状相对基线的变化”设为设计意图，保留工具及时间待核。v4 生成正文，v5 保存。刷新、版本历史和来源一致。另一资料审核人读该私有方案收到 403。 |
| 执行准备 | 同一方案 v6 保存第 1 版执行准备，带入基线和结局评估候选、表单草稿、采集质控和统计思路。正式表单和已发布主要结局均为 0，自动导入被阻止。 |
| S11 正式方案 | 10:53:31 核对后由原研究者用 S11 原生保存。protocol.create 返回 200，唯一一份 v1 草稿，按 ID 重开并刷新，正文及发布状态一致。来源编号和 v5 记在正文，未建立系统自动导入关联。 |

研究问题为“在轻至中度抑郁的老年人中，调任通督针刺与常规针刺相比，抑郁症状的变化有何差异？” 方案保留拟议的组间变化比较，未填写样本量、访视窗口、穴位处方或疗效。研究配置仍缺发布策略，正式访视与主要、次要结局为空。未提交、审批、启用、招募或开展统计。

个人方案正文版本指纹为 `3454be0a52fa790ef6aea1fc0269b06b896e9f8621ba9c1946da32e54d676de5`，S11 核对字段指纹为 `f84197b508330ed8aa563b0d96727f41d8fb6f65094dcb600f99059c8be965f9`。两者对应不同对象。

### 中断与恢复

第三轮 [b24f87b](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/50957471876) 切换后，在生产域名原会话的浏览器端延迟一次队列 GET，再中断一次终态 GET，未替换业务响应。12.132 秒后提示自动核对，再读原会话成功，14 条消息和任务编号不变，新增指令 POST、已用 Token 和预留变化均为 0。[自动核对](evidence/qiyan-agent-p0-2026-12-22/27-rechecking.png) · [原会话恢复](evidence/qiyan-agent-p0-2026-12-22/28-recovered.png)

## 核对要点与后续验收条件

- A21 已核实项目归属，11:05 从同一研究角色另读 S01，系统记录 0 名受试者、1 份方案。概览没有设备可用性记录。该核对由验收人员独立执行。对话自身尚不能证明课题组具有设备、数据使用授权或足够样本。不能从其他课题的脑电原件推断本项目条件。下一轮应以当前课题组有权读取的设备登记、样本可用范围与核验日期为准，覆盖已登记、未登记、撤权、跨课题四种情况。内部条件不进入公开检索。
- A14、A20、A22 的保存场景以研究者核定、来源可回查为前提。此次 S11 手动转写，需要再核对一遍人群与方法。将来可在正式配置未齐时保留正文与版本来源关联，减少重复填写。表单、结局及审批条件仍要单独满足。
- 使用负担仍有两处。首轮领域回答未充分解释列表中的相关题录，用户需要再选一次公开检索。研究人员进入 S11 要分辨“已有执行准备”和“可导入正式配置”。首次检索限量和临床试验登记均需保留原始范围说明。
- 现场证据目录为 `docs/testing/evidence/qiyan-agent-p0-2026-12-22/`。主线、两次专项任务及 G02/G04 核对分别保留在 receipts-primary.json、receipts-parallel.json、receipts-multiAfter.json、billing.json、audit-multi.json。截图、录屏及回执留在验收工作树，不随公开检索请求发送。仓库正文保留公开来源、实际检索式、版本指纹、用量及结果。
- 其他回归检查还有两项失败。原有 `tests/real-mode-route.test.mjs` 预期 52 个页面，当前登记 53 个。`tests/page-copy.test.mjs` 要求账号邮件说明包含旧文案“不向外发送”。两项均未调整，未计入本轮定向通过数。

## A24 受理回执丢失与计量

11:17:40，第三轮生产版本，第二账号确认上一条被退回的问题没有进入任务后，重开该空会话，仅输入新的公开问题“检索近三年针灸治疗抑郁症的随机对照研究，PubMed”。未包含原附件描述或研究资料。仅在这台验收浏览器中丢弃一次真实 POST 的 201 响应。未伪造响应、修改服务端或重新发起原问题。2.308 秒后按原编号确认，11:18:09 后端完成。核对指令列表和最近记录时，两处各返回同一任务，按任务 ID 及原请求编号核对，实际仅 1 条用户问题、1 次模型调用和 1 条答复。重开后仍只有 1 个结果。

PubMed 11:17:42 命中 85，校验通过 19，日期未核实 1，本批未读 65。G04 记录 10 条可供综合的摘要，部分索引或记录未读取。题名与摘要检索可能同时纳入抑郁评分为次要结局的其他疾病研究。查阅时须区分抑郁症诊断人群与抑郁症状，不能直接把所有命中项作为目标人群的治疗证据。

本轮实际检索式为 `("acupuncture"[Title/Abstract] OR "electroacupuncture"[Title/Abstract] OR "moxibustion"[Title/Abstract]) AND ("depression"[Title/Abstract] OR "depressive disorder"[Title/Abstract]) AND 2023/12/22:2026/12/22[Date - Publication] AND "Randomized Controlled Trial"[Publication Type]`。展示来源按顺序为 [W1](https://pubmed.ncbi.nlm.nih.gov/43113798/) [W2](https://pubmed.ncbi.nlm.nih.gov/42887805/) [W3](https://pubmed.ncbi.nlm.nih.gov/42697250/) [W4](https://pubmed.ncbi.nlm.nih.gov/42864286/) [W5](https://pubmed.ncbi.nlm.nih.gov/42482584/) [W6](https://pubmed.ncbi.nlm.nih.gov/42423822/) [W7](https://pubmed.ncbi.nlm.nih.gov/42744626/) [W8](https://pubmed.ncbi.nlm.nih.gov/41619761/) [W9](https://pubmed.ncbi.nlm.nih.gov/42191050/) [W10](https://pubmed.ncbi.nlm.nih.gov/42114798/)。

G02 逐笔核验 12 笔 settled，均为单次调用。研究人员 16,839 Token，含 7 次对话、1 次 PICO 和 1 次方案生成。第二账号 7,408 Token，含 2 次三库专项和本次丢回执专项的 2,353 Token。共 24,247 Token，与两个账号已用增量一致。两账号原有预留各 24,576 不变。未调整额度或补收。未用 Token 数推算人民币支付或发票金额。

[收到回执前](evidence/qiyan-agent-p0-2026-12-22/32-lost-response.png) · [找回任务](evidence/qiyan-agent-p0-2026-12-22/33-matched-original.png) · [重开结果](evidence/qiyan-agent-p0-2026-12-22/35-reopened-result.png) · [S11 草稿](evidence/qiyan-agent-p0-2026-12-22/26-formal-readback.png)

## 首次提问反馈补丁的交付

前三轮配对发布均成功。第三轮切换期间，公开概览采样一次 30.597 秒后返回 200。另以本机 Chrome 在真实域名完成登录表单、匿名会话、领域接口、领域渲染及公开文献数 5 项只读检查。监测间有 TLS 连接和远端断连，以上记录无法证明全时段可用。

首次提问反馈补丁为 `c0263d8` 和 `0b56375`。[同提交第一次发布及重跑](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/50959246741) 均已生成配对清单，分别在北京时间 11:54 和 12:45 触发 50 分钟超时，上传步骤取消，切换步骤均跳过。日志没有提供具体对象或失败分片，未将原因归于磁盘或带宽。核对 main 指向相同提交且没有在途发布后，从[正式发布入口另起流水线](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/50975019008)，沿用发布锁、成对回滚与原验证要求。

12:52 独立流水线成功。生产 Chrome 再发同一合成反例，返回 422，已无错误的原编号重试，修改输入可继续，任务和计费增量为零。发现运行时把要求补充的原因统一显示为“当前会话或来源暂不可用，请重新核对后重试”。此前浏览器夹具直接返回具体原因，未覆盖运行时对外转换。追加服务端控制器回归，限定 422 和明确的补充码，仅允许固定提示，未识别内容不回传。

控制器修复前，新增的外部错误提示测试确实失败。修复后定向测试共 118 项通过，0 跳过，Vite 构建通过。使用研究问题路由、实际控制器和受控队列给 19501 本机 Chrome 返回序列化结果，6 个场景均通过。覆盖新旧会话、身份及材料核验、可编辑提示、受理和断连。[浏览器记录](evidence/qiyan-agent-p0-2026-12-22/local/controller-clarify/controller.json)

## 最终核对

[服务端修复 82bbffb](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/50976291034) 在 13:06 完成生产发布、公开浏览器检查及配对确认。切换期间公开概览有一次用时 22.891 秒后返回 200。五轮生效版本的门户与概览采样均未记录 HTTP 502，但出现过连接中断、超时与长等待，不能认定切换期间无中断。

- 13:06 在新会话开启智能搜索，仍使用“请用附件中的被试数据检索最新的针灸治疗抑郁症方案”合成反例，无真实附件。收到 422 后明确显示“请将私人资料留在原会话。另用可公开的疾病和干预主题检索。”输入可编辑，编辑后提示消失，无重试按钮。1 次请求，0 条入队指令，0 个模型任务，已用与预留增量均为 0。[修改前提示](evidence/qiyan-agent-p0-2026-12-22/39-privacy-reason.png) · [修改后](evidence/qiyan-agent-p0-2026-12-22/40-privacy-edited.png)
- 13:07 研究人员按原 ID 重开 S11，正文指纹、版本、状态及来源方案指纹均一致，只有 1 份 v1 方案草稿。重开最初提问的会话，14 条消息的 ID 与内容逐条一致，用量不变。本次仅回读，未重新生成或重复保存。[正式配置中的方案](evidence/qiyan-agent-p0-2026-12-22/36-final-study.png) · [原会话](evidence/qiyan-agent-p0-2026-12-22/37-final-thread.png)
- 截至本轮，[独立台账](qiyan-agent-capabilities-A01-A24.md) 的 11 项 P0 中 10 项按生产核心用例通过，A21 部分通过。完整 24 项含历史生产验收，17 项通过、4 项部分通过、3 项有缺口。真实临床适用性、正式批准及采集启用不在本轮结论内。
