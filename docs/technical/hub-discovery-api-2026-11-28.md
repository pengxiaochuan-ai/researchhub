## 2026-11-30 · 研究机会、相关研究与来源继承（生产已发布）

生产 https://hub.pengxc.com 已完成准确数据库迁移与配对前后端发布：076a6f7 / hub-runtime-076a6f74-46438767577001。O01/O02研究机会→Q01名称/问题/领域预填与固定来源→建立研究/S01历史回看→同一Study授权H07简介，普通研究者、管理员与匿名读取的通用合成链已实测通过。真实提交丢响应后仅GET找回，课题/Study各一次创建；公开合成条目已撤回，1合成课题/研究及审计保留。

来源、版本、公开授权、权限与审计保留；未自动批准研究方案或启用真实采集。正式内容仍由管理员核对来源和公开授权后发布。匿名H07仍有/api/auth/me 401身份探测噪音，公开简介读取正常；P011既有断言留项不冒称全仓全绿。

[生产发布、恢复与真实域名验收](../testing/discovery-origin-production-2026-11-30.md)；本节为最新生产状态，以下本机/待生产描述保留为当时历史。

# 研究机会与相关研究接口

日期：2026-11-28。业务规格见 ../product/o01-h07-implementation-2026-11-27.md。O01/H07共用server/hub-discovery；O02为同源机会详情，不再展示旧资助示例。

| 方法与相对路径（前缀/api/hubs/:hubKey） | 消费端 | 权限与结果 |
| --- | --- | --- |
| GET /opportunities | O01 | 有效发布版本；q/page/pageSize<=50，followed=true需当前身份 |
| GET /opportunities/:id | O01预览/O02 | 当前可发现版本，否则404 |
| PUT /opportunities/:id/follow | O01/O02 | 当前有效账号，仅修改本人关注；body仅followed:boolean |
| GET /related-studies | H07 | 仅显式授权发布的摘要，q/page/pageSize |
| GET /related-studies/:id | H07 | 白名单公开摘要，不返回私有Study标识或执行入口 |
| GET /discovery-admin/:kind | 两页维护区 | fresh isTenantAdmin与已批准准入；列表含草稿/撤回 |
| GET /discovery-admin/:kind/:id | 两页维护区 | 同上；返回版本及授权记录 |
| PUT /discovery-admin/:kind/:id | 两页维护区 | expectedVersion+action(save/publish/withdraw)+payload+reason+studyId/authorizationRef |

kind只允许opportunities/related-studies。列表返回items,total,page,pageSize,calculatedAt,capabilities.manage；详情返回item。机会字段title,summary,question,gap,tags,evidence,version,updatedAt,followed；摘要字段title,summary,researchType,status,organization,contactUrl,tags,evidence,version,updatedAt。

evidence包含label、HTTPS url、accessedAt与可选validUntil，拒绝含凭证URL；授权引用要求confirmed=true、statement、HTTPS referenceUrl。人工原创研究问题与简介的来源/公开依据由发布者核对；接口不自动证明外部证据质量，不抓取外部资料，不调用模型。

## 事务与权限

所有响应no-store。普通GET仅投影有效published行，来源过期、撤回、关联Study失效时停止返回；关注不扩大公开范围或Study权限。写操作必须同源Origin和X-ResearchHub-Request:session-v1，限128KiB；身份/租户/认证版本在事务内重新核对，管理员身份不按邮箱或展示名推导。

保存已发布内容会转草稿并停止可发现，需重新核对发布。写入按tenant/hub/kind/id advisory lock及版本CAS串行；管理员内容更新用FOR UPDATE，普通关注使用同key advisory lock+只读SELECT，不授予entry更新权限。审计逐项保存actor/authVersion/action/reason/version/snapshot；不物理删除旧审计。

关联Study只在管理员维护端传递，校验rh_research.study_binding、research_project、study_group在同租户同Hub且active。公开摘要的授权独立于Hub关注、课题成员和浏览器演示数据。study_visible为只返回boolean的固定search_path SECURITY DEFINER函数，PUBLIC不可执行，只允许应用角色；管理员或已有明确published授权条目才可查询。生产执行前须核验函数owner/RLS权限，不能盲目照搬本机特权角色。

## 装配与迁移

同一createHubDiscoveryController已装入scripts/local-knowledge.mjs及server/research-runtime/main.mjs(full profile)，复用各自Hub原有事务/会话服务。可选身份由原服务端session.authenticate解析Cookie，不信客户端账号字段；匿名公共读取保持匿名。未安装时返回503 DISCOVERY_NOT_CONFIGURED，不返回伪空成功。

候选SQL：server/hub-discovery/schema.sql，新增rh_hub_discovery.entry/follow/audit、索引、RLS及三个辅助函数，无现有临床表结构更改。本轮仅在明确受guard保护的wp01_test_full_baseline本机合成库安装并复用19501/19502。生产尚未安装/发布，须独立审查迁移、函数owner、数据库指纹和正式运行配置。

## 当前边界

机会为人工维护发布，不自动生成AI判断、潜力分、相关度或趋势；没有邮件订阅发送。2026-11-30已补齐形成课题的引用传递、预填及不可改来源快照，详见[来源继承API](opportunity-project-origin-api-2026-11-30.md)；生产迁移/发布仍未执行。列表按事务内有效性后置过滤分页，未做大数据量性能承诺。

条目撤回、已记录来源到期及关联Study状态在每次读取重新核验，页面回焦点/联网/身份变化会清旧内容并重读；不是实时推送系统。请求结果不确定时只读核对原固定ID，不自动重放保存或发布。

维护入口读取服务端capabilities.manage，不通过401/403试探管理员接口。外部链接的撤稿或授权变更不具备自动监听；管理员需根据来源变化重新核对并撤回，不能把HTTPS链接或一次勾选当作永久授权证明。
