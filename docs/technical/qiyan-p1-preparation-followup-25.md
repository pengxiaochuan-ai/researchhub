# 岐研 P1 05.3 · 同一份研究方案进入执行准备

## 核验对象

只核对本轮普通合成研究者保存的第 5 版研究方案及其关联的个人执行准备。参照 [05.3 验收清单](../testing/qiyan-agent-eight-cases-2026-12-23.md) 和 [此前实际检索与方案记录](qiyan-p1-literature-25.md)，从 S11 入口读取现有候选，核对每个结局对应的访视、工具版本、采集字段及单位、分析变量、方法和缺失处理，保留依据与合成补充的区别。该方案未授权添加 EEG。另一例限制 EEG 时点的合成四访视链见[独立记录](qiyan-p1-forms-25.md)。

## 操作与边界

通过现有日常入口 19501 打开方案和执行准备。保留未指定参数，先检查原候选、研究者能否在原页面补充，以及同名映射是否要求重复填写。缺项仅以具名演练假设写入本机个人草稿，不替研究团队决定量表、临床窗口、阈值或统计规则。只保存当前方案派生的个人执行准备，重开核对版本、来源、字段和取值。保留原方案正文，禁止发起模型调用、准入或正式审批、发布、启用、分配与真实采集。仅核实原有普通研究账号权限，不调整任何账号、授权或余额。

## UI/UE 验收

记录实际候选与保存后的差异。重复字段应自动联动且保留手工改写，缺少关键项时应可定位和修改，刷新后已保存项不应退回初始候选。来源与合成补充应可区分，管理员只处理已送审内容。保留关键画面、读写状态与录像。个人草稿保存不构成研究审核通过或临床规则定版。

## 首次核对发现

第 5 版中已明确两种针刺方案及结局方向，具体工具、测量时点及统计参数留待研究团队确认。初次打开 S11，页面给出基线与结局两次评估，未预设日期或窗口。现有摘要仅显示映射次数，查核落在哪次访视需要展开配置。重复的允许提前和延后天数要逐项再填。

只在原访视计划摘要补充适用访视名称及映射单位，原控制区允许研究者明确选择将本次完整窗口带入其他两侧均为空的访视。任何已有单侧值或零值都要保留，不复制时点、不联动后续改写、不自动提交。沿用现有单位联动和权限。访视标识、字段键、规则、数据结构与正式配置不变。

## 2026-12-25 · 从第 5 版研究方案到个人执行准备的差异

| 项目 | 原方案及初始候选 | 本次合成演练保存结果 |
| --- | --- | --- |
| 人群与分组 | 轻中度抑郁的老年研究对象，Tiaoren Tongdu 针刺与常规针刺 | 沿用 `group` 的两个选项，不新增分组，不模拟随机化 |
| 结局及变量 | 抑郁症状变化，未指定量表。候选用数值字段 `observation`，单位尚空 | 按同一模拟量表的两次原始总分计算变化，单位为分。只改显示名，不改变量标识。单位填写一次，自动带入原映射 |
| 工具版本 | 采集要求中的评估工具与版本为空。表单已含 `instrument` 字段 | 录入“合成抑郁症状评分表 SYN-DS v1.0（仅演练）”。这是人工指定的测试名称，未绑定任何已批准临床量表或计分器 |
| 访视 | 基线和结局评估均为系统建议，日期与窗口空白，原映射适用两次 | 合成基线第 0 天、结局第 28 天，均按当天采集。第二次通过显式复用填入前后各 0 天。保留实际日期字段 `assessed_on`。未添加 EEG 或其他模态 |
| 统计方法 | 仅有按人配对和比较组间变化的候选摘要 | 第 28 天为合成主要时点。按人计算第 28 天减第 0 天的变化，按组描述完整配对数和平均变化。组间差取干预组平均变化减对照组平均变化，缺少任一组有效配对则不计算。未进行推断检验或临床结论生成 |
| 缺失及偏离 | 三种缺失状态及说明字段 `deviation` 已带入，具体处理未定 | 按组和访视列示缺失、未测及不适用情况。任一次分数缺失、分组矛盾或版本不一致均不纳入变化计算。保留原因，不插补或补零 |

原方案候选段提出随机对照设计，分析段仍将设计类型列为待确认。演练只核对可配置性。研究设计、测试工具与版本、时点窗口、统计方法均需后续由研究团队另行确认。以上统计规则保存在个人计划文字中，本轮不执行统计。

## 已核实的结果

- 普通合成研究者通过现有入口登录。实际打开原方案并转到 S11，确认基准为版本 5、此前没有执行准备。首次只读检查没有业务写入。第 5 版源文、系统建议与最后保存结果见[初始候选及正文摘要值](../testing/evidence/qiyan-p1-preparation-2026-12-25/initial/candidate.json)、[16 项差异](../testing/evidence/qiyan-p1-preparation-2026-12-25/diff.json)及[保存后重新读取的完整配置](../testing/evidence/qiyan-p1-preparation-2026-12-25/personal/verification.json)。
- 浏览器只放行同一方案的 `execution-preparation/versions` 一次业务写入，校验请求中的方案和基准版本均为 5，配置与期望一致。服务返回 201，生成版本 6、执行准备修订 1，基准为版本 5。按执行准备的结构规则检查无缺项。刷新、返回研究方案、再次进入 S11 后逐字段一致，原方案正文 SHA-256 一致。无脚本错误，无其他业务写入、生成、送审、批准或启用。[回执](../testing/evidence/qiyan-p1-preparation-2026-12-25/personal/receipt.json) · [请求及步骤](../testing/evidence/qiyan-p1-preparation-2026-12-25/personal/log.json) · [桌面录像](../testing/evidence/qiyan-p1-preparation-2026-12-25/personal/browser.webm)。步骤记录按请求末段分组，`plan POST 201` 对应同一路径下保存个人执行准备的 `versions`，写入类型记在 `writes`。
- [重开后的 S11](../testing/evidence/qiyan-p1-preparation-2026-12-25/personal/reopen.png) 在原访视卡片显示两次测量名称、字段与单位。[采集及统计](../testing/evidence/qiyan-p1-preparation-2026-12-25/personal/candidates.png) · [变量和适用时点](../testing/evidence/qiyan-p1-preparation-2026-12-25/personal/mapping.png) · [操作定义](../testing/evidence/qiyan-p1-preparation-2026-12-25/personal/outcome.png)。手工改过的映射单位不会被之后的结局单位改动覆盖。窗口按钮在源值未齐或目标只填一侧时隐藏，已复用的后续访视不跟随源值再次改变。
- 390×844 重新打开后，仅在未保存界面清空第二次窗口，再用[复用按钮](../testing/evidence/qiyan-p1-preparation-2026-12-25/narrow-final/mobile-copy.png)恢复零值。焦点进入第一个被填字段，原定第 28 天保持不变。与保存值相同后保存按钮停用。重新读取仍为版本 6，[没有写入](../testing/evidence/qiyan-p1-preparation-2026-12-25/narrow-final/log.json)。表单可视及滚动宽度均为 358px。既有顶栏搜索与账号重叠，悬浮导航在部分滚动位置遮挡下方内容，[保留画面](../testing/evidence/qiyan-p1-preparation-2026-12-25/narrow-final/mobile-top.png)，本次未变更共享导航。
- [相关测试 71/71](../testing/evidence/qiyan-p1-preparation-2026-12-25/with-contract.log)，含窗口零值、单侧已有值、负数、小数、上界和未确认值。改动仅限执行准备组件、前端状态辅助及关联测试，未变更管理员审核、后端契约或数据库。未验收本方案到正式审批或生产。

```sh
NODE_PATH=/Users/mac/aisciencesys/app/server/node_modules node --test --test-concurrency=1 scripts/research-execution-preparation-contract.test.mjs tests/research-execution-preparation-session.test.mjs src/{crf-submission,preparation-handoff}.test.mjs server/research-studies/execution-candidates.test.mjs server/research-execution/{crf-reviews,crf-materials,preparation-handoff}.test.mjs
```
