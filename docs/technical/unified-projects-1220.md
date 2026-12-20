# Q02 目录与 S01 概览读取约定

- 两个 Q02 地址和 P01 的课题区只读取 `GET /api/research-directory`。首页取 5 项，目录初始 20 项。按更新时间与稳定键降序，查询、分页和重读均使用同一投影。课题草稿按意向键标识，已关联及独立旧项目按执行项目键标识。账号、授权和筛选变化不拼接旧范围。
- `links.primary` 保持原契约。`links.design` 仅在同时具备活跃组角色、当前执行项目成员身份及方案工作区权限时返回。即使是租户管理员，方案服务仍检查真实成员身份。客户端验证同一组、执行项目和固定站内路径，草稿列表仍仅本人可见。
- `GET /api/research-directory/execution/:id?studyGroupId=…` 先校验旧入口，再复用现有租户目录投影，先按执行项目精确过滤再分页。仅当同组有可读正式绑定时返回 `linkedStudyId`。浏览器以 replace 打开正式概览，由正式服务再次鉴权。无可读绑定时不暴露正式研究信息，按权限返回 `counts` 中受试者、成员、任务、方案汇总。未提供的值显示暂不可用。
- `GET /api/research-studies/:id` 概览增加 `study.groupName`，区分 `capabilities.canOpenMembers` 和 `canOpenDesignWorkspace`。无效、跨组或撤权访问不回退到其他项目。未增加数据库迁移、写操作、席位或角色授权，不改变治理端审核权限。
