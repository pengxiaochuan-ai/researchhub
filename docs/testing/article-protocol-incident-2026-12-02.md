# 生产单篇方案解读失败排查 · 2026-12-02

## 最终限定交付结果

**连接故障已修补并发布；本次单次生产问答返回可用方法解读，仍为partial，用户本人待签收。** 修补源60b7a202，成对版本hub-runtime-60b7a202-46878165632001；发布GHA46878165632、完整只读回执GHA46881664232通过。实际API限额1536MiB、OOM计数0；本次真实运行后峰值897560576字节，不等于多并发容量认证。

[查看新回答](https://hub.pengxc.com/pages/ai01/?articleId=pmc-PMC13485508&requestKey=hub-command-298f7f79-d50f-49cc-8ad0-b6a68ede0e57&inputHash=b773053687954b05be1671ee5a8dc8e267dd08b6ad37f5e9d5a87879e13cbe82)。新任务cmx63gfap0003oc07s870ow7h，24.114秒完成；原失败cmx5zvdft0006qr07s7l4g8fs仍failed、无助手，未改写。

实际医学文献解读Skill → OpenCode 2.4.3 persisted-final → DeepSeek V4 Pro，1个新任务、1次真实请求、8009输入＋497输出＝8506 Token、usedMock=false、预留settled。按[DeepSeek官方最高公开价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)保守0.0855元＜0.50元；平台costEstimate为0.018631元估算，不冒称Provider账单实际扣款。旧13次账本SHA未变，未充值、未自动续额或重试。

实际输入messagesHash与费用准入的固定消息完全一致；article:432、packHash、十段fragment hash及2份原文数值回执均已重新验证。原区域来源展开及刷新恢复同一任务通过。公开Playwright9项、截图和录屏已下载保留于public-browser；原生整窗截图含个人浏览器界面，仅本机保留，不上传Git/Notion。

独立专业复核未见P1，认可本轮“连接恢复＋可用方法解读”，不把partial称完整交付或用户签收。PCOS人群、假针对照局限、研究设计评价及预设把握度措辞列为后续P2；本次不扩大修补或追加模型调用。技术及专业证据见同目录evidence/article-protocol-incident-20261202/。

当前主线：用户报告PMC13485508.1／article:432，“解读本篇重点结论”，任务cmx5zvdft0006qr07s7l4g8fs失败。仅处理该执行故障、必要诊断和相同页面的失败反馈，不恢复其他历史计划，不放松来源／科学数值规则。

## 已核事实

生产源码13aa5bb；任务v11、v4证据、文章版本与Skill marker/route齐全，无助手回答。实际错误KNOWLEDGE_CHAT_FAILED／fetch failed。原生预留released，实际0 Token，无该预留的hub.token.attempt.started或usage；受控Provider派发必须先写started，因此本次尚未进入该派发阶段，不将队列attempts=1当成一次模型调用。未重跑、未对账改写、未新增费用。

生产owned Hub API限额768MiB、0.75CPU、256PID、只读根文件系统、128MiB tmpfs；只读State.OOMKilled=true、memory.failcnt=1423，当前tmp仍有空间。尚需核对当前任务时间窗口的内核／cgroup证据，不能只凭fetch failed或当前空余空间判定具体根因。先前Linux17项门禁没有套生产资源约束；其成功不能替代完整生产进程内存预算验证。

## 最小后续与验收

1. 只读核对该owned容器、确切时间窗口及主机可用容量，不读取旧项目配置或启动生产测试Harness。
2. 若确定资源因果，以同版本Linux内核和单次合成Provider做有界免费复现及单变量对照；只调整证据支持的必要配置，不创建云资源、改变旧服务或扩权。
3. 为owned OpenCode连接中断保留安全的阶段／cause枚举；原文章页给出可理解的失败和恢复提示，旧任务、布局、来源和计费不变，不自动重试。
4. 针对性测试、构建、同资源Linux验证、独立总评及真实浏览器／发布门禁。未取得新生产模型实际回答，不冒称业务验收通过。新增付费试跑另核准确授权，不自动续额。

证据在[evidence/article-protocol-incident-20261202](evidence/article-protocol-incident-20261202)，初次只读GHA46863995210，资源GHA46864560936。

## 根因已确认及准确修补范围

对应任务结束前的内核记录仅匹配owned Hub容器，明确oom-kill的task=opencode；时间2026-12-02T10:40:20.709581Z，任务失败10:40:20.817Z。cgroup最大使用805306368恰为768MiB上限，oom_kill=1；API当前约356MB，主机约13GiB可用。因此确认为同容器的OpenCode子进程被限额杀死，引发loopback fetch failed，而不是模型拒绝研究方案或原文缺结论。

仅调整Hub API mem_limit 768m→1536m；CPU/PID/tmpfs/只读根、旧服务、DB、授权及历史任务不改，不创建云资源。补充相同Linux镜像／生产限制下的单并发合成Provider门禁：768m旧限额反例、1536m对照，保留合理API常驻内存的合成压力；只证明该负载下预算，不冒称真实生产多并发或DeepSeek专业验收。

代码最小清单：deploy/backend-demo.compose.yml；既有deploy workflow中Linux门禁的资源参数与小型合成资源测试；opencode-v2-client及共同synthesis安全诊断；local-article-ai的只读失败码投影和article-ai-session原区域文案；相应测试及产品/验收记录。先以test-driven-development补失败用例，保持单次派发、已知用量传播、不重试和当前权限/来源校验。

## 首轮免费门禁装配纠正

GHA46866907662：生产限额下基础Linux19项已通过；旧768m压力对照在导入core前因CORE_MANIFEST_MISMATCH停止（expectedDigest为空，未进入内存试跑），不是旧768m已复现OOM，更没有发布生产。修正测试装配：读取镜像封存release.json的coreDigest并与Git release-policy.coreDigest严格相等，再执行原verifyCoreBundle；不绕过manifest检查、不改生产core或其摘要。保留失败记录，重做同一免费门禁。

## 第二轮免费门禁及当前发布状态

候选7b4820dc，GHA46868347347：生产限制下Linux19项通过；旧768MiB有界合成父进程反例被Docker确认为OOM；1536MiB相同负载通过、单次合成Provider返回并完成持久结果核对。完整针对性回归141/141，本机构建通过；这些不替代生产DeepSeek实际问答。

2026-12-02T11:40:30Z，当前仍在OSS上传阶段，未执行生产apply。只读两次确认候选前端归档分片从4片／67108864字节增加至5片／70849986字节，尚未完成对象封存；线上成功指针仍为13aa5bb／hub-runtime-13aa5bb7-46828484939001。保留该慢传记录，禁止绕过SHA／成对发布与回退门禁。

用户另行批准最多1新任务、1次真实模型请求、额外费用不超过0.50元、不充值不自动重试；当前新任务与模型请求均0。已核原任务账号为原admin、实际DeepSeek V4 Pro配置maxTokens1536且无fallback；按原证据包及输入序列化上界保守估算0.344421元。调用前仍核对公开价格、来源及配置，预算授权不替代实际结果和结算证据。

远端main另有未部署H01变更，本次使用准确修补分支发布，避免带入；后续仅以[skip ci]合并修补与交付文档，不触发H01发布。

## 慢传演练保留与有界重跑

GHA46868347347仅在上传步骤持续超过30分钟后取消，未进入apply。完整日志确认crcmod已构建cp312原生wheel，不能归因纯Python CRC。SDK官方源码核对：所有分片worker退出后才提交complete multipart，服务端完成POST后才合并对象CRC；仅凭parts齐全与HEAD404不足以判定具体网络/线程阶段。旧分片保留，不作为发布成功。

同一7b4820dc补丁仅原样重跑一次免费rehearse（GHA46874261903），不放松校验、不重试模型；若再次停滞则停止盲目重跑，先收集线程栈/CPU与准确上传阶段。

## 并行发布防覆盖

2026-12-02T11:50Z，远端main已前进至a54dc7fb（H01独立改动），另有GHA46874722715在共享发布队列等待。不能假定它只是plan/rehearse，也不能把当前尚未部署H01带入本次补丁。待其实际执行状态与成功指针核实；若线上基线已变，则将同一最小修补应用于新的实际已部署基线并重核差异，避免本次恢复旧页面或下一次发布覆盖内存修补。不取消、不改动另一项任务。

## 准确生产基线与修补候选

H01发布46874722715已finalize且整次成功。只读46877847047确认当前成功pair为hub-runtime-a54dc7fb-46874722715001，manifest SHA3314c23ea1f33fcdefc59c0568727bc50e9fed17c380b51e1d41216b299f8833，releaseGit及API sourceGit均a54dc7fb，仍768MiB。

新修补60b7a202dddb9e92e2014ec4e3c44c24700c5f31唯一父为a54，范围仍原11文件，代码/配置/测试与7b完全相同，H01逐路径保持；独立复核通过。新候选138单测、14原生免费集成、6工作流契约和构建通过。首轮本机测试因未指向私有core失败，保留日志后显式指定原core/digest复测通过，未改变core校验或业务。正在按原成对发布链部署60b，尚未发起新增生产问题。

## 修补发布执行

GHA46878165632按release模式从准确60b7a202分支执行，先前队列已清空；相对已成功a54基线不引入H01以外新改动，且保留全部H01。模型调用前将再次只读核对成功指针、sourceGit、1536MiB实际限额、OOM计数、原账号和模型配置、article:432固定包及原任务状态。

历史13次账本文件SHA仍b424d04d58485a5d93e83656e3dafb753789d80aa237d9199d6afd5e8f458a4a，独立新增复验收据保留价格核查历史，不重置旧账本。公开最高单价重新核对后上界仍0.344421元／本次0.50元；当前新增请求0。

## 工作目录与原生账本保护

实际工作目录仍保留此前未提交、与本轮无关的改动。发布候选均用独立Git index和精确Git归档生成，不reset/clean/stash，不修改真实index；其SHA仍05ba0d89f0dc10d804c856bc8712e6884c8a2390d082497b764c4ee7be630579。工作目录workflow仅补入本轮三个相关Linux门禁，保留原有其他设置；本轮发布以已核准候选为准，不宣称整个脏工作区已与远端同步。

未新增或修改DB表/权限、旧项目、模型额度、历史任务或账本；未创建云资源、充值或自动续额。

## 单次生产回答与完整回执取证

原admin在真实Chrome仅点击发送一次，新增任务cmx63gfap0003oc07s870ow7h，问题仍“解读本篇重点结论”，原失败任务保留。新回答已返回partial，正确说明方案性质、COR/超声确认、LMM角色和未有实际疗效证据；数值转述未交付的提示保留。展开本次证据显示article:432、10段3326字符；刷新恢复同一新任务。原布局保留，整窗本机截图不对外发布。

独立专业复核有条件通过本轮“连接恢复＋可用方法解读”，不代签用户验收；人群/假针对照中文范围、作者研究设计评价和样本量依据有P2改进，登记后续，不额外调用。见independent-review.md。

首次长JSON只读取证46881186872被输出通道截断，未将不完整JSON作为验收证据。改为在owned容器外先验证JSON再gzip传输，同一任务免费重读；不会重新执行任务、结算或模型。

完整回执46881664232通过，取得JSON后按实际v11的verifyArticleResponse回放原持久回答，partial、固定输入hash、数值回执2份与原样正文全部相符。初次离线核对误用旧版verifyArticleNumericEvidence，因其摘要生成契约不同而拒绝；随后改用生产实际v11入口通过，不改任何业务校验或数据。未将该旧版辅助校验的失败归因生产故障。

main在本轮间隙新增H01文档提交aad4de4e，首次正常推送被非快进拒绝，未force；交付记录以合并保留该文档及证据为前提，只用[skip ci]同步记录，不触发第二次生产发布。

## 生产修补已发布，真实问答待本次单次复验

GHA46878165632已整次成功，apply、公开Playwright冒烟、finalize均通过；版本hub-runtime-60b7a202-46878165632001，最终上传manifest SHA ef39e7e0d48e23d5d03dae09f4c6cc0aa036aa85053d1a1b894c4d5fb50ca539（collect初稿b8853a不是最终摘要）。实际plan基线为已成功a54 pair、databaseChanged=false。

发布Linux压力测得峰值946339840字节、OOM计数0、合成回调1、真实模型0。公开浏览器截图/录屏已由GHA归档。当前尚未使用唯一新增生产问答；需先完成实际配置/来源/模型只读复核，再主动发送一次。
