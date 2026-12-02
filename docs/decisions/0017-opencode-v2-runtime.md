# ADR-0017：Hub升级OpenCode 2.4.3

## 2026-12-02 生产已发布，线上业务回答待用户验收

本轮单篇文献解读已于 **2026-12-02 15:05（Asia/Shanghai）**完成前后端成对发布与成功指针确认。源码 `13aa5bb767dadd5d96b5cf3b2ebc270fe27a2161`，版本 `hub-runtime-13aa5bb7-46828484939001`。包含OpenCode 2.4.3、v11来源核对/部分交付与只读阅读投影；保持原布局、来源和科学数值规则。

生产只读核对：独立researchhub库、standard执行配置、OpenCode 2.4.3二进制完整性、现有管理员的医学文献解读Skill装配/审核/来源hash均通过。不是九项Skill全部装配或全体账号/配额/模型准入证明。未补权、未自动安装其他Skill、未新增真实模型请求或费用。

生产Playwright公开冒烟、截图和录屏通过；登录页/领域页/公开目录一致性及无效注册/找回链接等9项检查无页面异常。原生Chrome复查登录与H01显示正常。生产登录会话已过期，因此未登录回看受保护历史，也未发起线上新DeepSeek问题；不能以这些检查代替生产回答专业验收。历史回答不重写，需登录后主动新发问题体验新规则。

发布记录：[GHA 46828484939](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/46828484939)，[只读装配核对](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/46829994561)。旧服务和历史任务保持，无数据库迁移。精确回退基线与证据见下方发布记录。

### 先前实施与验证记录（历史保留）


状态：Accepted（2026-12-01用户授权升级；本机适配及有界真实请求通过，生产未发布）

背景：1.18.27在延迟Provider下出现随机高CPU/超时，1.19.6免费对照也未证明修复。用户明确要求直接升级依赖再检查。

决定：固定官方稳定@opencode/cli 2.4.3的Darwin arm64与Linux x64 baseline归档/二进制hash。安装器校验官方npm来源、SHA512、包名、版本、文件清单和SHA256。保留原版本回退，不修改旧系统安装或源码。

V2更改了服务API和配置契约，不能将旧客户端直接指向新二进制。Hub维护受限V2适配，单次prompt后读取真实最终消息；每个临时子进程独立目录及一次性Basic认证，仅受控loopback Provider能力，不接收真实模型、Codex或Anthropic凭证。已装配Hub Skill与原授权、来源、科学数值、计费规则不变。调用前后继续校验当前执行；失败保留已知真实用量，不补发模型或旁路交付。

验证：先免费立即/延迟/取消/错误及六调用方回归，再原日常入口和有界真实模型、浏览器、专业效果验收。依赖安装成功与故障解决单独记账；门禁失败不使用剩余付费请求。真实发布另行确认。

依据：[官方稳定发布](https://github.com/anomalyco/opencode/releases/tag/v2.4.3)、[V1迁移规则](https://opencode.ai/docs/migrate-v1/)、[V2 API](https://opencode.ai/docs/api)、[Provider配置](https://opencode.ai/docs/providers)。

本机结果：14秒重复与30秒延迟通过，真实任务cmx4p7o0w0005lui93tuvhi0l确认version=2.4.3、1 Provider请求、9466 Token、settled。专业结果有条件通过并保留摘要/正文差异P2；旧视频过期夹具不自动续权。详见[升级测试与回退](../testing/opencode-v2-upgrade-2026-12-01.md)。
