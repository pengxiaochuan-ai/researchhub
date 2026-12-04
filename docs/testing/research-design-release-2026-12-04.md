## 2026-12-04 · 研究设计修补已合main并生产发布

运行代码d321a42b，配对版本hub-runtime-d321a42b-47313279592001；[发布流水线](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/47313279592)成功。保留main账号配额和界面改动，原生源/核心校验保持；Linux断网执行门禁37项、资源门禁1项、公开浏览器及成对finalize均通过。补充管理员登录、原OpenCode回答、6条来源详情与刷新只读回归通过，本次模型调用0、无数据库迁移，旧服务和历史任务不变。

新研究设计真实回答仍未验收通过，原两次请求名额已用完；代码发布不代表科研结果已可用。技能目录404和输入框禁用是发布前已有基线，未改权限/额度或借发布修复其他范围。[完整发布证据](../testing/research-design-release-2026-12-04.md)。下方较早待发布/失败记录保留为历史。

# 研究设计修补发布验收（2026-12-04）

状态：合并候选准备完成，免费门禁/独立发布复核/远程合并/生产发布待验证。未经真实流水线与浏览器证据，不标发布完成。

范围与限制见[发布规格](../technical/research-design-release-2026-12-04.md)。完整模型业务验收未通过，原2次名额用完，本次新增模型请求授权为0。合并保留main配额与UI成果，仅版本记录文本冲突手工拼接双方内容。

## 干净合并候选免费验证

71项定向单元/执行集成/装包/代理/静态服务测试通过，含真实OpenCode＋合成Provider；7项发布workflow门禁通过；Vite构建通过，保留既有chunk警告。CI新增Linux断网设计4文件门禁，现有3GiB/权限/配对回退保持。真实生产发布与浏览器状态以下随后记录；本次模型调用0。

旧候选的Linux测试曾读取两环境变量；最终测试使用HUB_CORE_DIR与Git release-policy固定摘要，完整验证manifest、文件hash和清单，不依赖本机.private路径，不改生产代码/core。按固定policy装配3项测试通过，实际模型调用0。

## 首次流水线被免费门禁拦截

9a6150b1已合main，run47310555235在Linux合成测试报CORE_MANIFEST_MISMATCH（清单摘要比对），发生于apply前，生产仍d7ef配对版本。测试进程的摘要装配与封存核心不一致，日志不足以断言只是变量缺失。测试显式使用仓库固定release-policy.coreDigest，仍全量验证manifest/文件hash与清单；不从实际manifest反算摘要、不改生产配置。以不匹配的默认环境摘要重现后，固定policy装配3项通过；只修测试，不改运行代码/环境/核心，也不跳过Linux门禁。后续新提交再次走完整发布。

## 最终配对回执

manifest SHA256：184cbe86a70dede7d35a0bd50137dc8c93d2bf5806c140bfd2b3a12eb4323bec；控制摘要：fb6beae3d23572a5ff379aa0537fe14e1256ee15708f8c618936e39866efa60a；前端200、匿名API401、公共数据200，paired-release-complete已提交。

[脱敏回执](../testing/evidence/research-design-release-20261204/receipt.json)及PNG留存，WebM在私有本机证据与GHA artifact。首run47310555235在apply前失败、未切生产，随后只修测试摘要装配并完整验证；不是绕过门禁。新设计实际正文触发词仍缺证据，未在生产追加模型或重开旧任务。
