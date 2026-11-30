## 2026-11-30 · 研究机会、相关研究与来源继承（生产已发布）

生产 https://hub.pengxc.com 已完成准确数据库迁移与配对前后端发布：076a6f7 / hub-runtime-076a6f74-46438767577001。O01/O02研究机会→Q01名称/问题/领域预填与固定来源→建立研究/S01历史回看→同一Study授权H07简介，普通研究者、管理员与匿名读取的通用合成链已实测通过。真实提交丢响应后仅GET找回，课题/Study各一次创建；公开合成条目已撤回，1合成课题/研究及审计保留。

来源、版本、公开授权、权限与审计保留；未自动批准研究方案或启用真实采集。正式内容仍由管理员核对来源和公开授权后发布。匿名H07仍有/api/auth/me 401身份探测噪音，公开简介读取正常；P011既有断言留项不冒称全仓全绿。

[生产发布、恢复与真实域名验收](../testing/discovery-origin-production-2026-11-30.md)；本节为最新生产状态，以下本机/待生产描述保留为当时历史。

## 2026-11-30 · 当前补充：机会来源自动继承

原首期“尚未继承来源”的缺口现已补齐：O01/O02进入Q01预填并原子保存来源快照，换版/撤回与只读恢复均已验证，Q01/S01可回看。下方11月28日内容保留为首期历史，以[本轮来源继承规格](opportunity-project-origin-2026-11-30.md)及[验收记录](../testing/opportunity-project-origin-2026-11-30.md)为当前依据。生产未发布，AI评分和邮件订阅仍未实现。

## 2026-11-28 · O01研究机会与H07相关研究首期接入

O01正式模式使用人工审核发布的机会，搜索/分页/来源预览/O02详情/本人关注与正式课题创建入口；H07只展示显式授权研究简介，不再读本机演示课题或暴露私有执行入口。管理员在两页维护草稿、发布/撤回并逐项审计，入口由服务端capabilities判断。来源与数值未核对时不造评分或AI结论。

已在同一19501/19502本机合成环境实装并完成真实UI链、非管理员关注和提交丢响应只读恢复，24项测试与构建通过。生产尚未部署，原生200%缩放复验因控制通道不可用留项；课题来源自动继承、AI评分和邮件订阅不在首期。

[规格](o01-h07-implementation-2026-11-27.md) · [API](../technical/hub-discovery-api-2026-11-28.md) · [验收及留项](../testing/o01-h07-2026-11-28.md)。

# O01研究机会与H07相关研究：实现方案

日期：2026-11-27。范围：现有两页前后端落地，保留公共Shell及页面布局，不恢复历史任务，不部署生产。

## 现状与决策

O01当前含写死的机会、证据数、趋势和相关度；H07从浏览器演示存储读取本机课题。正式路由两页均为pending。现有Hub接口无机会或研究可发现摘要模型，不能直接复用Hub关注来扩大Study权限。

O01职责：浏览已人工审核发布的研究问题与证据来源，按关键词/关注筛选、分页、查看详情与保存关注，再进入现有正式研究课题创建。数值相关度、潜力评分、趋势和AI研判没有确定性来源时不展示伪造值。来源链接仅提供回查，不自动证明证据充分或使用权。

H07职责：浏览逐研究明确授权发布的简介，列表/关键词/分页/摘要回看；不返回内部Study ID、成员、受试者、患者数据或私有执行入口。管理员发布必须校验真实同租户/Hub研究，记录授权凭证；撤回后列表/详情立即停止公开。

管理端：两页内按服务端权限提供管理员维护面板，保存草稿/审核发布/撤回，版本冲突提示重读，逐项审计；不新增全局治理导航。本人关注与管理员发布是独立权限。

## 接口与数据

GET /api/hubs/:hubKey/opportunities?q&page&pageSize&followed；GET /opportunities/:id；PUT /opportunities/:id/follow {followed}。列表返回items,total,page,pageSize,calculatedAt，详情item。机会字段id,version,title,summary,question,gap,tags,evidence(label,url,accessedAt,validUntil),updatedAt,followed。

GET /api/hubs/:hubKey/related-studies?q&page&pageSize；GET /related-studies/:id。摘要字段id,version,title,summary,researchType,status,organization,contactUrl,evidence,updatedAt。来源过期或撤回不得继续显示。

GET/PUT /api/hubs/:hubKey/discovery-admin/:kind/:id，kind为opportunities/related-studies，另有管理列表；写入expectedVersion,action(save/publish/withdraw),payload,reason,studyId及authorizationRef。Study ID只用于受权管理，不进入发现投影。任何写入执行账号/租户/版本/Hub/来源与审计检查。

新增持久化schema采用显式候选SQL和RLS，复用现有账号与Study绑定，不读取临床行、不执行生产DDL。本机只进入19501/19502同一套正式模块装配，不新建常驻环境。生产启用须独立核对迁移与发布，未完成不称线上可用。

## UI/UE及验收

O01保留统计、筛选列表和右侧预览；H07沿用原列表。真实加载、空态、无筛选结果、403、404、重试和迟到响应分别呈现，不回退示例。正式创建目前不支持机会来源字段，不通过非法查询参数伪称已带入；先保持有效入口，来源继承若有合同扩展另记。

测试须覆盖租户隔离、匿名/普通研究者/管理员、草稿不可发现、发布/撤回/过期、关注持久化、版本冲突、摘要不泄密、源URL安全；真实API及Chrome桌面/手机截图录屏，保留前后布局，构建和相关单元集成测试。四层状态分别记录，生产与用户业务验收不冒签。
