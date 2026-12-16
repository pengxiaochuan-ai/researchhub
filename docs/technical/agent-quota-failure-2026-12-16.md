# 岐研AI生产额度失败核对（2026-12-16）

当前生产admin新会话cmxq3fjsw0013qq07lrwoekcx，20:15和20:23两任务均TOKEN_QUOTA_EXCEEDED，非OUTPUT_INVALID；未保存模型失败原文，诊断409NOT_CAPTURED。时间早于本轮生产切换，不能作为修补后模型执行失败。现存账号分配300000/已用259045/预留24576/有效16379；租户余额101132、可分配0。不得将预留直接释放或未经确认增额。

现AI状态仅按通用最低12288判可开始，不能保证研究设计整次预留足够；此前同题合成输入保守预留40728不是本次生产已测精确值。当前仅修现有失败区域按固定TOKEN_QUOTA_EXCEEDED展示额度原因、问题保留和不自动重试；未知错误仍不回显内部信息，已有澄清语义保持。不改变布局、权限、额度、自动重试、source/数值规则。不自动发布或付费。后续增额/对账需准确核对并经用户确认；不能声称新回答已成功。

## 免费验证与待确认操作

20项SSR/状态/文章/指令测试和构建4.93s通过；真实Chrome渲染该共享组件，在1440与390视口无横向溢出、问题保留、错误原因明确，无新增按钮。此验证不等于生产整页已发布验收；本机常驻环境当前未启动，未新建另一套后端。

已核管理员24576预留来自11月7日、11月19日两笔历史待对账，各12288，缺完整用量、canSettle=false/canRelease=false，不能当作本轮新任务无调用而释放。科研人员owner分配313034/已用203705/预留24576/可回收84753；当前两账号quota version均0。

推荐待用户确认：用既有quota接口从owner尚未使用份额回收32000并分给admin，租户总量不增、不充值、不碰任何历史预留/计费/权限；预计admin有效48379、owner52753。操作前重读版本与额度并用原生CAS/审计；状态变更即停，不依旧快照强写。另批准最多1生产任务/1真实请求、额外0.50元，先重新核公开价格与整次预留、封存原请求键，不自动重试；如准入未过则不调用。该额度调整及真实复验、提示补丁生产发布均尚未执行。

## 当前已批准的恢复

用户批准调拨owner未用32000给admin，发布提示，新增最多1生产task/1真实DeepSeek请求/0.50元，不充值或重试。使用原生管理接口reclaim→grant，保留独立wx意向与幂等键；每步重验版本和额度，网络异常仅同键恢复，不新键重复操作；如并发变化则停止模型准入。旧预留不动。2026-12-16T14:57Z再次核价，最高输入9/输出27元每百万不变，仅刷新预算核价标识及有效期至17:00Z；发送前仍重新核时效，未过准入不调用。

## 执行结果与替代任务待确认

原生接口调拨32000已完成：owner有效52753/admin48379，tenant613034、已用及预留保持，审计与两独立幂等key保存。提示补丁3a41ca1已随Actions49827693187发布success/apply/finalize，27项本机测试及正式Linux/公开浏览器门禁通过，本次没有充值。

一次生产复验新建job cmxqa18iy0005la07j7iq8xhx，在模型前失败HUB_AGENT_NO_EVIDENCE，实际存储文本为u8bf7u68b3…而非预定中文：验证脚本将JSON以Unicode转义嵌入curl config，curl去掉不支持的反斜杠。原问题来源预检确有6条；不能把这个脚本失败解释为正常中文Agent检索失败。POST初始snapshot不含后来事务封存的hubModelBudget，验证脚本旧断言KeyError后已只GET同job恢复，没有重复发送。实际usedDelta=0、历史预留24576不变；模型未进入派发路径。保留任务、原意向和私有回执，不删除或改写。

传输改为UTF8私有文件＋curl --data-binary，独立免费echo验证中文/引号/反斜杠/换行字节完全一致；替代脚本改先保存jid、确认存储文本，再从最终provenance核费用cap，避免初始snapshot误判。当前任务1/1名额已用、实际模型0/1。需要用户仅增1替代任务（累计2），模型累计仍1、费用累计仍0.50元，不重试/充值/再调额度；批准前不发新POST。live-once-fixed需单独extra-task-approval并新wx意向，引用旧失败job、保留旧意向；当前仅编译/免费准备。

生产Chrome整页附加回看遇到本机TLS连接超时，未宣称该项通过；发布流水线公开浏览器已通过、组件1440/390与20项UI/状态测试通过。模型业务成功仍未验收。

## 2026-12-17 替代任务已执行，回看校验修补中

用户仅增1替代任务，累计2任务、1模型请求、0.50元，不再调额度。替代job cmxqbc0f0000hla07wfe86a8l正确保存中文，completed且assistant cmxqbcf2l000ola076f3s9jvi，账号used增长4948、原24576预留不变。回看restricted，尚非业务验收通过；不得重复发问或重跑模型。首个乱码失败job及历史账本保留。最高价格保守界4948×27 micro=133596 micro CNY（≤0.133596元），非精确实收。

免费定位：design.project将app角色的当前读取事务传给chat.current，误选仅供elevated最终提交的assertHubPublicationSources，其中PMC FOR UPDATE需UPDATE权限；本机专用合成库aisci_app仅有pmc_candidate SELECT。拟增加明确revalidateRead依赖，仅回看在原native当前授权事务内调用assertCurrentAiSources；执行/发布/失败诊断仍原publication fence。保留账号/租户/Study/Skill/来源版本与片段hash、方法/输出hash、OpenCode真实回执全部校验；缺依赖、撤销、篡改仍restricted。不得以新增表权限或elevated读取绕过。先红测试及真实PG权限反例，再独立审查和生产免费GET同一任务复验；生产证据未取得前不宣称根因已现场证实。

免费证据追加：红测试正确复现source-backed回看restricted；最小修补后40项Skill/路由/执行/预算与负例通过。专用合成库6条相同来源assertCurrentAiSources成功，题名篡改拒绝；误用assertHubPublicationSources报真实PG 42501。无业务写入/模型调用。合成数据当前命中registry类型（同样FOR SHARE需UPDATE），并已独立查到PMC也仅SELECT；不将registry反例冒称PMC实执行。构建通过。原完整agent-retrieval.test在静态归档路径因旧app相对依赖不可导入，未计为通过，改用同版core Prisma的具名PG检查，避免不同Prisma副本导致SQL参数类型不兼容；不改生产实现或旧系统。

## 2026-12-17 最终：同一生产任务回看恢复

a42c152经Actions49845183841发布success；免费GET同一completed任务由restricted恢复current，真实OpenCode2.4.3→DeepSeekv4pro一请求、4130+818=4948 Token；按已核最高价格费用上界0.059256元，原生内部估计0.017298不当作实收。历史预留24576与使用263993稳定，未新调额度/重试/充值。真实Chrome通过生产原样响应转发完成五类建议/六方法链接/六来源详情/刷新验证，直连TLS不可用边界明确。专业复核可作初步比较，但领域常见性和横断面绝对表述保留P2，不代签领域综述或用户专业验收。[最终证据](../testing/research-design-production-verification-2026-12-17.md)。
