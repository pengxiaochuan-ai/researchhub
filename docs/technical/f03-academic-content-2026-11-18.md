## 2026-12-29 · 生产资讯删除约束与独立复核

本次只应用 `server/academic-content/delete-v2.sql` 的两个 CHECK 和一个触发器函数。使用现有生产发布锁和数据库事务锁。未改业务记录、账号权限或可见范围。初次预检使用了最终封存前的清单摘要，在数据库连接前停止。改用上一次成功上传的配对清单后，分别完成[预演回滚](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/52511731357)、[提交及健康检查](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/52511884315)和[独立只读复核](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/52512171672)。

生产 13 个受管 schema 的结构指纹由 `bd833b31ab2a52896603dc570c3267f8` 变为 `6235c470718b09ee693e057940fd1a23`。受限事务可见 11 条内容、15 个版本和 46 条事件，三次核对一致。已验证强制行隔离、禁止物理删除、历史版本与事件只可追加、删除终态约束和回执触发器。保留新约束，应用回退也须保持生产新指纹。禁止复制开发库指纹。

数据库配置生效时复用原镜像。19:35:14 至 19:35:41 启动的 5 次公开资讯列表请求超过 6 秒采样上限。同期门户和匿名会话检查分别为 200 和 401。19:35:48 起探针连续 11 次取得列表 200，另一次独立请求也返回 200。接管期间的公开读取等待仍需评估。

应用配对版本 `hub-runtime-349652cf-52512358654001`。19:45:07 至 19:45:27 启动的另外 4 次公开列表请求同样超出 6 秒采样上限。19:45:34 起恢复 200，19:45:37 读到新门户。两次切换中的采样均未观察到 502 或 503，超时单独列为后续优化项。

# F03资讯与活动发布：接口、存储与运行

2026-11-18。对应已确认[F03 V0.2](../product/f03-academic-content-publishing-spec-2026-11-17.md)。当前本机合成三页已启用，同身份403保输入、换身份隐藏及详情读取失权后的按钮恢复均已补验。生产未部署，真实内容、学术准确性与权利由内容责任人提供。

## 2026-12-29 · 管理员删除资讯与活动

- 当前租户内有效且准入获批的租户管理员可删除草稿、已撤下和已发布的内容。管理列表经账号与数据库能力核验后返回 `canDelete`。增量迁移尚未执行时仍可使用原有列表及操作，删除入口隐藏，直接提交删除请求也不予执行。
- 管理路径 `POST /api/hubs/:hubKey/content-management/:id/deletions` 只接收 `baseRevision` 和 `requestKey`。管理员确认后，服务在同一事务中锁定记录、校验版本、清空当前交付指针和发布摘要校验值、设为 `deleted`、写入 `delete` 回执及审计。原请求重试返回同一回执。丢失响应可经原操作核对。
- 删除后从管理列表、计数及普通管理详情移除。P002、P011、成员目录、详情、公开动态来源和资料链接均只读取已发布版本。保留草稿、历史版本、首次发布时间、管理员历史及按本人核对的原操作回执。不能再编辑、发布或撤下。即使应用回退，数据库仍拒绝重新交付已删内容。不要物理删除或回退数据库约束。
- 沿用原 V1 建库脚本。对已有 V1、以及新建 V1 之后，单独执行 `server/academic-content/delete-v2.sql` 的事务迁移。先核对结构与防护，再预演回滚、按目标授权应用、复核结构。迁移只扩展状态、事件动作和终态约束，不改原记录。生产迁移和发布均需单独执行，不由业务服务自动迁移。

### 增量迁移与本机核验

- 在已有 19501 合成工作区、已配置核心依赖时，将 `RH_TEST_WORKSPACE_ROOT` 指向包含既有合成库身份清单的项目根。使用 `node scripts/f03-academic-delete-migration.mjs` 分别执行 `--check`、`--predict`、`--apply`、`--check`。该工具仅允许已核验的本机合成库，检查 V1 结构及回执，预演主动回滚。V2 迁移不重写 V1 的回执，重复执行先核验现有定义。
- 本机 2026-12-29 已核验预演回滚后仍为 V1，应用后为 V2。`node --test server/academic-content/*.test.mjs` 20 项通过。真实 PostgreSQL 事务回滚覆盖三种状态删除、目录和当前版本失效、权限和历史回看、旧编辑器带有匹配回执仍不可更新已删内容。未在生产执行数据库变更。

- 首次重载触发运行结构不匹配。通过只回滚的事务核对还原 V1 与重放 V2 的指纹后，更新本机启动配置并重载原 19501/19502。生产须独立测算并同步目标结构指纹，禁止复制本机值或跳过一致性检查。

## 页面与权限

- G02 `/pages/g02/?view=academic-content`：当前有效、role及isTenantAdmin均有效且F01获准的管理员维护。原治理总览只增加“资讯与活动”常用管理，不改变其他队列或计数。
- H01 `/pages/h01/?hubKey=lingshu-xinyu&section=updates`：新增摘要、分类/活动状态/标题摘要搜索目录、详情。原领域指标、图谱和获准论文来源块保留；此动态正文不作为文献自动入库或AI语料。
- P002第四屏：原共同体区域后最多3条已发布公开活动，服务端排序；无内容/读取失败分别显示，不补造活动。固定公开接口，即使浏览器已有成员Cookie也不交付成员资料。
- `contentId/type/phase/q`及管理端`status/page`仅接精确路由，登录返回不携带令牌或任意参数；H01一般页面继续公开，不扩大为全页受保护。

## 独立存储

`rh_academic.content`保存当前草稿、revision和当前发布指针；`version`是不可改固定发布版；`event`是不可改操作、原请求hash/键、回执和撤下理由。三个表FORCE RLS；原始JSON含内部权利及资料字段，只允许当前获准管理员直接读取。公开/成员读取走服务事务内固定租户、固定Hub、当前身份和白名单投影，不给应用角色开放原始表。

保存草稿不改前台发布指针；发布重新验证正文、来源、内容使用依据、活动条件字段和逐项资料依据，固定版本+指针+事件+审计同事务。撤下清交付指针、保留管理历史；资料key绑定固定版本，新版或撤下后旧key不可重解释。

复用授权锁和F01当前准入，管理员要求`role=tenant_admin`和`isTenantAdmin=true`，每次请求核active账号/租户/Hub及authVersion；不按邮箱或客户端角色兜底。所有读写禁缓存，资源跳转也重新核定。

## API

| 路径（均在`/api`下） | 行为 |
| --- | --- |
| `public/hubs/:hubKey/academic-content[/:id]` | 固定公开当前版；列表只回卡片元数据，不回正文/资源/权利 |
| `hubs/:hubKey/academic-content[/:id]` | 当前获准成员读取合法公开及成员当前版 |
| 上述详情`/:id/resources/:key` | 当前范围/发布版/自身依据通过后302原站；不抓取原站，不代理全文 |
| `hubs/:hubKey/content-management` GET/POST | 管理列表/创建仅标题草稿，默认members |
| 管理`/:id` GET/PATCH | 当前草稿详情/带baseRevision保存 |
| 管理`/:id/publications` POST | 一次发布核对后提交固定版本 |
| 管理`/:id/withdrawals` POST | 带原因撤下 |
| 管理`/:id/history` GET | 管理历史，不公开旧版本 |
| 管理`[/:id]/operations/:requestKey` GET | 原action/baseRevision/hash核定committed/unsubmitted/superseded；未知创建无id路径 |

列表支持type/phase/q和稳定cursor（绑定范围、身份、authVersion和筛选），上限20；管理列表status/type/q/page。门户仅event+portal排序+limit≤3。公开路径只在独立公开Controller标公共，成员/管理路径继续守门；错误不回数据库栈。

正文首期纯文本，React文本渲染；摘要首段确定性提取160字，可修改。来源链接和资料只支持有对应范围依据的HTTPS原站URL；不接受凭证、明显私网或危险协议。允许普通PDF页码片段；无后台Fetch。已有资产/来源引用需另接精确用途验证，首期未开放。明确起止时刻和北京时间；全天日期模式未开放。

写请求256KiB：本机入口仅对F03管理POST/PATCH安装定向JSON parser；独立research-runtime沿用已有全局256KiB、同源及JSON格式策略。两入口均显式注册三个Controller，不自动迁移或扫描旧任务。

## 恢复与维护

请求键由系统管理。未知写结果保存按actor绑定的原操作，先GET核原回执；确定未提交才允许显式原内容重试，不自动重放发布。superseded保原输入，取当前版本对照；冲突核对后仍需用户再次决定。浏览器刷新/关闭保留beforeunload；普通业务确认使用共享ConfirmDialog。

当前本机由既有`local-knowledge.mjs`启动，2026-11-18受控重载PID60760；该PID是验收时点记录，后续使用前以status核实。独立research-runtime仅临时19732验证后关闭，无新增常驻API或Worker。

迁移脚本`f03-academic-content-migration.mjs`要求显式prepare→predict整事务回滚→apply→check，仅限已防护合成目标；源hash与schema定义hash校验。schema删除会删除已发布内容和审计，不提供自动DROP回退。需要停交付时先由管理员撤下或停挂F03入口，保留表/历史；迁移、运行配置和真实内容发布分别验收。

[完整技术/业务证据](../testing/f03-academic-content-2026-11-18.md)；所有用户操作与反馈统一维护[手册F03专节](../product/用户验证与操作手册.md#f03--学术资讯通知与活动本机待用户验证)。

## 2026-11-18 · 本机PATCH来源兼容

F03独立http-policy对固定本机Hub草稿PATCH复用既有完整浏览器证明，补端口剥离Origin场景；全局session及生产同源不变。原请求不改写为POST，不新增来源白名单或权限。新PID68621为本轮验收时点；[故障及复验](../testing/f03-origin-patch-2026-11-18.md)，不是生产启用。
