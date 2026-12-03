# 一级导航参数隔离验收 · 2026-12-03

状态：已正式发布，生产真实导航与资产读取通过。仅验收本轮一级导航参数隔离，不代表全部模块功能或用户本人签收。

## 四层验收

| 层次 | 结论 | 实际证据 |
|---|---|---|
| 代码 | 通过 | 4导航文件、5新测试；独立12/root24项回归，合并构建5.34秒 |
| 配置/发布 | 通过 | fa84af69/run47126991519，Apply/公开浏览器/Finalize成功，Restore skipped |
| 真实执行 | 通过 | 生产两角色12目的地净URL/每次1导航/无gate，真实A01overview200 |
| 使用结果 | 本轮通过 | 等待资产加载消失/表体存在后统计列表可见，刷新/后退通过；原权限保持 |

## 生产结果

真实域名https://hub.pengxc.com；执行2026-12-03T15:39:57.103Z–15:40:23.700Z（北京时间23:39:57–23:40:23）。管理员和科研人员各从G02对账进入P01/H01/AI01/A01/G02及侧栏AI，共12目的地：URL无原view，每点击主框架导航恰1次、无不可用门禁。两身份A01真实`GET /api/research-assets/overview`200，等待“正在核对当前资产…”消失且tbody存在后截图；刷新/后退通过。实际截图当时总数分别32/13，只是该次授权快照，不作为固定常量。owner治理/对账读取403仍保持。

[原始成功矩阵](evidence/sidebar-navigation-context-2026-12-03/production-matrix-corrected/result.json) · [管理员截图](evidence/sidebar-navigation-context-2026-12-03/production-matrix-corrected/admin-assets.png) · [科研人员截图](evidence/sidebar-navigation-context-2026-12-03/production-matrix-corrected/owner-assets.png)。两原WebM、390截图及[生产视频6帧联系表](evidence/sidebar-navigation-context-2026-12-03/review/production-video-contact-sheet.png)已归档并实际查看；独立查看两桌面截图确认已加载统计/列表。390仅展示，不称隐藏侧栏点击通过；原生200%未测。0pageError/业务写/模型/邮件，不执行结算、补额或科研数据写入。

## 原因与代码回归

原goToPage无目的页区分继承readContext，G02 view进入A01触发严格门禁。新增仅五模块白名单的goToWorkspace；固定/React侧栏阻断冒泡，旧side-ai独立使用净入口，其余业务AI卡片及goToPage上下文不变。A01及登录安全返回校验不放松，原研究/受试者/访视上传与返回契约保持。

新5项含真实Shell.jsx与导航打包后的6个React回调接线；Node VM证明回调/净地址/阻断冒泡，真实DOM/历史另由上述浏览器举证。独立3组12/12、root定向24/24；仅原2故障用例跑RED→最终5项GREEN，不声称5项全跑过RED。合并构建5.34秒，既有chunk-size warning保留。[代码回执](evidence/sidebar-navigation-context-2026-12-03/code-validation.json)。

首次较宽回归有既有real-mode-route“registered pages53 !==52”失败；root逐字核对src/real-mode-route.js、原测试及platform-pages.json与92cb基线相同，未改旧测试，不称全仓全绿。

## 原失败与恢复历史

- 修前两driver有AI01双控件选择器误匹配，保留原raw；root精确点击A01后URL带view且gateVisible。该[修前结果](evidence/sidebar-navigation-context-2026-12-03/root-before-a01/result.json)的passed表示故障成功复现，不是修复通过。
- [首本机矩阵](evidence/sidebar-navigation-context-2026-12-03/local-matrix/result.json)在管理员桌面6项通过后点击390既有隐藏侧栏超时；修正driver只检查窄屏展示，[两角色本机12项](evidence/sidebar-navigation-context-2026-12-03/local-matrix-corrected/result.json)通过，未改产品布局。
- [首生产矩阵](evidence/sidebar-navigation-context-2026-12-03/production-matrix/result.json)误等不存在的旧catalog响应而超时，实际overview连续200；修正精确overview＋ready等待后用新输出目录完整通过。未改产品代码、未重放业务写，原失败/视频保留。
- 早期本机截图/抽帧有加载态，仅证明导航，未借其冒称资产数据通过；最终生产另有真实ready后截图。其他目标模块全业务功能、资产编辑/上传及用户本人签收不在本片验收内。

## 候选保全与正式发布

原FCC `fcc09e9cd9c6d33a3ec01f7dd023fe791f4b506d`只推分支未部署。准备期间生产已独立正式到6d1e29eb（run47104216940）；host当前指针与双镜像绑定已读回，原064b保留为更早历史，不作为下一次回退目标。[6d基线](evidence/sidebar-navigation-context-2026-12-03/active-baseline-6d.json)。

正常合并已上线6d到FCC，候选fa84af6955e65c7827e71f2abb82d1bdc8644937相对6d仅13路径（4runtime＋1test＋8docs）；FCC→fa四runtime及test逐字不变。六共享文档包含4冲突文档完整保留6d原文为suffix，只新增nav前缀，独立断言6/6。[合并审查回执](evidence/sidebar-navigation-context-2026-12-03/merged-candidate-review.json)。没有复制其他共享目录临时改动或回退已上线功能。

正式run47126991519/source fa84af69，tag `hub-runtime-fa84af69-47126991519001`；manifest `a32af1247be47d542635314d59a2a4b79fcd3c920cfec41587161606b5a4a210`，control `a8267ee50d5762da9b0bcd0c83ecc8035bee4136435ff5b909ebf804ad20eff7`。Seal/Apply/公开浏览器/Finalize成功，Restore skipped；Finalize2026-12-03T14:36:48Z。前后端按原流水线成对发布，本轮业务差额仅导航4文件；原core2826、DB fingerprint063c/digest66cb保持，迁移0，旧服务/历史任务保全。准确回退6d，未执行回退。

[发布身份](evidence/sidebar-navigation-context-2026-12-03/release/release-manifest-identity.json) · [Finalize](evidence/sidebar-navigation-context-2026-12-03/release/release-finalized.json) · [步骤结果](evidence/sidebar-navigation-context-2026-12-03/release/release-job-receipt.json)。后续主干集成仅定向文档/证据普通推送，不重发服务；不改发布策略或其他任务。

## 文档与Notion

本轮6个共享文档仅更新精确导航章节，2专项更新原页；product/testing索引复用原生子页，不重复新建。最终8文档＋2索引真实读回以[同步回执](evidence/sidebar-navigation-context-2026-12-03/notion-sync-receipt.json)为准：共享6页记本轮sectionSHA，2专项记完整sourceSHA，不将其他任务并发prepend误报为不一致。
