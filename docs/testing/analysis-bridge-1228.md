# 2026-12-28 研究方案、原件特征与正式配对描述统计验收

**结论**　本机合成分段验证通过。常驻合成研究走到特征计划新建页面。独立的四访视回滚用例走到放行、配对统计和撤销。两份证据对应不同研究。原辛老师课题未更改，没有生产发布、真实受试者数据、角色增配或临床效度结论。

## 研究人员实际路径

| 核对内容 | 本机观察与修复 | 证据 |
| --- | --- | --- |
| 旧研究与基线 | 原四访视准备草稿初始未指定基线。选择首访后页面保留原名称、联动字段。本次未保存旧草稿。旧执行版本的 V1 不会被误当成 BASELINE | [准备页](evidence/bridge28/baseline.png) · [新旧对照](evidence/bridge28/s05-2026-12-28T05-42-17-666Z/s05.json) |
| 编制与启用 | 另建合成研究，复用已发布的观察值表。仅为检验流程，将两个观察窗口安排在当日及次日允许提前一天。选择 V4 后自动带入六项，取消配对时保留原件要求。缺用途时不能提交。明确合成范围、记录依据后，研究者提交，管理员独立批准、启用 | [两次清单](evidence/bridge28/01-pair.png) · [拦截](evidence/bridge28/02-blocked.png) · [五项回执](evidence/bridge28/release-2026-12-28T05-41-26-947Z/release.json) |
| 采集 | 本机 19501 两个登录会话。管理员建合成档案、登记筛选和两份同意，入组，现场提交两个观察值，普通账户独立核对及锁定。两次分别经岐研 AI 上传合成色块、音调和 EEG，涵盖 SET 内嵌及 SET/FDT 组合。两次访视完成，六份原件读回均 verified，完成依据 current | [EEG 登记](evidence/bridge28/1-eeg-receipt.png) · [重读](evidence/bridge28/readback.json) |
| 权限 | 普通方案作者未具备上传、分析权限。管理员归档后有六份候选，当前租户仅此一位管理员，不能自审。系统提示提前安排归档人及审批人。没有为通过验收而变更授权、提交待批计划或执行自审 | [作者](evidence/bridge28/readback-owner-policy.png) · [管理员](evidence/bridge28/readback-admin-policy.png) · [进入特征计划](evidence/bridge28/readback-admin-create.png) |
| 修正 | 先打开可填写的现场表，继续时跳过已核验原件。修正集中审阅与访视状态不一致、详情误报原件版本不可用。拒绝跨人次、跨账号、错模态、预处理替代原件、质控缺失、存储不可用 | [缺件阻断](evidence/bridge28/visit/blocked.png) · [审阅读回](evidence/bridge28/visit/review.png) |

## 真实算子与配对复算

使用同一 19501 页面、两个 Chrome 上下文。浏览器请求接入事务内的 Nest 控制器，合成身份和已启用四访视配置由测试准备。本机受保护的 PostgreSQL 事务执行后回滚。两次原件安排固定为 BASELINE、V4，中间 V2、V3 不可替换。上传采用合成文件经归档服务写入本机 MinIO，受限于逐次随机前缀。5 次访视通过 S09 控制器完成，15 件原件，处理完成后清理并检查本轮 15 件临时对象。常驻合成研究的 6 件原件保留。

研究者提交计划，另一管理员独立批准，申请人提取，审核人放行，申请人计算。3 人中 2 人完整，另 1 人缺复测。独立核对结果如下，均为校准信号。EEG 取近似值。

| 特征 | 变化量一 | 变化量二 | 平均变化 | 样本标准差 |
| --- | ---: | ---: | ---: | ---: |
| 图像选区红色通道均值 | 22 | −8 | 7 | 21.2132 |
| 稳态基频，Hz | 50 | 40 | 45 | 7.0711 |
| 指定导联频带功率，µV² | 10 | 40 | 25 | 21.2132 |

[审批、解码、配对与撤销回执](evidence/bridge28/minio/steps.json) · [存储回执](evidence/bridge28/minio/storage.json) · [统计结果](evidence/bridge28/minio/05-results.png) · [逐人明细](evidence/bridge28/minio/05-details.png) · [窄屏](evidence/bridge28/minio/06-mobile.png)

异常组另用内存存储和回滚事务，模拟来源条件冲突、失败、缺访和提取响应丢失。通过原请求找回结果。图像和语音各 1 对不计算样本标准差，脑电 2 对。无配对时均值和标准差均为空。[异常回执](evidence/bridge28/statistics/faults/steps.json)

## 复验边界

本轮相关回归 877 项通过，无跳过。另行运行双角色浏览器与数据库测试、缺件和重试验证。Vite 构建通过，已有大分块提示。技术条件、参数、来源校验与角色说明见 [准备](../technical/analysis-preflight-1228.md)、[基线](../technical/baseline-bridge-1228.md)、[原件](../technical/required-originals-1228.md)、[审批](../technical/feature-approval-1228.md)。特征复测需 RH_FEATURE_PG_BROWSER_TEST=1，实际本机存储另需 RH_FEATURE_LOCAL_STORAGE=1、当前本机 MinIO 配置及科学运行时。禁止连接生产执行回滚测试。

仅验证合成政策下的三种特征及配对描述统计。缺少对应条件、原件或同意时不会自动授权或补数。未评估真实临床效果、证候辨识性能或生产可用性。
