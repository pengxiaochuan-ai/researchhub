# 配对研究的访视启动与原件登记复核

只对在方案中显式绑定提取参数和人员的研究生效。历史方案、非配对研究继续按原有权限与采集要求办理。

1. 在访视详情提示指定采集人的设备与采集参数，其他人员不展示配对归档捷径。方案中的人员账号不通过访视核验提示公开。启动操作在当前研究、受试者及方案绑定下重新读取配对计划和人员资格，资格失效时不新建启动记录。已有操作按原请求回执核对。
2. 岐研 AI 原件准备登记与最终确认都读取当前授权、参与状态与访视关联，按服务端文件检查结果核对指定采集人、独立审批人、原件格式（EEGLAB 须为单段 MAT v5）、尺寸、通道、采样率、位深和采样窗口。配对原件必须明确到访视。普通中间访视不强制套用两端的设备参数。
3. 限定同一租户、同一次访视、同一模态的原件归档。最终确认在写入前串行核查已登记原件。已提交的原确认请求仍按原回执重读，不触发重复登记。
4. 设备实物、校准实施、录音任务和导联设置无法全部由文件摘要证明。界面仅列出方案要求。质量测量、合格原件授权、独立审批、实际解码与放行仍须逐次完成。

验收覆盖参数与窗口边界、跨账号和审批人失权、重复登记与已完成请求重试、无新配置的旧版及非配对访视。浏览器证据和整链路结论以本轮总验收记录为准。

## 本机验证

2026-12-28 以合成配置回归 17 个测试文件，共 154 项通过。覆盖 V4 从基线读取同版参数、撤销审批权限后启动失败及原请求回执恢复、登记人不符、重复登记加锁顺序、MAT v7.3 与多段 EEG 拒绝、语音采样窗口偏移、访视列表和详情隐藏内部账号，以及 409 中文反馈。Vite 已完成 S09 组件语法转换。此记录不代替数据库、对象存储、浏览器或生产验收。

```sh
node --test server/research-execution/{visits,feature-capture,visit-originals,feature-personnel}.test.mjs \
  server/ai-agent/{session-media-ingests-dynamic,session-media-ingest-contract,session-media-ingest-native,session-media-inspection}.test.mjs \
  tests/{formal-capture-session,formal-capture-hook,visit-flow-presentation,visit-workflow-session,visit-workflow-transport,session-media-ingests-client,audio-media-client,eeglab-media-client,tongue-media-client}.test.mjs
```
