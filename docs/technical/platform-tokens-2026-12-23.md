# 平台 Token 管理 · 接入与运维

2026-12-23 · 版本 T01–T12。仅计量业务。参见 [ADR-0019](../decisions/0019-platform-token-scope.md) 和 [验收记录](../testing/platform-tokens-2026-12-23.md)。

## 部署和开通

1. 前端 Vite 构建包含 `pages/platform/index.html`，静态服务器映射 `/platform/login/` 和 `/platform/tokens/` 各子页。仅在正式 full 后端装配独立 `/api/platform`。沿用请求来源、请求体和站点限制，平台端独立校验身份。切换时临时会话服务不处理平台写请求。
2. 后端包须同时具备 `server/platform/`、`ops/platform-operator.mjs` 和 `ops/platform-identity.mjs`。运行版本要求 Node ≥22.13 且有 node:sqlite。Compose 以 node 用户将 `platform-identities` 持久卷挂在 `/var/lib/researchhub-platform`，目录独占 0700、身份文件 0600。首次部署应检查 UID、卷权限、备份恢复和时间同步，不可删除卷或将旧授权副本覆盖现有身份。开通前业务普通登录保持原状。无需修改科研库结构。
3. 核实具名管理员、可管租户、查看或调额或核销范围、本人在各租户的全部关联账号。先在每个目标部署按[本地操作人说明](../../server/platform/operator.md)办理专用审计账号，再按[平台身份说明](../../server/platform/auth.md)办理平台登录及第二因素。两条 CLI 均从受控标准输入读取，不在命令行、日志、工单或对话放密钥。无注册入口，无通用默认密码。账号和租户范围变更先撤会话，停用先撤平台身份或对应租户范围，再撤本地操作账号。
4. 在授权浏览器验证登录、当前身份、租户范围、G02 反向隔离以及撤销后的旧凭证。生产开通前不得复用合成身份或把旧运维临时授权转为常设账号。核销见[证据要求](../../server/platform/resolution.md)。停用或回退后核对尚未确认的操作号与审计，账本变更不随软件回退而撤销。

## 多租户登记

平台可直接管理本部署绑定的租户。只在需要管理其他已登记部署时配置 `HUB_PLATFORM_LINKS_FILE`，正式默认指向身份卷内独立的 `links.json`，文件归服务账号所有、0600。每对部署单独生成 32 随机字节作为密钥，按 64 位十六进制传递，通过受控部署通道配置。不得跨站复用。密钥轮换时先暂停该目标写入，核对未完成单号，双方同时换钥后再验证。不得把地址、密钥下发浏览器。

- 管理端文件中 `outgoing` 为数组，每项仅配置 `tenantId`、目标站点 `origin`（严格 HTTPS 源，无尾斜线）、`key`。
- 目标端文件中 `incoming` 包含本目标的 `key` 和 `actors`。每项设置 `actorId`（平台登录名）、`operatorId`、`permissions` 和 `excludeAccountIds`，获准核销者须包含全部本地关联账号。登录授权和目标映射取交集，任一侧收回即可拒绝。只可请求固定计量路径，不能传入数据库地址、登录 Cookie 或任意远程路径。
- 计量请求使用 HTTPS、签名、15 秒时间窗和一次性请求标识。在单实例内拒绝窗口内重放，跨重启的写去重由租户账本事务内操作号保障。无法读取的租户单独标注。多部署上线前用独立租户实测时间差、网络中断、授权收回与密钥轮换。

## 接口与回执

- 登录、退出和活动续期采用 POST，当前身份用 GET。仅在真实前台交互续期。只读接口包括 `/api/platform/tokens/tenants`、`tenants/{id}`、`records`、`reconciliations` 和 `operations/{key}?tenantId=…`。列表按时间和编号稳定排序，明细每页 15 条。日期过滤按北京时间。使用记录和预留记录分别呈现，不能相加当消费。
- 调额和核销分别在 `tenants/{id}/adjustments` 与 `tenants/{id}/reconciliations/{reservationId}` 追加 `/preview`、`/confirm`。预览只读。确认随原输入送回摘要和 UUID 操作号。调额数量采用 1 至 1,000,000,000 的整数字符串，原因不超过 200 字。只使用原净分配、非模拟用量、在途与待核对预留，核销数量由受控账本计算。
- 提交在租户授权与额度锁内重读授权、身份和余额，核销另锁原预留。写入分录与 `hub.platform.token.operation` 回执同事务。回查只对原登录主体及其当前可管租户生效。网络异常先查原操作，未查到不能推断未提交。仅同一操作号和相同内容可以重试。新版本冲突重新预览，历史分录保留。
