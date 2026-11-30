## 2026-11-30 · 研究机会、相关研究与来源继承（生产已发布）

生产 https://hub.pengxc.com 已完成准确数据库迁移与配对前后端发布：076a6f7 / hub-runtime-076a6f74-46438767577001。O01/O02研究机会→Q01名称/问题/领域预填与固定来源→建立研究/S01历史回看→同一Study授权H07简介，普通研究者、管理员与匿名读取的通用合成链已实测通过。真实提交丢响应后仅GET找回，课题/Study各一次创建；公开合成条目已撤回，1合成课题/研究及审计保留。

来源、版本、公开授权、权限与审计保留；未自动批准研究方案或启用真实采集。正式内容仍由管理员核对来源和公开授权后发布。匿名H07仍有/api/auth/me 401身份探测噪音，公开简介读取正常；P011既有断言留项不冒称全仓全绿。

[生产发布、恢复与真实域名验收](../testing/discovery-origin-production-2026-11-30.md)；本节为最新生产状态，以下本机/待生产描述保留为当时历史。

# 研究机会来源继承：接口与存储

范围：[产品规格](../product/opportunity-project-origin-2026-11-30.md)。复用既有课题API及统一事务，不新增旧系统HTTP转发或本机专用业务实现。

## 契约

O01/O02入口：`/pages/q01/?researchCreation=1&sourceHubKey=...&sourceOpportunityId=...&sourceOpportunityVersion=...`。三个来源参数必须齐全、唯一，版本为正安全整数；不得与projectIntentId混用。URL仅定位，不携带正文或可信快照。O01→O02及快照回链保留实际Hub。

`POST /api/research-projects`在既有requestKey/title/question/researchType/hubKey/pico外，新增可选：

```json
{"sourceOpportunity":{"hubKey":"lingshu-xinyu","opportunityId":"synthetic-example","version":1}}
```

首次创建的hubKey须与来源Hub一致；其余课题字段允许研究者修改。客户端不得提供opportunityOrigin快照或在sourceOpportunity中夹带原始正文。PATCH不接受sourceOpportunity或opportunityOrigin。无来源请求兼容旧结构，缺少迁移时不影响普通创建；有来源请求明确503，不丢弃来源继续创建。

课题标准列表、详情、overview.project与原创建/编辑/建立研究回执增加`opportunityOrigin`（无来源时null）。快照字段：schema、hubKey、hubName、opportunityId、version、title、question、summary、gap、tags、evidence、capturedAt、snapshotHash。snapshotHash按既有规范化JSON SHA-256生成，不由LLM生成。字段只在现有课题权限内返回，目录卡片沿用原链接，不重复展开快照。

## 资格与恢复

首次创建在原授权锁和当前身份/准入检查后，使用与discovery发布/撤回相同的资源advisory lock，核对当前同租户Hub、公开状态、展示授权、来源时效和版本；快照、课题、审计和幂等回执同事务提交。来源核对失败不留下半个课题。已提交的同键重放先于来源重核，来源后来撤回也不会把原成功误作失败或重复新建。

业务错误沿用`{code,message}`：400非法引用/来源与领域不一致/客户端伪造；409 RESEARCH_OPPORTUNITY_VERSION_CHANGED、RESEARCH_OPPORTUNITY_UNAVAILABLE、RESEARCH_OPPORTUNITY_EVIDENCE_EXPIRED；503 RESEARCH_OPPORTUNITY_ORIGIN_UNAVAILABLE。登录、权限、课题版本及回执校验继续沿用原规则。来源不可用统一409，不提供可探测私有存在性的差异信息。

Q01的来源恢复范围由Hub/id/version派生，普通新建保留既有new键；sessionStorage仍只保存不透明操作证明，不落存快照或表单全文。明确采用新版时切换来源引用、URL及恢复范围，保留当前填写；busy、unknown或已有待核定证明时不能切换。丢响应先GET原receipt找回；明确重试仍带原引用、原请求键和精确哈希，不自动重放。

## 迁移

候选：`server/research-studies/opportunity-origin-migration.sql`。只增加rh_research.project_intent.opportunity_origin nullable jsonb，以及SECURITY INVOKER不可变比较函数/UPDATE触发器；固定search_path=pg_catalog，PUBLIC和aisci_app无函数EXECUTE，不新增GRANT，不改public结构或既有RLS。

只在原本机19501/19502的guarded wp01_test_full_baseline应用。安装前断言列/函数/触发器均不存在，拒绝未知漂移；原151行不填造历史来源。迁移SHA-256为773b93004c94492bb3e12627f0287c34e5fedc16b1922e75201eca9019c56059。真实PG验证应用角色替换/删除来源均23514、跨租户0行、原创建/编辑/建立研究审计与快照哈希一致。

生产未迁移/发布，需按既有数据库指纹及正式迁移链独立审查。启动不执行DDL；代码回滚时保留已留存来源，不自动删除列、触发器或历史数据。来源快照不证明外部论文永不过期、机会仍公开或科学结论成立，当前机会读取仍按原公开资格控制。
