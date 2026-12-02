# 2026-12-02 单篇文献解读生产发布

## 2026-12-02 生产已发布，线上业务回答待用户验收

本轮单篇文献解读已于 **2026-12-02 15:05（Asia/Shanghai）**完成前后端成对发布与成功指针确认。源码 `13aa5bb767dadd5d96b5cf3b2ebc270fe27a2161`，版本 `hub-runtime-13aa5bb7-46828484939001`。包含OpenCode 2.4.3、v11来源核对/部分交付与只读阅读投影；保持原布局、来源和科学数值规则。

生产只读核对：独立researchhub库、standard执行配置、OpenCode 2.4.3二进制完整性、现有管理员的医学文献解读Skill装配/审核/来源hash均通过。不是九项Skill全部装配或全体账号/配额/模型准入证明。未补权、未自动安装其他Skill、未新增真实模型请求或费用。

生产Playwright公开冒烟、截图和录屏通过；登录页/领域页/公开目录一致性及无效注册/找回链接等9项检查无页面异常。原生Chrome复查登录与H01显示正常。生产登录会话已过期，因此未登录回看受保护历史，也未发起线上新DeepSeek问题；不能以这些检查代替生产回答专业验收。历史回答不重写，需登录后主动新发问题体验新规则。

发布记录：[GHA 46828484939](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/46828484939)，[只读装配核对](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/46829994561)。旧服务和历史任务保持，无数据库迁移。精确回退基线与证据见下方发布记录。

## 发布前记录（历史保留）

以下是实施前准入、验证计划与当时状态，不代表当前仍未发布。用户明确授权“发布到生产”。

## 范围与基线

从生产最近成功提交 bddb640a9169820ad7e5be8f3a333db4bc8c6e8b 整理独立候选，不发布当前目录其他未提交内容。候选包括 OpenCode 2.4.3 与 V2 配置/客户端/共同执行适配、单篇文章 rh-article-response.v11 来源核对和部分交付、rh-article-reading.v1 阅读投影。原布局、来源校验、禁止编造数值、权限、计费和历史回答原文保持。

多篇文献输出显式固定生产原有 rh-article-response.v4，避免新的单篇默认规则改变其他输出契约；本机同步该兼容固定并通过10项回归。生产 smtp-registration 保留；私有核心摘要保持 5ae81a684c60472a31a71bdfbde1f2b7b22f2ac7b5f7132ca278d51ded6f7222。无数据库结构、角色/授权、旧系统或官网改动。

## 发布前验证

独立候选108项针对性检查通过，包含历史v3–v11回放、定性/数值来源约束、原始来源差异、阅读投影绑定、实际本机OpenCode单次受控Provider与失败传播；这些Provider均为合成回调，不是新增真实模型请求。候选前端构建5.25秒通过，保留既有大包提示。候选运行依赖闭包328个模块通过。

发布前还须在既有GHA构建的准确Linux镜像内，以 --network none 实跑OpenCode认证/进程隔离/MCP/持久化最终结果门禁；失败则不上传/切换。采用既有云助手＋OSS成对发布及自动回退，不创建云资源。

## 基线与回退

最近成功生产对为 hub-runtime-bddb640a-46660141322001（GHA 46660141322），实际发布仍从OSS当前成功指针重新读取并绑定精确摘要，禁止沿用过时指针。OpenCode V2回退需要同时恢复客户端、配置与二进制；不单换二进制，不删除新回答。旧版本可能无法读取新v11历史回答，应保留数据并明确暂不可读。

## 检查记录与限制

生产只读脚本 hub-runtime 的历史镜像硬编码已失效，GHA 46825584522 在只读元数据阶段停止；未触碰服务或数据。此次不修无关历史脚本，改用现有成对发布流程读取当前基线。

发布后核对成对版本、API/公开页面、浏览器与成功指针。上线不重放历史模型请求、不迁移本机任务/账号；若生产尚无v11新回答，只能证明代码与运行装配启用及历史兼容，不能冒称新付费业务结果已在生产复验。

## 最终证据与回退定位

| 项目 | 确认结果 |
| --- | --- |
| 独立候选 | 108项针对性检查通过；构建5.25秒；闭包328模块 |
| Linux准确镜像 | 17/17，实际2.4.3，无网络；合成Provider和MCP握手，不冒称真实PubMed调用 |
| 成对演练 | GHA46827385471成功；坏API、坏前端和退出后端均恢复旧对；哨兵服务/6类PG历史任务不变 |
| 生产发布 | GHA46828484939成功；apply→公开浏览器→finalize→cache均成功 |
| 线上装配 | GHA46829994561只读成功，医学解读Skill具名既有默认装配/审核/源hash匹配 |
| 页面和接口 | 9项公开Playwright检查通过，errors=[]；API业务响应仅metricsCalculatedAt变化，真实业务内容与发布前相同 |
| 新费用/模型 | 0；原本机账本与历史回答不改 |
| 未完成业务验收 | 生产登录后新问题、真实DeepSeek回答及用户专业签收；不自动追加请求 |

最终manifest SHA256：`a1cc3ff5cd6fa9530700cfacfced899d73ce2bd30541037e256d3e84aa997491`。回退对：`hub-runtime-bddb640a-46660141322001`，manifest SHA256：`d81afeb8752dc7c59e79c305e71445c4b474f71e2f7f36821e78de80d7d1096e`。只使用既有workflow rollback输入准确tag/hash并配对恢复；本轮未在生产主动回滚。

证据：[发布回执](evidence/article-production-release-20261202/release-receipt.json)、[只读装配](evidence/article-production-release-20261202/production-readiness.json)、[Playwright结果](evidence/article-production-release-20261202/playwright-result.json)、[公开页面录屏](evidence/article-production-release-20261202/public-browser.webm)、[Playwright页面截图](evidence/article-production-release-20261202/playwright-domain.png)。

生产`allDefaultSkillsEquipped=false`不属于本轮医学解读装配失败，医学解读的具名默认装配为true；不据此补装全部9项或宣称全部Skill可执行。既有普通账号、会话和模型额度照常生效。一次性只读核验在独立运维分支执行，未合入main或修改生产文件；不读取旧项目配置/容器、无DDL/GRANT/角色变更。
