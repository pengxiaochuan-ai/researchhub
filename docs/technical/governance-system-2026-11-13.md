# P6 系统配置：现有对账与只读服务状态

## 边界

G05 通过 `systemConfigTarget` 仅携带合法的唯一 record 转到 G02 的 AI 用量与对账。BUG-26 沿用末尾服务状态区、原有对账权限和账本。无数据库变更、无授权写入，不发送邮件、不发起生成。

## 接口与权限

`GET /api/governance-system/status` 接受无参数读取或仅 `?refresh=1` 手动检查。拒绝其他参数和重复参数，响应使用 `Cache-Control: private, no-store`。依赖检查前后用两次独立只读事务核对当前租户、账号 ID、启用状态、tenant_admin、isTenantAdmin 和 authVersion。不得根据邮箱、前端菜单或旧 JWT 孤立角色放行。外部网络等待期间不持有数据库事务。

响应包含 schema、observedAt、retryAfterMs 和 services。每个服务仅含 key、固定 label、configuration、check.status、check.checkedAt 和可选的白名单 check.reason。配置为 configured、missing 或 unknown。结果为 passed、failed 或 unknown。未启用记录配置核对时间。超过 120 秒结果失效。observedAt 为读取时间，缓存命中沿用各依赖实际完成时间。不得回传配置正文、密钥、端点、模型标识、路径、内部错误或供应商余额。

## 检查范围

| 服务 | 检查依据 | 限制 |
| --- | --- | --- |
| 账号登录 | 调用者会话与当前管理员身份两次核对 | 不重放密码或新建会话 |
| 注册与找回邮件 | SMTP 握手，正式连接要求 TLS，本机捕获单列 | 不认证或投递，不证明到达收件箱 |
| 文档解析 | 固定服务 /health 的 ok 严格为 true | 不提交文档 |
| 向量检索 | 服务模式且 /health 的 ok 为 true，模型与服务端指定值一致（默认 BAAI/bge-small-zh-v1.5），维度为整数 512 | 不发送内容，不判断检索质量 |
| 科研 AI | 读取本租户启用的科研 Agent 和有效配置，核对 knowledge.search 与服务端模型路由，再经固定 [DeepSeek 模型目录](https://api-docs.deepseek.com/api/list-models/) 检查目标模型 ID | 不允许重定向，不核销额度，不证明生成或余额 |

G02 首次加载和可见期间每分钟刷新，隐藏时暂停。单部署租户内合并并发，仅缓存脱敏结果，自动检查至少间隔 55 秒，手动至少间隔 15 秒，retryAfterMs 提供剩余等待时间。依赖并行检查，每项预算 3.5 秒。超时、连接失败、拒绝、模型或维度不匹配与暂时无法核实分别呈现。

## 前端与恢复

GovernanceServiceStatus复用共享Button与DirectoryIdentity，状态请求独立于账本读取。身份checking/unavailable、账号版本变化和卸载立即隐藏／失效旧数据，generation与sequence丢弃迟到响应。网络／5xx只显示可恢复错误；401／403先按HTTP状态处理，不依赖错误正文JSON，不回传原诊断。2xx须五种唯一服务与枚举／时间满足契约，畸形响应拒绝。

原对账页加载新列表时，核对按钮及open入口暂时阻断，避免筛选已切换但仍操作旧行。结算权限、未知用量保留、在途保护、原键防重／回执规则不改，本轮没有调用resolve。

## 验证与限制

BUG-26 范围及验收证据见[第三轮回归](../testing/round3-health.md)。以下仅为原 P6 基线。

[验证报告](../testing/governance-p6-2026-11-13.md)记录10项新增契约、24项相关、652项当次前端测试、6.35秒隔离构建、真实PG只读与Chrome九组路径。新增数值为测试数量／构建耗时，不是模型生成的科研数值。独评1Important已修补后作者回归，无第二轮独评。本机重载的协调判断错误有留痕，不把其他会话快照当作安全排空证据。
