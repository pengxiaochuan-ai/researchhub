# 一级导航参数隔离验收 · 2026-12-03

状态：设计与代码独立复核完成，独立12项及root24项定向契约通过；目标环境和真实浏览器待验。

## 范围与验收标准

只修复一级导航继承上一页view及对象参数；G02对账→科研资产为原故障路径，五主模块与侧栏AI同类覆盖。固定DOM、React与旧代理一致，业务内goToPage上下文和A01严格校验保持。

| 层次 | 当前状态 | 所需证据 |
|---|---|---|
| 代码 | 独立复核12项、root24项通过 | 五值白名单、无query、React/固定侧栏阻断冒泡、原业务链接不变 |
| 配置/发布 | 生产待验 | 准确候选、发布回执、生产指针 |
| 真实执行 | 待浏览器 | 两角色五模块+侧栏AI、刷新/后退、业务上下文回归 |
| 使用结果 | 待实测 | 无非法view错误、原权限保持、截图录屏与无业务写 |

## 初审

已读platform-navigation、platform-shell、page-linking与React Shell。原goToPage无目的页区分地继承readContext(view等)，G02→A01拒绝与此一致。拟新增一级专用goToWorkspace比放松A01路由更直接；固定及React侧栏终止冒泡以避免document代理重复执行；旧side-ai代理使用净入口，其他业务AI卡片保持原行为。当前没有发现设计阻断。

本轮不扩展其他模块功能，不重新执行结算/补额、模型、邮件或患者数据流程。独立在隔离发布候选目录执行sidebar-navigation-context新5项、study-data-navigation原6项及governance-section-navigation原1项：12/12通过。覆盖原业务显式覆盖、同净首页不重复重载、采集研究/受试者/访视与安全返回；未触发业务写。root对应24项定向回归通过，构建5.33秒通过，既有chunk-size warning保留。真实浏览器/生产尚待证据，不称全仓全绿或生产已生效。

## 新增React集成测试独立复核

第五项实际打包Shell.jsx与原导航模块，在Node VM调用五主导航和AI助手的React回调；核对六个净地址及六次stopPropagation。独立执行通过，证明组件接线与导航契约，不能代替真实DOM、浏览器历史或生产页面验收。最初RED仅原2个故障用例，修后最终5个新增用例GREEN，不声称5个全都跑过RED。

首次较宽回归另有既有real-mode-route“registered pages 53 !== 52”失败。root执行逐字基线差分确认src/real-mode-route.js、该测试及platform-pages.json均与92cb基线相同，原测试未改；本轮不修页数硬编码，不宣称全仓全绿。详见[代码验收回执](evidence/sidebar-navigation-context-2026-12-03/code-validation.json)。

## 修前与生产基线

原修前脚本曾在AI01两个同data-page控件的strict匹配处中止；其中P01/H01地址已真实携带错误view，但不是完整五入口矩阵。保留原失败，不篡改raw；A01精确复现及修后结果待UI证据。

本轮已准确只读核对生产当前指针064b1e87／hub-runtime-064b1e87-47088771780001，manifest6f49375f、core2826、前后端镜像绑定与读前后指针一致；回执记录2026-12-03T11:45:50Z，0env/DB读取/服务写。它是修前基线，不能当成本轮已发布。见[基线回执](evidence/sidebar-navigation-context-2026-12-03/baseline-current-pointer.json)。
