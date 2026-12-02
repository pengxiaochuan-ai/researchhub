# H01关注与分享 · 子任务验收

当前仅本机19501已实现验证；生产owner单次login201和GET200/false，无生产关注写入或发布。

- 根因：页头配置把真实两个动作统一变为禁用占位，后端现有GET/PUT关注服务无需新增接口或schema。
- 修改：src/h01-actions.js；src/platform-shell.js仅新增3 imports、H01动作正常标签和页头挂载；不改变其他页面布局或权限。
- 单元：tests/h01-actions.test.mjs 9项PASS，覆盖真实态、读失败、匿名、换身份/版本、dispose迟到、写丢响应GET恢复、分享私参剥离。
- 实际HTTP：owner/admin分别读写读、恢复原值；匿名401、未知Hub403通过。无新增业务数据或角色。
- 真实浏览器：owner关注刷新/取消/恢复、真实clipboard、提交后主动丢响应仅GET恢复、匿名登录按钮；admin390px手动复制链接与503恢复通过；非法Hub分享不抛页面异常。PNG/WebM已保存，shared.png已实际打开查看。
- 保留限制：旧server/hub/controller.test.mjs测试登录缺Origin返回403（断言旧201失败），本轮另用准确Origin完成实际HTTP验证。CDP scale2截图非原生200%；无全仓测试全绿声明；build由主循环统一执行；未改旧测试掩盖失败。

证据位于 [证据目录](evidence/h01-follow-share-2026-12-02/result.json)，含两个角色录屏、读失败/写未知/剪贴板拒绝、私有参数剥离测试与生产只读状态。

追加超时验证：仅H01 GET/PUT各带独立20秒AbortSignal，8项单元/契约/真实abort测试通过。19501真实Chrome将follow GET悬挂，不发业务写入，20.799秒后页头从核对中恢复为“核对关注状态”，PNG/WebM与timeout-result.json留存；不永久checking，不将超时认作未关注。

分享路由复核：实际H01可分享section白名单限定assets/updates，移除原不合法分类；9项测试通过；首次匿名Chrome未找到updates页头分享按钮，登录下原状态反馈等待超时；独立读取真实clipboard确认已复制包含section=updates的正确URL，header重挂/反馈边界单独记录，不称全部updates交互验收通过。

## 同轮H01生命周期修复（最新）

assets根main稳定，不受身份切换替换；updates中AcademicDirectory身份key变化替换整个main，确实会移除注入页头。现仅在新h01-actions的H01专用observer复用原header到新main，不移除身份key、不改变私有内容清理、不改其他页面；已connected不重核，attach一次重核，另有新header/路径或hub变化清理旧控制器。写入期间的refresh合并到finally一次只读核对，disposed控制器不再发新请求。

10项测试PASS。真实Chrome overview/assets/updates×owner/匿名六组检查均单页头、实际clipboard正确、反馈保留；owner follow GET分别1/1/2（updates重挂后额外一次），匿名均0，无刷新环。原updates失败保留为修复前证据，最新以lifecycle-result.json与六张截图/录屏为准；无业务写入。本机原完整关注/取消/丢响应GET-only/clipboard路径随后重新通过，恢复原状态。生产仍由主循环发布及验收。

## 生产真实验收（最新）

主循环确认46874722715成对发布finalize成功，source a54dc7fb710da583bd52cf34be0c0b419afc6642后，在https://hub.pengxc.com执行真实关注/分享主链通过：原follow=false，关注→刷新持久→取消恢复→真实提交丢响应→仅GET核对无重复PUT→恢复false，4PUT均含明确操作和恢复；实际clipboard为当前领域入口，匿名可登录后关注。无模型/邮件或第三方发送。

production三页头overview/assets/updates×owner/匿名六矩阵通过：每页单header、真实剪贴板URL/反馈保持；owner follow GET1/1/2，匿名0/0/0，无循环、无业务写。生产overview/updates/assets三张关键截图已实际打开查看；原始WebM保留。科研资产内容数量由该专项验收，不以本矩阵页头正常冒充已发布成果。

[生产结果](evidence/h01-follow-share-2026-12-02/production/acceptance.json)；生产PNG/WebM位于同目录，未覆盖本机证据。
