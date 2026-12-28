# 多模态授权与执行准备验收记录 · 2026-12-28

## 生产原研究只读复现

以租户管理员打开[无版本链接](https://hub.pengxc.com/pages/s11/?formalPreparation=1&studyId=rh-study-9570c461-1517-4e89-9076-d8372c860c18)。接口返回一份执行中 v1，有方案名称、目的、方法、研究人群、统计计划，1 个主要和 10 个次要结局。V1 到 V4 分别安排于入组后 0、14、28、56 天，各有 6、2、5、6 个要求。页面却打开新建草稿，名称空白，0 个访视。[带版本链接](https://hub.pengxc.com/pages/s11/?formalPreparation=1&studyId=rh-study-9570c461-1517-4e89-9076-d8372c860c18&protocolId=cmy6xesmu000vl407nc722u83)正确展示 4 个访视。未修改生产业务、角色及执行版本。见[原入口](evidence/grant28/prod-before.png)和[指定版本](evidence/grant28/prod-version.png)。

旧入口只查草稿。修正后按优先级选择方案，显式版本缺失时不回退。只读时查看已有安排，需调整由有权人员主动新建。现有生产方案未绑定特征提取人员，不追认既往管理员归档为普通成员提交。

## 本机正式服务与浏览器

使用日常 19501、19502、PostgreSQL 和本机对象存储。Chrome 中两份真实登录会话。为避免改动原研究，新建仅用于软件测试的合成课题，使用两次允许窗口内的访视，未将其当作原课题四访视随访结果。样例与审批均为合成，不涉及真实患者及真实临床操作。

1. [管理员在方案准备核对补权](evidence/grant28/02-grant.png)。普通成员原缺受试者、数据、填写表单、上传原件及数据分析，管理查询返回 403。岐研 AI 文件授权原已具备。管理员明确课题组范围并确认，普通成员选定自己为归档与申请人，另一位在用租户管理员为独立审核人。由普通成员保存草稿与政策，管理员审核启用。
2. 由管理员建档、入组和启动采集。普通成员现场录入两张合成表单，分别从访视进入岐研 AI，核对并归档两个时点的 PNG、WAV、EEGLAB SET 与 SET/FDT。六次确认均返回 201。独立管理员逐份审核和锁定，两次完成访视返回 200。见[首次](evidence/grant28/0-verifyForms-start.png)、[复查](evidence/grant28/1-verifyForms-start.png)、[配套文件](evidence/grant28/1-eeg-receipt.png)。
3. [申请](evidence/grant28/pair-01-proposal.png)、[独立审核](evidence/grant28/pair-02-approve.png)、提取、[复算和放行](evidence/grant28/pair-03-check.png)、配对均成功。计算后的额外刷新等待超时，重新登录只读找回 paired 与[统计表](evidence/grant28/pair-04-paired.png)，未重复计算。
4. [管理与治理 → 用户与权限 → Study成员](evidence/grant28/revoke-2.png)撤回增补，原角色缺项恢复。普通成员再请求特征计划返回 403，管理员见人员受阻、计划失效，原件列表为空。未修改研究成员角色或授予管理员身份。
5. [仅带研究编号](evidence/grant28/default-study.png)和[直接指定版本](evidence/grant28/default-direct.png)均按后端内容逐字段核对，2 次访视一致且只读。主动新建再返回无写入。[录屏](evidence/grant28/default.webm)。另有离线多版本、中断、窄屏和原请求恢复测试。

## 合成信号复算

| 指标 | 首次 | 复查 | 复查减首次 |
|---|---:|---:|---:|
| 选区红色通道均值 | 139 | 142 | 3 |
| 稳态语音基频 Hz | 200 | 250 | 50 |
| 脑电频带功率 µV² | 8.000000179 | 17.99999984 | 9.999999656 |

分别读回本机合成样例，用 PNG 指定区域均值、PCM 频谱主峰、Cz 通道单边频谱 8–13 Hz 功率独立复算，绝对差小于 0.00001。每项 1 对，不估计样本标准差，不推断疗效。当前流程限批准的合成用途，不含临床特征有效性或多模态融合模型验收。

## 技术复核

本轮定向测试 193 项全部通过，含数据库事务回滚、原角色不变、跨组拒绝、同键重查、禁止自批、指定人员失效、恢复与版本选择。Vite 生产构建成功，存在分包大小提示。未发布本轮前后端，生产尚待复测。相关实现见[采集授权](../technical/feature-grants-1228.md)、[人员操作](../technical/feature-access-ui-1228.md)、[独立审批](../technical/feature-approval-sync-1228.md)和[执行准备选版](../technical/preparation-default-1228.md)。
