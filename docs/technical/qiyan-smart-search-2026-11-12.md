### 2026-12-24 · 先选原句再综合

短格式开放选题存在多句时，先从实际可见原句预览中逐篇选择一个编号，不接受跨篇或臆造编号。选读与综合都走原有权限、预留上界、计量、取消和留痕，不引入额外检索或自动重发。综合输入仅保留每篇选中的预览和原问题。研究空白按具体的待验证问题提出，避免将已有结果说成无人研究。

### 2026-12-24 · 原文数值与模型解释分开核对

仅在开放选题的短格式综合中，按句生成不含统计数值的模型预览。服务端保留原版，核对文章、句号标识及发送内容的一致性，展示原文原值。模型若另写未经许可的定量断言，整段说明不可作为证据，保留原句与原因。检索范围、授权、计费及历史回看不变。

### 2026-12-24 · 待核数量与原文边界

仅研究设计的待补充信息可改为固定定性问题，提示原条目因数量无法核实而省略。仍拒绝越权、格式异常、断言和正文中的未核实数量。文献短引保留原文数字与比较符，综合要求用简体中文定性描述，不换算百分比、插入自拟随访月数或把摘要缺失写成研究未测量。

# 岐研AI智能搜索 · 2026-11-12

### 2026-12-24 · 区分方法先例和证候验证

开放主题综合时可按摘要原句核对研究现状、局限、缺口和提议。未核实的内容不能作为证据交付。

相邻方法检索须由公开范围追问明确触发。复用上轮已核实的人群、方法和设计。题录索引仍走原权限、日期、设计和用量检查。原证候题录与相邻方法引文分别验证，逐项重建证据，原版本快照使用原规则。

### 2026-12-24 · 论文比较符和指南年月

短引保留数值前的大小于比较符，其他尖括号继续清理。普通论文与选题综合使用同一摘要清理逻辑。单来源事实中的年月仅在本段短引含对应英文年月时还原原写法。不得用月份匹配覆盖不一致的日或绕过数值校验。历史回执及账本不变。

### 2026-12-24 · 限制重复引文

仅已读论文的开放选题综合采用短格式。每个实际读到的来源交付一次原句，三个推论字段只引用已列来源 ID。服务端按原有 claims 结构逐段校验归属、短引、数字和缺失。保留原始输出一致性检查和原有回放规则，截断不展示，模型每次仍最多 2,048 Token，不因失败自动再次请求。

### 2026-12-24 · 题录传输与日期来源

进展与研究方向合并提问时，Europe PMC 每路最多取 20 条候选。仅题录读取请求 JSON 和 gzip，解压前后分别检查上限，题录不接受重定向，拒绝无效压缩和非预期编码。原始摘要保留唯一标识与可核验来源，不因传输失败改用搜索摘要。已核对的单来源日期只可依本段原句呈现，仍须通过数值检查。

## 2026-12-24 · 研究条件只读发送和指南原页核对

普通 Hub 在服务已就绪、标准装配、无专项预算、非知识库范围且模型额度不足时，GET /api/knowledge/ai-status 可返回 quota.studyConditionsOnly=true。blocked 仍为 true，canStart 仍为 false。关闭智能搜索、没有材料或数据任务且明确提问本课题条件或按条件排序时，POST /api/sessions/:id/commands 可带 studyConditionsOnly=true。服务端重验问句、权限及会话范围，只执行当前课题已有的只读条件查询，禁止转入付费执行。旧调用和其他资源类型保持原策略。

公开人群名与单个病例分开判定。指南核验保留已发现的发布机构正式链接，只在研究者允许外检时使用既有 Exa 的网页读取工具。只读取可验证指南编号的公开概览，不发送用户问题、参数、站内资料或凭证。将提供方返回的网页选段与检索摘要严格区分。证据须有实际页面、读取时间、工具记录和原句，失败时不将标题、摘要或线索冒充发布正文。

## 2026-12-22 · 报告解读长等待与用量追踪

报告问答的 generate 和 result 均要求同源、当前身份及作用域。一次付费提交后仅允许 result 读取原任务。限定作用域、身份版本、请求键和问题，短期仅保留已校验段落与证据摘要。返回前重建授权证据。缺失任务不发起生成。未知结果仍用 charge 核单。

## 2026-12-22 · 多研究证据分级与配对报告解读

同项目同库的 GET/POST `/research-plan-drafts/evidence-appraisal/:docId/certainty` 实时核对原摘录、单篇评价和版本，记录独立复核及撤销。五方面确定性降级，不调用模型。POST `/research-assets/:id/versions/:version/report-qa/charge` 只接收 requestKey，按本人、固定来源与两项现行许可核对计量审计摘要，按请求证明和唯一的预留编号、租户、账号及幂等键读取现行预留。返回 unknown、started、reconciliation_required 或 settled，待对账时 reservedTokens 为十进制字符串，只有结算后附 totalTokens。无答案回放、无自动重新生成、无库表迁移。

## 2026-12-22 · 年度命中数与查新分组核对

沿用检索接口与原始回执。年度比较只在两库每年都有有效回执且匹配汇总时显示计数齐全。题录排除原因取自 omissions。新增的通用名匹配只读本次公开摘要，不扩展联网词表或重算历史记录。检索由本人再次确认后执行。

## 2026-12-22 · 文献跟踪发布包快照一致性

监测技能的已审版本依赖九项资源。新建及刷新后端安装包均校验并保留该目录 scripts/render_overview_whiteboard.py 的原始字节，权限 0400，仅作快照资源，不运行脚本，不扩大 Python 文件收集范围。缺文件、链接或内容变化时构建失败。运行时仍按原有逐项版本、租户、账号及课题权限检查。线上检查须由原会话实际发起，不能以目录文件存在替代订阅验收。

## 2026-12-22 · 配对统计、固定报告解读与文献跟踪

AI01 使用 GET /api/sessions/:id/paired-analysis/:messageId 核对批准计划，附 snapshotId 可查询旧回执。POST 需 confirmed 和 snapshotId，服务端以账号、会话、消息与快照生成稳定请求键，沿用正式分析权限、作业和结果审核，仅返回独立复算一致的汇总。报告按当前固定版本与用途许可读取，拒绝状态不泄露来源内容。GET/POST /api/sessions/:id/literature-monitor/:messageId/:version 读取、订阅或退订。后台按普通租户、组和研究的 RLS 分页发现到期项，持授权锁认领，每次发网和写回重验权限与原调研。首次和后续按两个公开索引前十条的身份集提示，单库失败不推进。复用审计记录，无新数据表。

## 2026-12-22 · 文献评价、年度比较与选题查新

K01 在 `GET/POST /api/research-plan-drafts/evidence-appraisal/:docId` 核对当前已审摘录，按结局和修订号提交、复核、退回或撤销。AI01 在 `GET/POST /api/sessions/:id/review-discovery/:messageId/:version/:kind` 核验当前账号、研究、会话、已完成任务、来源摘要和检索技能。GET 仅预览与读回。POST 须带一次性公开查询选择、预览摘要和请求编号。限定 trend 或 novelty，按同一目标串行登记请求，网络期间释放数据库连接，派发与完成前重核来源。已过期的运行状态可查，重新检索须明确选择。公开检索回执复用原审计存储，不做结构迁移，不触发新模型生成。

## 2026-12-22 · 岐研 AI 核对课题研究条件

GET `/api/sessions/:id/study-conditions` 在当前登录、课题组、项目与会话四重绑定下核对研究权限，再读取获批的执行政策、量表与表单版本、访视和参与情况。只返回获准汇总，响应禁止缓存。POST `/api/research-plan-drafts/agent-equipment` 限研究共享库，按型号、内容、模式、有效期和用途提交。独立审核沿用 K01 文档审核，按登记版本和指纹核对，撤销后须重新提交。设备专用记录不产生检索片段。

会话历史保留已有文献回答的原文和校验值。读取时在已核实回答之外追加当前研究条件，不将其带入公开检索或生成。无文献前序时本课题条件查询使用站内只读核对，保留会话回执，免外部模型派发。指令列表轮询不重复汇总，不新建数据表。

## 2026-12-22 · 研究方案至访视分配生产验收

生产双会话验收中，两次 deepseek-v4-pro 作业真实结算 2,985 Token。执行准备 v6 修订 1 转入的正式方案为 v1。原方案的 formal-targets 返回已有关联且状态为 executing，CRF 审核快照与发布结果一致，主要结局为 V2 的直接观测字段。启用中断后原请求恢复，批准与启用成功响应各 1 次，分配成功响应 2 次。未新增接口、权限例外或迁移。

[生产验收记录](../testing/research-pair-production-2026-12-22.md)

## 2026-12-22 · 个人 CRF 送审、发布与复用

- 由原执行准备服务装配。POST `/api/research-studies/:id/crf-reviews` 接受原方案、范围、版本、修订号，以及 `selection` 的结局、字段、访视键。服务端校验当前作者、关联研究、草稿阶段、确认状态、任务空闲及材料授权，从已保存内容构造最小快照。客户端不能上传待发布定义。
- 作者通过 `/api/research-plan-drafts/:planId/formal-targets` 读取本版记录、上版提示或已转入结果。审核人通过 GET `/api/research-crf-reviews?status=pending|processed` 分页、GET `/api/research-studies/:id/crf-reviews/:reviewId` 核对。POST 同路径下的 `/decision` 接受 `action`、`fingerprint` 及退回时必填的 `reason`。动作限 `return`、`publish`。
- 审核读取按目标研究的现有管理权限过滤，作者不能自审。先校验当前作者的版本，发布前复核原始授权与快照，恢复审核人事务上下文后写入。提交按作者和版本加锁，决定按审核记录加锁。提交、退回和发布各有操作回执与审计。重复相同请求找回原结果，冲突或过期拒绝写入。
- 每次独立发布产生新的活动模板、锁定 v1 与一个已发布的 `data_field` 主要结局。以同一发布标识绑定表单、结局和版本，按指定访视校验唯一观测字段。已审核方案复制保留该关联，在目标研究映射为本地标识。复用原有表及事务，无数据库迁移或新开关。

[本机复验与适用范围](../testing/crf-publication-2026-12-22.md)

## 2026-12-21 · 执行准备转正式配置与按访视分配量表

**接口**　GET `/api/research-plan-drafts/:planId/formal-targets` 带原 studyGroupId、researchProjectId、version 和 revisionNo，可带 search、offset。校验当前账号、本人的原方案及有效来源。若该版已转入，读取目标正式版本当前状态。已有绑定只返回原研究，未绑定时在当前课题组分页查找有权配置的研究。

POST `/api/research-studies/:id/preparation-imports` 接受上述来源与 planId、anchor、forms、outcomeIds 以及可选 template。forms 每项为固定 formVersionId、visitKeys、required 和 modes。template 绑定源研究、已审方案和源、目标两份指纹。复用原正式配置接口，按需复制或复用选中的固定材料。拒绝模拟专用表。主要结局需已发布，来源为 data_field，时间点匹配转大写的访视编号，且该次所选表单中只出现一个对应字段。时点未定保留空值，0 日保留 0。统计说明带入方案，不生成已批准的分析任务。

**一致性与授权**　在现有租户事务内复查账号、准入、原草稿、资料、并发任务、组范围、目标配置权限和固定引用。按作者、原研究范围、方案及准备版本取唯一操作键。新方案、所选材料、审计和回执同事务写入。重复同请求取原结果，更改内容或目标返回冲突，过期源需重新核对。正式配置展示来源版本和时间，不返回个人会话、摘录或操作凭证。原启用接口增加 canOpenSubjects，复用受试者访问判定，不沿用较宽的访视概览权限。

**采集**　沿用单项分配与回执接口。S09 从最新访视读取固定 form_response 要求，显式开始或继续时序贯分配未办理的必采现场专用项。每项核对主体、访视、方案、权限和实际分配。失联先以只读请求核实身份、原回执和答卷，确认后从缺项继续。无新增表、迁移、环境开关或外部服务。

[本机复验与适用范围](../testing/preparation-release-2026-12-21.md)

## 2026-12-21 · 从已保存的研究方案进入执行准备

标准后端在 createPlanDrafts 中装配准备控制器。Q01、Q02、S07 共用受研究组、研究项目、原草稿 ID 约束的 S11 入口。读取 GET /api/research-plan-drafts/:id/execution-preparation，保存 POST /versions，试填 POST /previews，历史 GET /versions/:version，人工更新基准 POST /rebindings。后四项均相对上述准备路径。此路径未注册旧实验性 jobs 和 decisions 操作。

在草稿所有权、会话、知识库、资料版本与审核有效的前提下，按已确认 PICO 和保存正文生成建议。无准备配置时提供 candidate，已有完整配置优先，旧配置仅返回缺失部分的 supplement。采集要求与统计计划以成对文本段写入现有版本的 executionPreparation.config，缺项规则 R08、R09 可定位。严格拒绝额外属性、未配对的段落、错误映射和越界字段。历史版本始终按当时的配置读取。

保存沿用授权锁、在途任务检查、请求键、方案基准与父版本比对、原子版本和审计写入。连接中断或服务错误仅补读一次，须同一对象、当前来源、准备有效、紧邻的根版本及配置修订、相同方案基准和完整内容匹配才恢复成功。未匹配时保留错误，不自动提交。没有新表、模型推理、分析作业或正式表单写入。

[本机验证记录与范围](../testing/plan-execution-candidates-2026-12-21.md)

## 2026-12-21 · T13 公开文献摘录到研究方案（本机复验）

K01 使用 POST /api/research-plan-drafts/agent-evidence 核对选中论文，返回已审快照或收录状态。新增 POST /api/research-plan-drafts/agent-literature，仅接受 sessionId、sourceAgentResult、sourceIndex。服务端重新验证本人会话、研究、资料权限和签名回答，仅取有连续原文支持的比较行，不接受浏览器正文。共享库和标识构成幂等键，索引准备后重新授权，在原事务写入未审核资料、索引及审计。审核沿用原知识资料接口，在同一事务阻止自审并记录资料版本与正文摘要。审核撤回立即阻断后续使用。

已绑定的收录片段按精确文档和片段编号读取，并校验当前权限、版本、审核、原文、定位和指纹。原文最长 500 字符，其他资料仍沿用原截取规则。PICO 及方案沿用现有异步作业与计量。未增加数据库结构、外部连接、生产配置或自动发布操作。

[本机执行记录与边界](../testing/qiyan-t13-2026-12-21.md)

## 2026-12-21 · 岐研 AI 原问题与课题草稿复验（本机，未发布）

综述输出 v2 保留 v1 回看校验。按策略摘要区分历史输出与新的分组引文校验，优先截取单段连续方法原文，核对联合干预，保留可追溯原句和字段位置。新草稿重验历史引用。额度阻断仅作用于付费发送，课题交接继续核验登录、当前权限和来源。G02 按实际模型请求结算，G04 记录检索范围。

[逐项验收与真实回执](../testing/qiyan-review-live-2026-12-21.md)

## 2026-12-21 · 岐研 AI 科研检索与草稿衔接（本机开发，未发布）

普通 Hub 会话沿用 POST /api/sessions/{id}/commands 和单次 networkIntent。检索计划版本为 hub-evidence-review.v1，规划由词表完成，不消耗模型。公开索引由服务端按关键词组和许可访问，显式 PubMed 必须核对来源技能。原问题、用户身份和内部研究上下文不进入索引。固定追问重新校验原证据并沿用选择。检索回执 hub.review.retrieval 在综合前单独记录本批条数，管理员按租户、账号、项目和任务核对。模型仍用既有用量账本。

POST /api/research-projects/agent-handoff 仅签发本人且限定用途的短时引用。POST /api/research-projects/agent-preview 重新读取来源。课题保存携带 sourceAgentResult，恢复读取和保存均重验版本。POST /api/research-plan-drafts/agent-evidence 按当前知识会话核对单篇文献，方案创建再次核对文档、片段、版本及审批。未变更数据库结构。

[检索实施与验收记录](../testing/qiyan-research-search-implementation.md)


## 2026-11-12 · 完整原题智能搜索复验（整体部分通过）

177字WHO＋Harvard、103字NCCIH两道原题均经真实页面完整发送，URL和尾部要求进入模型，PG/API及浏览器刷新一致。4次Provider调用共6350Token按原业务正常结算，无重试、充值、手工对账、重启或产品规则改动。WHO已交付事实有据，但Harvard实际HTTP202未读，核心双源比较未完成；列表短引的Markdown格式机械误拦另有据内容。NCCIH三段事实来源一致，设计建议明确为AI推论；实际四段超出“最多三段”，局限总结覆盖不足。仅本机专用合成环境与原两账号，不作完整专业或生产验收通过。[逐项证据](../testing/smart-search-full-question-2026-11-12.md)。

## 完整研究问题输入（本机已启用）

`src/agent-question.js`定义trim后2–4000码点，普通/单篇/commands/routeExecutionInput/规划/单篇模型消息共同使用；不slice问题或URL。输入框无maxlength，超限保留全文并阻止提交；直发与Worker也验证。Agent专用prepareAgentHubQuery允许4000，默认prepareHubQuery/E01仍100；检索映射/安全出站/证据/Token预算不变。历史GENERAL单非BMP只在已完成read+输入hash/路由绑定通过时兼容。无旧源码/表/权限变化，本机真实HTTP/PG/Chrome有证、0真实模型调用。[规格](../product/ai-question-length-2026-11-12.md) · [验收与操作事故](../testing/ai-question-length-2026-11-12.md)。

最新单笔收口：固定具名Job/预留，在专用合成库复用recoverExpiredClaim→sealExecution→现有Hub管理员对账服务，同事务失败收口和2273Token结算，释放10015预留；0新模型/额度/角色/旧系统修改。两角色Chrome/刷新通过。既有队列扫描器随后只归一目标用户指令的status/version，原末次快照差异及只读重建证据保留，不将硬编码日志当结论。目录完整读取和专业总体验收仍未完成。[单笔证据](../testing/smart-search-interrupted-close-2026-11-12.md)；下文中断待处理为历史。

## 后续事实/推论修补（当前）

当前新任务policyHash由v2分段指令生成，旧edea9f7e…仅允许历史及父快照读取；新处理中任务不能降回v1。smart-search-grounding接受claims[{kind,text,sourceIds,quotes[{sourceId,text}]}]＋limitations，后者只接收不直接渲染，实际阅读范围由系统生成。原句规范化后≥12/原长度≤600、每来源均有短引；receipt保留包括拒收项在内的原提议以确定性回放，正文只显示有效段。webOutput schema=hub-smart-answer.v2附grounding/groundingHash；投影重验策略同一性/原句/来源/原文本hash。

无新REST、表、角色或样式，当前免费596/Chrome29/build与旧历史、新任务回读通过。目录完整读取与最后中断任务未完成，不将免费重放当交付；[完整状态](../testing/smart-search-grounding-2026-11-12.md)。下方首次联网技术交接为前阶段事实。

状态：本机技术交接完成，专业用户签收待确认，非生产。范围以[获批规格](../superpowers/specs/2026-11-11-qiyan-smart-search-design.md)为准。

## 接口与存储

既有POST /sessions/:id/commands、Hub knowledge-messages接受可选networkIntent，严格`{schema:'hub-network-intent.v1',enabled:boolean}`，缺省false。Message.meta.hubCommand保存单一真实快照；修订保留，stage复制到Job.payload。相同requestKey换联网位409。控制器白名单、队列与真实出站均守门，不能用模型提议代替用户选择。无DDL/新表/新角色。

新路由v2绑定快照hash，旧v1与GENERAL_POLICY_HASH保持；普通Hub搜索OFF用当前获准资料，显式外检OFF免费澄清。ON普通网页走hub-smart-search，明确PubMed走原链；原PubMed MCP连接/请求/交付前assertNetwork。固定文章不装备新工具。固定网页续问的previousJobId绑定同账号/Study/会话完成父对象。

Job.payload新增hubWebContext、hubWebEvidence，分别绑定问题/路由及实际来源/工具/OpenCode轨迹hash；provenance.webOutput绑定输出与来源hash/策略。当前身份/父链、processing状态/claim/租约在模型、工具、证据CAS保存、原最终提交时重验；刷新只读固定快照，不宣称监测外站当前撤回状态。

## 执行及边界

smart-search-runtime复用旧Client与隔离workspace，原固定synthesis不放宽。新子进程仅继承最小环境，临时64位capability指向loopback Provider桥；真实DeepSeek key/数据库凭据/账号信息不进入OpenCode或搜索。原生Exa websearch固定provider；hub_public_webfetch为同循环实际MCP工具，标准库stdio桥只访问本轮loopback能力。

模型每轮只收到服务端canonical系统/问题/真实工具结果，不转发harness环境说明/历史AI输出。搜索词严格限公开短主题；读取只接受本轮发现或用户给出的HTTPS链接。公开IP全部验证并DNS绑定连接；逐跳授权/重定向、15秒/2MiB/文本响应、移除脚本/表单/隐藏内容，拒绝私网/凭据URL/ChiCTR暂停域。无Cookie/登录/浏览器绕过。

资源界限为每任务最多5模型步骤、2次搜索、4次读取、120秒执行超时、网页最多4500字符；传给模型的重复摘要最多200字符、网页按预留择3000/2000/1000/512字符并明确截断。存储原实际读取证据不改，逐轮modelInputs hash及真实Provider trace可核对实际范围。累计已知Token＋保守下一轮输入/输出上界不得超过原预留，无补额/充值；已知失败用量仍按原账本结算，未知用量原流程待对账。没有开发金额/任务次数守门或外部收费provider自动回退。

## 最终综合、部分失败与来源链接

实际成功读取一批后，下一轮仅问题和固定来源、无工具地综合，不重复发送累积harness历史；已知usage在输出验证前按真实Provider回报一次。认证/claim/租约/取消/SSRF失效仍停止；普通外站读取失败可保留另一成功网页并列出未读URL。只有搜索摘要时不得输出正文科研综合，固定快照续问亦保持该阅读范围，不能因新任务没发read调用就绕过。OFF混合“检索并解读/比较”只用Hub，明确外检免费澄清。

最终答案sourceIds必须是真实来源，来源链接由后端统一渲染。Markdown新增可选trustedLinks，默认仍拒模型链接/图片；AgentMessages仅在assistant且sourceStatus=snapshot时传入当前后端核验的实际来源/失败URL。精确HTTPS无凭据/非默认端口匹配才可点击，受限投影同URL也禁用，不扩大其他Markdown消费者权限。同身份焦点校验不重置composer选择，身份/Study/会话变化或刷新仍OFF。

## 原句核对、方法查重与陌生题回归 · 2026-12-24

紧凑综合按篇选取服务端实际发送的原句编号，逐项核对正文、数值、来源与推论。保留已有短引回放。方法查重将上一轮方向、已见题录及授权范围与本次检索绑定，重查仍标明前例。方法先例不计入证候证据。陌生主题的重复测量、缺访和配对方法询问需区分于实际病例分析，未授权时不出网。

## 证据

见[验收台账](../testing/qiyan-smart-search-2026-11-12.md)：581免费、29Chrome及最终4专项、构建、真实PG/API；5成功/2失败真实任务及全部7笔正常结算保留。真实工具探针与真实BYOK分别记录。独立代码总评无未决Critical/Important，但实际回答的两处推论/来源归属问题仍待专业验收；正式部署装配/运营外站政策另行确认。
