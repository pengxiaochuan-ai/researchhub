# 岐研 AI 原问题真实链路复验

## 2026-12-21 · T13 公开文献摘录到研究方案（本机复验）

原始记录中的 T13“正向阻断”为上轮结果。本轮同一研究者已完成送审、独立审核、绑定、真实 PICO 生成、确认、方案生成、保存及跨页重开。第二个账号另行验证复用。其他任务状态不变。

[本机执行记录与边界](qiyan-t13-2026-12-21.md)

承接 3ab54e8。按 [T01–T14 设计](../product/qiyan-research-search-design-2026-12-21.md) 和[原用例](qiyan-research-search-acceptance-2026-12-21.md) 独立复验。

## 执行范围

核对已批准的核心和后端打包路径，使用在用本机合成库、现有账号、现有授权和 19501/19502 正式程序。不复制生产配置，不启用新的租户或席位。沿用研究者输入“最新的针灸 领域 关于治疗抑郁症有那些方案”，观察外检、DeepSeek、比较表、追问、原引用、草稿保存及刷新后重开。公开检索只传受控主题。不得将本地资料、用户标识或原始被试数据送入模型。核对实际用量和不重复派发，归档脱敏结果。未验证的路径按缺口登记。

## 引用复核补测

一次真实回答对 W4 选中了背景句，未说明联合治疗。审核标准补充为分组比较应有可直接复查的分组原句。保留联合干预，不能以泛泛的研究背景支持具体分组，也不能删去共同治疗。新结果不合格时保留候选。不得为补齐条数重发同一计费任务。保留旧记录，历史内容按原策略核验可回看。

## 草稿保存的并发回归

组合测试中，跨账号草稿隔离用例依赖两次固定 10 毫秒等待。负载较高时，第一次写入还没到达模拟传输层就已切换账号，测不到原目标。改用两次明确的写入到达信号，再按原顺序结算并断言旧账号回包无权清除新账号写入状态。只调整测试时序，保持实际账号保护和拒绝断言不变。

## Q01 重复预览

浏览器首次进入 Q01 时，登录身份尚未恢复就请求了一次来源预览，随后身份确认又读一次。将预览放到身份已确认后，仍按账号版本、手动重试和会话切换重验。仅合并预览请求，不复用上次账号的回复。

## 复验结论

**T01–T14 尚未全部通过。** 本机已实际走通原题、一次外检、DeepSeek 综合、固定集合连续追问、Q01 保存和 Q02、P01 回看。首轮草稿实际保存一次。此后发现引用问题，修复后重新提问、核对新结果和三条起点预填。最终版再次追问时额度不足，没有把早先会话和后续版本拼作同一轮全通过。没有改生产、账户额度、待对账预留或审批状态。

### 四层证据

1. **代码**　[后端打包修复](../technical/qiyan-backend-build-compatibility.md)解决已核准内核重复适配。前端构建成功，仍有大包提醒。最终定向单元与集成测试 329 项通过，0 跳过。Linux ARM64、Node 22.23.5 离线兼容镜像另跑 34 项通过，含重复覆盖。正式基础镜像从 Docker Hub 拉取清单超时，未取得 Linux x64 正式发布镜像验收。
2. **装配**　沿用 19501 代理和 19502 正式 bootResearchRuntime，full、standard、knowledge-chat、knowledge-import，已有 WP01 合成库，macOS Node 25.9.0。登录、权限、配额、OpenCode、检索、用量与来源重验均走产品代码。未使用生产库和生产密钥。邮件关闭，未启无关原件处理队列，本机库指纹与生产不同。本次不能证明生产等效。
3. **真实执行**　Chrome 以本机合成研究者、管理员两种身份运行。四组测试累计 11 次 DeepSeek V4 Pro 请求，均有 HTTP 200、用量记录和结算执行回执，22,173 Token，按平台价表估算 0.070938 元，不等于供应商结账单。含一次领域问答和十次 OpenCode 综合。另一次追问在模型派发前失败，无模型调用。14 次外部索引 HTTP 请求成功，包含重复复测与分页，不代表 14 次独立调研。
4. **业务结果**　仅核实选段、来源位置、功能链路及已发现的错误。未逐篇核实全文或完成研究者专业评审。原题展示 10 条候选，3 条有可核对的比较，不能按 10 条研究均验证通过计。没有给出治疗推荐。

### 原题、追问和草稿

- 10:41 UTC 从 AI01 提交原句。关网只检索领域，回答指出直接证据不足。点“仅本次检索公开资料”发起独立任务，开关随后保持关闭。论文范围 2024-12-21 至 2026-12-21，Europe PMC 命中 167，读取 20，展示 10，其中 8 条有可用摘要。
- 在同一会话重开并连续追问随机对照研究、电针与普通针刺、穴位与疗程、申报课题。首次过滤为 W1、W2、W4。四轮及两次针对性修复复验，来源列表逐项相同，六次均无新索引请求。每次综合仍消耗模型用量。不能确认电针与手针直接对照。穴位选段未核实，疗程保留原句，未用模型填值。
- 首轮来源交接和预览为 HTTP 200。核对后将标题改为“合成验收 · 针灸干预抑郁症的研究方案比较”。Q01 唯一一次创建返回 201，未建执行研究。刷新详情 200，W1、W2 两个题名、引用摘要值和编辑内容相同。Q02 两个入口和 P01 各出现 1 次。重启后从 Q02 继续编辑，保留 2 条来源，零业务写入。首次自动化在页面跳转后未读取到交接响应正文，在任何建稿动作前停下。再次用交接状态和实际预填校验，未重复保存。
- 原回答 W4 背景句无法支持分组。修复后 11:05 UTC 再次从浏览器用原句主动开启智能搜索，原文已区分单药与该药联合针刺。三条比较各有完整分组引文，见 [W1](https://europepmc.org/article/MED/43099936)、[W2](https://europepmc.org/article/MED/42694570)、[W4](https://europepmc.org/article/MED/43202109)。引用规则仅做保守文本检查，不能替代语义和全文审核。既有草稿没有关联 W4。
- 11:07 UTC 再次追问出现 TOKEN_QUOTA_EXCEEDED。账号分配 313,034，已用 289,911，另有 12,288 待对账预留，剩余 10,835，单次预留需要 12,288。没有释放旧预留或跨账号腾挪。拦截前没有执行新检索，未产生模型尝试。修复后同一条已完成回答仍可预览，Q01 带入 3 条来源，只发 1 次预览，不重复建稿。K01 逐篇选择 3 次均返回 PLAN_NO_EVIDENCE，当前库无对应审核片段，未生成方案。
- G02 已处理记录中打开了本轮 2,063 Token 的明细，显示 1 次调用依据。G04 检索审计可见。G02 历史记录按旧到新排列，需要翻页才能查到本轮。P01 加载时个性化简报与事件曾提示暂不可用，课题卡片不受影响。

### T01–T14 逐项状态

| 编号 | 本机状态 | 已有证据和剩余边界 |
| --- | --- | --- |
| T01 | 基线可复跑 | 原句、限制与禁网反例已有回归用例，未将样例通过外推至所有科研题目 |
| T02 | 部分验证 | 实测关网与额度拦截，隐私、撤权反例有测试，未实测所有撤权时点 |
| T03 | 原题范围已验证 | 原句及同义问法有真实领域检索，复杂限制仍需确认 |
| T04 | 原题范围已验证 | 一次追加外检、保留原句、重开不自动外检，断网竞争场景未全验 |
| T05 | 部分验证 | 真实计量、审计和额度拒绝，未制造供应商已计费但回执丢失 |
| T06 | 原题范围已验证 | Europe PMC 连续两页，明确显示未读范围。未在正式镜像实查 |
| T07 | 部分验证 | 同时指定三索引，8 次请求均 200，分别取回 14、12、13 条。PubMed 另 1 条日期不可核实，标记部分读取 |
| T08 | 部分验证 | 262 个字段位置与来源逐字符相符，包含复测重复位置。跨句多臂条件、全文语义仍未核实 |
| T09 | 部分验证 | 最终版原题 3 条比较均有分组引文，早期错引保留记录，研究者质量评审未完成 |
| T10 | 部分验证 | 真实连续追问与固定集合重开已走通。最终版重复追问受到额度拦截，撤回筛选和独立扩检待真人路径复验 |
| T11 | 未完成 | 仅有内部条件隔离与缺失提示，未接设备台账、项目样本核验 |
| T12 | 主路径已验证 | 真实保存 1 份草稿并重开，未建 Study。最终版 3 来源预览成功，未再次保存，撤权及丢回包仅有测试 |
| T13 | 正向阻断 | K01 对无匹配审核片段的 3 篇论文均拒绝。正向 PICO、方案版本保存只有合成接口证据 |
| T14 | 部分验证 | 真实会话中 PubMed ESearch 和 EFetch 各执行两次。正式发布镜像、限定单库与撤权全链未完成 |

### 浏览器与证据

真实页面以合成身份操作，无业务接口替换。比较表在 1440×900、1366×768、1920×1200、390×844 下无表格或页面横向溢出，原句字号 16、行高 28。键盘 Enter 和空格可开合原文。另用全新 Chrome 临时配置实际缩放 200%，外宽 1440、CSS 宽 720、高 406，表格无横向裁切，首屏仅显示部分内容，需纵向滚动。未据此断言所有操作在该高度下均可见。另跑合成接口的 Q01、K01 脚本，成功创建仅属于该脚本的两份模拟对象，未计入数据库成果。

本机证据位于 `docs/testing/evidence/qiyan-live-2026-12-21/`。关键截图为 `offer.png`、`panel-final.png`、`conditions-1440.png`、`zoom-200.png`、`saved.png`、`restored-q01.png`、`preview-final.png`、`k01-source.png`、`g02-details.png` 和 `g04.png`，同目录留有 Playwright WebM。结构化回执为 `docs/testing/qiyan-review-live-receipts-2026-12-21.json`。按仓库规则，抓取数据、截图和视频仅保存在本机。回执中已删翻页凭证、会话与账户信息，未上传内部数据。

### 公开检索回执摘要

下表为 2026-12-21 的 UTC 请求时刻。HTTP 成功只代表传输正常，不能证明所有记录可纳入。

| 会话 | 索引 | 请求时间 | 状态 | 取回 |
| --- | --- | --- | --- | --- |
| 原会话 | europepmc | 10:41:24、10:41:37 | complete，HTTP 200 | 20 |
| 多来源 | europepmc | 10:53:39、10:53:47 | complete，HTTP 200 | 14 |
| 多来源 | pubmed | 10:53:50、10:53:51、10:53:53、10:53:54 | partial，HTTP 200 | 12 |
| 多来源 | trials | 10:53:55、10:53:56 | complete，HTTP 200 | 13 |
| 中间复测 | europepmc | 10:54:36、10:54:40 | complete，HTTP 200 | 20 |
| 最终原题 | europepmc | 11:05:58、11:06:06 | complete，HTTP 200 | 20 |

检索服务包括 [Europe PMC](https://www.ebi.ac.uk/europepmc/webservices/rest/search)、[PubMed 检索](https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi)、[PubMed 题录读取](https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi) 和 [ClinicalTrials.gov](https://clinicaltrials.gov/api/v2/studies)。同式分页仅列一次。

```text
(TITLE:"acupuncture" OR TITLE:"electroacupuncture" OR TITLE:"moxibustion") AND (TITLE:"depression" OR TITLE:"depressive disorder") AND FIRST_PDATE:[2024-12-21 TO 2026-12-21] sort_date:y
(TITLE:"acupuncture" OR TITLE:"electroacupuncture" OR TITLE:"moxibustion") AND (TITLE:"depression" OR TITLE:"depressive disorder") AND FIRST_PDATE:[2024-12-21 TO 2026-12-21] AND PUB_TYPE:"Randomized Controlled Trial" sort_date:y
("acupuncture"[Title/Abstract] OR "electroacupuncture"[Title/Abstract] OR "moxibustion"[Title/Abstract]) AND ("depression"[Title/Abstract] OR "depressive disorder"[Title/Abstract]) AND 2024/12/21:2026/12/21[Date - Publication] AND "Randomized Controlled Trial"[Publication Type]
(AREA[BriefTitle]("acupuncture" OR "electroacupuncture" OR "moxibustion") OR AREA[Condition]("acupuncture" OR "electroacupuncture" OR "moxibustion") OR AREA[InterventionName]("acupuncture" OR "electroacupuncture" OR "moxibustion")) AND (AREA[BriefTitle]("depression" OR "depressive disorder") OR AREA[Condition]("depression" OR "depressive disorder") OR AREA[InterventionName]("depression" OR "depressive disorder"))
```
