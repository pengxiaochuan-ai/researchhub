# O01/H07与机会来源继承 · 生产成套发布验收 · 2026-11-30

状态：数据库、配对前后端、真实域名三身份通用合成链及最终只读审计核验全部完成。用户已授权审查并成套发布，本轮不再请求重复确认。

## 本轮范围与版本

- 基线：68ad3ecf / hub-runtime-68ad3ecf-46416354688001，保留已上线密码找回与门户品牌改动。
- 应用候选：076a6f747fc2b31a0e5285e8e22eb0b86bcc8c5b，O01/O02/H07、Q01/S01来源继承及正式runtime装配；不发布共享工作区其他改动。
- 生产域名：https://hub.pengxc.com；数据库仅独立researchhub，现有租户与正式权限，未建立第二个常驻环境。
- 数据库：三张发现表+RLS与授权可见函数；课题意向新增nullable机会来源及不可改触发器，无业务数据更新。

## 数据库真实执行

1. 回滚预测46421574138成功，44条已有课题保持；6种无效发布授权拒绝，表隔离与函数权限符合受审契约。
2. 首次正式迁移46430968587在备份阶段失败：主机pg_dump13.23与RDS18.3不兼容。只读核对46431827865证明没有执行DDL、旧结构/原服务保持，原失败目录与零字节dump保留。
3. 官方18.3客户端预取失败，无数据库/服务变更。46435133881验证已有18.7客户端完整镜像ID与官方amd64配置一致，复用该不可变镜像，未新启数据库服务或更换主机客户端。
4. 显式恢复46438021203成功；19项脚本测试、旧回执与实时catalog核对后，在固定-v2目录独立执行。备份46,129,380字节，sha256=9924d51eb88a7a57edcd3d87e796da74b9d312ca456b3a58f928ef3d3d268ba8，全归档只读解压验证通过，备份内容留在生产私有目录。
5. 单事务提交后指纹063c4645c92a84fc68b240a12d49c4a8；配置仅变更HUB_SCHEMA_FINGERPRINT/HUB_MANAGED_SCHEMAS，原API镜像兼容重启、门户200，历史任务已检查、其他容器不变。

SQL SHA256：76d43d4e2401d65e0e6d09f19f6fcc269b1945865ef61cb375447d28a1bda6c8。迁移前指纹895dadbcc49134d4fde59ddaacedf242。[迁移回执](evidence/discovery-origin-production-2026-11-30/migration-receipt.json)。

## 配对发布

统一发布工作流46438767577；两端重新构建，私有core沿现行版本，无模型/邮件/历史Worker功能开关调整。发布digest66cb696ab2a2ed939c01a6593cbcc3a7441f90d17e1c4b7dbbb36d966904191b，审核路径仅本功能迁移/SQL与受审operator。

最终pair：hub-runtime-076a6f74-46438767577001；两端source076a6f747fc2b31a0e5285e8e22eb0b86bcc8c5b；上传并绑定清单SHA88b0afbf73f69703ed7c2bd2458df5ef5470ac6decab1313d6d8db3d14443491（collect阶段SHA为前置临时值，不作为最终产物）。2026-11-30 22:30:52（北京时间）finalize成功，真实浏览器smoke通过；API401为无会话身份端点的正常验证，门户与公开数据200。其他服务和历史任务保持。[构建身份](evidence/discovery-origin-production-2026-11-30/release-manifest-identity.json) · [最终回执](evidence/discovery-origin-production-2026-11-30/release-finalize-receipt.json)。

## 真实域名业务验收

2026-11-30 22:50:08–22:50:28（北京时间），同一具名合成案例SYNTHETIC-discovery-origin-131d7506完成9阶段：

| 身份/环节 | 实际结果 |
|---|---|
| 管理员发布研究机会 | 同页维护、来源与公开授权、明确发布成功 |
| 研究者O01/O02→Q01 | 名称/问题/领域预填，PICO/研究类型无可靠对应时留空，手工编辑保留 |
| 保存响应丢失 | 真正提交后主动中断响应，仅GET找回原课题，课题POST=1 |
| 刷新、编辑与管理员回看 | 来源版本/问题/缺口/hash未被后续编辑改写，普通账号维护403 |
| 准备研究与S01 | 同一课题建立1个Study，Study POST=1，研究概览可展开创建时来源 |
| 管理员为同一Study授权H07简介 | 显式来源和公开授权后发布成功 |
| 匿名和普通研究者查看H07 | 公开投影不含私有Study/执行项目标识或执行链接；私有课题读取401 |
| 关注、刷新、取消 | 状态持久化，最后取消关注 |
| 撤回与历史回看 | 两公开合成条目UI撤回、匿名再读404，Q01/S01历史来源仍可回看 |

[实际请求及结果](evidence/discovery-origin-production-2026-11-30/SYNTHETIC-discovery-origin-131d7506/result.json)。截图、原始WebM录屏在同目录；Q01/S01/H07已实际打开核对，正文与来源可读。全过程0范围外写、0pageerror、0模型/邮件调用；不是Mock提交或本机结果冒充线上。

保留1合成课题rh-project-6dfb7fd0-f4ca-46fd-a643-0e9b9b16c5b3、1合成Study rh-study-43ce94e3-3357-43fd-b1e2-cc68cd8bc395及审计，不启用研究方案。公开列表无合成条目；正式内容由管理员核对真实来源和授权后发布。

无患者资料、不调用模型、不发邮件，不自动批准研究方案或开采集。合成项目/Study及审计留存，公开合成条目验后撤回。

## 检查与限制

- 专项后端35项与迁移operator19项通过，生产前端构建通过。前端67项中66通过；P011页数/路由台账1项失败已在原生产基线复现，本轮未削弱测试或扩改该页。
- 真实域名三身份业务链已执行；真实课题内容/临床效果不在本轮软件发布验收范围。
- 回滚应用只回退成对镜像，保留新增schema/来源数据及新指纹；不恢复旧指纹，不删除审计。遇未知结果先核对原回执，不重复DDL或POST。

### 控制台与已知留项

原始控制台两条错误原样保留，未改为零：owner的ERR_FAILED来自主动丢弃保存响应；匿名401经独立只读H07复核，确切URL为/api/auth/me身份探测，公开简介正常读取，不能归因为私有课题权限负例。该探测噪音尚未处理；本轮不改变全局身份策略/路由分类。[只读复核](evidence/discovery-origin-production-2026-11-30/anonymous-h07-readonly.json)。无JS页面异常。P011既有断言失败继续明确保留。

## 最终只读核验（46449237239）

准确pair/manifest/结构指纹均匹配；新entry/follow/audit三表全部RLS+FORCE，owner为获准研究库owner，应用角色未扩权。两条合成公开项withdrawn，各publish/withdraw审计一次；关注两次审计，最终false。来源version1且snapshotHash重新计算匹配，撤回后保留；Study绑定唯一。

操作回执与业务审计实核恰为intent.create1、intent.update1、study.create1。一次正常编辑不属于重复创建；前置只读检查曾误要求所有operation总数2，已纠正该检查并用合法三操作、重复create、重复study、缺失audit等fixture验证，未修改线上业务记录或重发写请求。

原配置与首轮私有备份中的五项激活配置逐值一致；实际运行分别为standard、paidAI=true、knowledge-chat/knowledge-import workers、embedding=service、mail=smtp-registration。不是根据构建manifest历史默认false推测运行状态。未清账本、未禁用功能，实际本轮0模型/邮件调用。只读核验写入0，容器身份保全。[最终只读回执](evidence/discovery-origin-production-2026-11-30/post-release-readonly.json)。

本轮按用户要求完成代为验收，无需重复确认软件执行结果；真实课题对外发布的内容与临床专业结论仍由研究团队负责审核。产品living spec、版本、两份手册、API、部署与验收文档同步；Notion既有10页更新并回读，回执见同目录notion-sync-receipt.json。
