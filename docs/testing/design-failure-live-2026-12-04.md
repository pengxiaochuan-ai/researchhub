# 研究设计一次真实取证与免费反例修补（2026-12-04）

范围：用户批准原本机admin/原会话/当前Study，最多1新任务、1次真实Provider、0.50元；已执行完，仅后续免费定位与修补。既有两笔验收账本、旧失败/合成fixture均保留，不充值/自动续额/增加权限，不发布。

## 实际执行与费用

会话cmx8t7aix000hlue835ouxrsh，新job cmx9448610006luxyfmtl2tns。OpenCode2.4.3、persisted-final、DeepSeek-v4-pro、Provider HTTP200、4130/801/4931输入/输出/总Token。真实started/completed/sealed各1、unknown0、同attempt、usedMock=false；原生预留已结算，accountUsed仅增加4931，原12288预留与账号/租户分配不变。

2026-12-04 14:43 UTC核[官方人民币价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)：取最高缓存未命中输入9元/百万与输出27元/百万，费用上界0.058797元；发送前最坏输入上界计算0.394146元，均低于0.50元。只更新费用核价有效期至16:00 UTC，过期仍拒绝；不涉及未封顶业务的正常规则。

## 真实触发句与修补

原始拒因format/options.0.controls，已绑定方法尾注“；参考M1。”重复写进定性正文。仅在本项methodIds已验证后规范化完整末尾参考/参见尾注，系统仍从methodIds渲染引用；未知/错配/跨项/正文编号/URL/额外正文/空正文均拒绝。

同份完整raw免费重放继续揭示quantity/options.2.controls的“time zero、基线窗口”。仅在含M6的本option将这个确切方法列表词组的time zero译为时间起点；数字、例数、评分、zero%/zero例/zero events仍拒绝。两项均先红后绿，原raw/proposalHash/Skill与来源marker保持，未将规范化扩大到通用数值解析器。

重新核当前管理员本人、Study/Skill及6来源、完整rawSHA后，整个原返回免费重放accepted=true，形成5类设计适用/偏倚/控制/限制、M1/M5/M6方法依据及1个资料例证。重放结果只在受控本机诊断文件中，不写assistant、不将旧failed升级，不等同新真实问答或专业验收通过。

## 测试与浏览器

静态交付候选124项定向测试通过（路由/方法/当前授权/原生执行与计费/失败取证/重放/预算/EEG等），Vite构建5.13秒通过，保留既有chunk警告。实际专用PG＋私有MinIO读出同密文，服务端诊断和CLI均使用同原文SHA，默认响应无原文、显式导出0600，不新增模型或任务。

最新本机19501/19502已加载修补：原admin原会话真实Chrome刷新、failed和问题保留、输入可编辑、普通问答无EEG提示、pageerror=0，截图和WebM已留存。只读最终PG核1新job/1Provider/1取证，175旧queued ID/status/attempt不变，原历史failed无assistant。

首次脚本漏传kbIds导致入队前403，真实同key jobs/messages=0；保留原意向和403回执，经只读核对，以同key仅补kbIds:[]完成一次人工纠正。未把403算模型失败、未重发已执行模型；所有后续仅GET恢复与免费诊断。

## 四层状态与下一项

代码已实现、本机已启用、真实取证请求已执行；修补后的完整已知raw免费重放通过，但没有新模型业务回答交付，生产未发布。原failed及未捕获的历史失败保持。下一项建议另行批准一次有界新问题/新任务，走浏览器发送→回答阅读→引用依据回看→刷新，验收真实新交付与科研可用性；本轮不再付费调用。

[脱敏证据](evidence/design-failure-live-20261204/verification.json) · [实施规格](../technical/design-failure-capture-2026-12-04.md)
