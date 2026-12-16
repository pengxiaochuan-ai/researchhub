# 研究设计 Skill：生产有界复验与回看恢复（2026-12-17）

## 边界与实际任务

用户仅增1替代任务，本轮累计最多2任务（含前一乱码失败）、最多1实际模型请求、累计不超过0.50元，不再调额度/充值/自动重试。正确问题：“请梳理针灸干预情志病研究常见的研究设计，并列出可回看的资料来源”。原乱码任务cmxqa18iy0005la07j7iq8xhx模型前失败、用量0，完整保留，不当作正常中文检索结果。

替代session cmxq3fjsw0013qq07lrwoekcx；job cmxqbc0f0000hla07wfe86a8l；assistant cmxqbcf2l000ola076f3s9jvi。UTF8私有文件＋curl --data-binary逐字节核对后唯一POST，中文真实存储无误，completed。后续全部GET回看，没有新job/Provider请求；不回填或改写旧failed。

## 四层证据

| 层级 | 结果 | 证据与边界 |
|---|---|---|
| 代码 | 通过 | 独立revalidateRead仅回看使用；发布revalidate/锁、Skill/来源/输出/方法hash及原账号授权均保持。正式与本机均显式装配，缺依赖/撤权/篡改fail closed。 |
| 目标配置 | 已发布 | a42c152；Actions49845183841成对apply/finalize/公开浏览器/发布缓存维护success，保留main既有H01/H07改动、旧服务与账本。无DDL/新表权限/云资源。 |
| 真实执行 | 通过 | OpenCode2.4.3、persisted-final、providerCalls1，DeepSeek v4-pro；选中doubao-medical-protocol-design v1。真实prompt/response/input hashes保存在原provenance。6条当前registry来源，M1–M6方法依据；原任务读取current。 |
| 用户结果 | 技术交付恢复；专业有限 | 回答具备五类条件/偏倚/局限及可回看RCT例证；六个方法链接与六份来源详情可见，刷新保留。独立内容复核未发现数值/疗效编造或例证归属错误；领域常见性与横断面绝对措辞仍P2，不能代签完整领域综述或用户专业验收。 |

## 回看误拦根因及修复

正式chat.current只要tx存在就选择assertHubPublicationSources，其source_registry FOR SHARE和PMC FOR UPDATE属于elevated最终提交，需UPDATE表权限。design.project实际运行于原生withCurrentKnowledgeRead的app事务，该角色没有对应UPDATE权限。原Mock以空revalidate替代，未覆盖真实权限差异。

专用合成库wp01_test_full_baseline以真实app角色：同一6条registry来源的assertCurrentAiSources成功；题名篡改拒绝；错误调用publication锁报真实PG42501。PMC仅SELECT grant另行只读核对，未把本批registry来源试验扩大为PMC实执行。红测试复现restricted，修补后40项Skill/执行/路由/预算测试和独立7项复核通过，构建5.04s。旧完整agent-retrieval测试在静态归档路径因旧相对依赖无法导入，未计为通过；具名PG脚本使用同一固定core Prisma，避免跨副本SQL参数不兼容。

修复只给适配器增加revalidateRead，在原当前授权事务调用assertCurrentAiSources；不为读取增加UPDATE、不用elevated读取绕过，不改执行/发布/失败诊断校验。输出/方法/runtime/examples篡改、缺读回调、来源拒绝、Skill撤权均仍restricted。生产相同任务在修补前restricted，修补后current；未再调用模型。

## 费用与配额

实际输入4130、输出818、总4948，真实usage.callCount1/usedMock=false。按本轮已核最高输入9、输出27元/百万Token，保守上界4130×9＋818×27=59256 micro CNY=0.059256元，低于0.50元。原生usage.costEstimate=0.017298是内部配置估计，不冒充Provider实收或用它替代核价守门。

请求原生封存maxCostMicroCny500000、maxOutputTokens1536；inputHash=c5032b52ce457b70bf7ac4edf798fb28024fa4485aeae08f9097161f54d14fc1；发送前核价窗口有效（截至2026-12-16T17:00:00Z）。模型输入预估整次费用上界394146 micro，准入通过。付费完成后所有修补/GET/浏览器均0调用。

管理员used259045→263993，历史reserved24576保持；owner有效52753与tenant总分配613034保持，无本轮追加额度或对账操作。原32000调拨已在前序获批执行，本次不再触碰。

## 真实浏览器范围与证据留存

生产直连Chromium及IAB在本机发生TLS超时；curl验证TLS正常。浏览器使用真实Chrome、原生产域名、实际登录鉴权、原样live响应的curl网络转发，不Mock响应、不忽略TLS/来源校验，不更改DOM业务逻辑。拦截器拒绝所有非鉴权写操作，未触发新模型。不能将这一结果冒称本机浏览器直连网络通过。

1440/390视口真实页面截图、录屏留存；显示设计建议/方法链接，逐条打开六份E02并取得对应标题与真实后端200，刷新原会话保持回答；普通问答无EEG提示、无pageerror。唯一401是登录前auth/me探测；登录后来源/状态正常。首次演练恰遇成对切换，留存其旧restricted/短暂502证据；发布后最终演练通过，不删除前次记录。

私有本机证据目录`.tmp/design-production-failure-20261216/`：readback-result.json、readback-answer-private.json、readback-provenance-private.json、readback-state-private.json、readback-billing-private.json、pg-readback-fence.json、readback-suite.log、readback-build.log、production-readback-browser/result.json及截图/录屏。凭证/cookie/配置不得上传；未将私有模型/源全文复制进Notion。

## 专业问题待后续完善

- P2：当前只有一个原始RCT例证，其余来源含古籍/经验/机制/进展，不能证明五类在该领域均常见或覆盖全面。后续应区分通用可选框架与领域实证分布，并补对应例证。
- P2：横断面“不能支持因果推断，仅能描述关联”过于绝对；宜限定为“仅据同期观察一般不足以确立因果关系”。本次保留真实原回答，不事后改写封存产物；后续契约/内容修补单独界定。

上述问题不以再调用掩盖。本轮技术恢复和有限设计比较可交付，最终专业验收仍由用户确认。
