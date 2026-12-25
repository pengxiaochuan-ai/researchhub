# 岐研 P1 · 执行准备与个人 CRF 审核复验

## 05.3 和 05.4 验收目标

从同一份合成研究方案生成访视计划、采集要求、个人 CRF 及统计计划候选。保留有明确依据的访视及方法，核对每个结局的字段、版本、单位、时点和缺失处理。只在明确指定的访视安排 EEG 采集。个人表单未经独立审核不得发布。作者送审，审核人退回，作者修订重提，审核人核对发布。重试或重开不能多一套材料、重复访视分配或改变已固定的版本。

## 环境和数据

仅在既有本机受保护合成测试库中进行事务验证。新建仅本次事务可见的合成租户和身份，使用正式应用数据库角色检查权限和写入，结束回滚并核实无残留。不改变原研究、账号或既有授权，不运行外部模型或生产服务。使用当前 19501 页面受控回放另行核对具体步骤，回放不能代替生产真实双人操作。

## UI/UE 验收

研究者从执行准备检查访视、主要结局和采集要求，按核对过的字段和时点送审。审核人核查共享表单、理由、适用访视和时间点，退回不得生成正式材料。修改重提后应能区分旧决定与新申请，批准后按原访视核对固定版本和不重复分配。未获批准的正式配置不得进入采集。

## 复现与修正目标

原实现按送审记录的写入时间和随机标识倒序查找作者最近一次送审。在事务内连续进行两轮真实写入时，PostgreSQL 使用相同事务起始时间。第二次送审的标识排序较小时，审核人看见新版本已发布，但作者重新打开后看到旧退回记录，V1、V4 也未带入已发布的 EEG 量表。只读查询应在同租户、同作者、同一份方案内优先选择最高草稿版本。审核队列仍按现有时间及标识分页。撤权、旧版本拦截和自审限制保持原规则。

## 2026-12-25 核验结果

`server/research-execution/crf-reviews.mjs` 已调整作者回看同一份方案的查询。按 JSON 数值型草稿版本降序取最新版，随后用时间与标识排序。修改前后各保留了一次旧送审标识大于新送审标识的样本。[原复现](../testing/evidence/qiyan-p1-forms-2026-12-25/before/condition.json) 中作者看不到当版结果，[修复后](../testing/evidence/qiyan-p1-forms-2026-12-25/verified/condition.json) 作者与审核人均读到版本 3 已发布，旧记录仍显示退回。

### 本机数据库与业务服务

使用受保护的 `wp01_test_full_baseline`，读取候选至访视分配和启动全程使用 `aisci_app` 角色。研究者是有配置权限的项目经理，无租户管理权限。另一名合成租户管理员独立审核。测试直接调用现有控制器和服务，真实读写 PostgreSQL，统一在一个事务内回滚。结束后在独立只读事务查验本次租户、成果和审计均为零。

| 核验点 | 实际结果 |
| --- | --- |
| 05.3 方案与执行准备 | 用合成证据及已确认 PICO 的方案版本 1 生成候选，保留第 0、14、28、56 天四次访视。手工指定合成用的零天窗口。唯一结局为静息态 EEG 频带功率，单位 μV²，采用合成脑电采集协议第 2 版。V1 和 V4 采集，以 V4 为主要时点。统计计划保留 V4 减 V1、两次数据不齐不计算差值。 |
| 05.4 退回和重新送审 | 版本 2 送审，独立审核人退回并填写“请明确测量部位”。退回未发布材料。作者将定义明确到前额区域后保存为版本 3，依据仍是方案版本 1。新申请获批，固定表单结构与第二次送审快照一致。旧退回理由可查。 |
| 权限与重复提交 | 审核列表不含作者私人方案标识。本人审核被拒绝 403，旧版送审、旧指纹及错误访视表单均返回 409。重复送审、退回、批准、转入正式配置均找回原结果。两次送审、一次退回、一次发布和一次转入共计 5 条对应审计，逐条核对操作者。 |
| 配置与访视 | 正式配置先保存草稿。V1、V4 为已发布 EEG 表单，V2、V3 为已有的另一固定表单。按合成研究原有规则保存策略，通过检查、送审、批准和启用。另建一名合成受试者，分别记录筛选、研究同意和数据用途同意后入组。四次访视各有一份指定表单任务。重复分配及重新打开未增加任务，四次访视均可启动并恢复。 |

[真实事务结果 1/1](../testing/evidence/qiyan-p1-forms-2026-12-25/verified/pg.log) · [相关回归 81/81](../testing/evidence/qiyan-p1-forms-2026-12-25/verified/regression.log)

### 页面受控回放

Chrome 使用两个独立上下文，在已有 19501 加载 S11 及 G01 页面。全部 API 请求由测试拦截，以事务留存的合成响应驱动页面，身份和无关菜单使用合成数据。1440 和 390 两种宽度均通过送审、退回、修订、重提、发布、转入正式配置和重开核对。首次送审与发布刻意丢失响应，再通过页面只读找回结果。每种宽度各 6 次预期写入请求，均无重复写入或脚本错误。两组记录列明对应双人录像文件名。

- [桌面回放](../testing/evidence/qiyan-p1-forms-2026-12-25/verified/replay.json) · [访视分配](../testing/evidence/qiyan-p1-forms-2026-12-25/verified/07-assignments.png) · [审核记录](../testing/evidence/qiyan-p1-forms-2026-12-25/verified/09-audit.png)
- [窄屏回放](../testing/evidence/qiyan-p1-forms-2026-12-25/narrow/replay.json) · [窄屏重开](../testing/evidence/qiyan-p1-forms-2026-12-25/narrow/08-reopened.png)

窄屏 S11 顶栏搜索与账号有重叠，底部工作区导航在部分滚动位置覆盖版本历史左侧。操作已能完成，共享布局仍待优化。

### 验收边界

本次覆盖单结局合成方案的后半程，未调用模型，未计入真实文献、真实生成、浏览器双人登录与在线后端联调、生产发布或用户业务验收。访视验证止于启动及恢复，未填写答卷或完成访视，未对受试者数据计算统计值。没有更改既有持久研究与账号。

## 复测命令

在 ResearchHub 根目录运行，`RH_P1_FIXTURE_ROOT` 指向既有本机项目根。先执行事务测试，成功回滚后才输出合成回放材料。浏览器默认使用本机 Chrome 和 Codex 运行时的 Playwright。截图录像及原始回放材料保存在本机。

```sh
RH_P1_FIXTURE_ROOT=/Users/mac/aisciencesys RH_P1_CRF_REPLAY=1 NODE_PATH=/Users/mac/aisciencesys/app/server/node_modules node --test server/research-execution/preparation-crf-pg.test.mjs
node --test --test-concurrency=1 server/research-execution/{crf-reviews,crf-materials,preparation-handoff,review-queue,protocol-release,protocols,visits,policy-drafts}.test.mjs server/research-studies/execution-candidates.test.mjs src/{crf-submission,preparation-handoff}.test.mjs tests/crf-review-queue.test.mjs
RH_P1_FORM_WIDTH=1440 RH_P1_FORM_EVIDENCE=.tmp/p1-forms25/desktop node tests/fixtures/preparation-crf-replay.mjs
RH_P1_FORM_WIDTH=390 RH_P1_FORM_EVIDENCE=.tmp/p1-forms25/narrow node tests/fixtures/preparation-crf-replay.mjs
```
