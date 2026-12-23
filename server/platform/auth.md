# 平台管理员身份与会话 · T01、T02

仅供经授权的运维人员在岐研后端主机上办理。身份存储不提供 HTTP 开通入口，不读取科研登录 Cookie、JWT 或仓库身份。平台身份只用于计量，不能登录普通科研工作区。

## 配置和开通

- 沿用 Node 22.13+ 后端，懒加载内置 SQLite。设置 HUB_PLATFORM_AUTH_DIR 为专用持久化目录的绝对路径，由运行账号独占（0700）。身份文件为 platform-auth.sqlite（0600），保存在受保护的本地磁盘，禁止放进源码、静态目录、应用日志或共享网盘。多个进程须看到同一受保护文件和本机文件锁。它只保存身份、登录限速、会话摘要与身份审计，不复制科研数据或额度账。未配置、权限过宽或文件异常时拒绝平台访问，不影响普通科研登录。
- 已授权运维人员在运行账号下执行 `node ops/platform-identity.mjs`，通过受控管道向标准输入提供一个 JSON 对象，禁止把凭证写入命令行、日志或提交到仓库。actor 填具名授权操作人，系统同时记录主机账号、时间、原因和变更前后范围。只有掌握主机文件写权限的运维人员才能维护身份。
- 首次开通使用 action=grant，填写 actor、reason、account（具名且不可回收复用的英文标识）、name、password（至少 14 字符）、secret（用安全随机源生成的 20 字节密钥编码为 32 位 Base32 大写无填充）、tenants。密码与二次验证密钥分通道交付，由当事人在个人验证器内设置 TOTP / SHA-1 / 30 秒 / 6 位。密钥与备份须按凭证管理。运行时仅保存带随机盐的 scrypt 密码摘要，验证器密钥需可读，在主机侧保护。
- 每个租户条目含 id、operatorId（该人在目标租户的有效平台操作账号）、permissions（read 必选，可增 adjust、resolve）和 excludeAccountIds。授予 resolve 前独立核验人员与全部业务账号关联，填入非空 excludeAccountIds（登记时自动包含 operatorId），无法确认不得开通。业务请求须再次验证租户状态和本地操作人，禁止本人核销。
- 调整范围使用 action=scope 加 actor、reason、account、tenants。重置密码和二次验证使用 action=rotate 加 actor、reason、account、password、secret。停用使用 action=revoke 加 actor、reason、account。重新开通已撤销身份使用 grant 并重新核验归属。每次变更立即作废原有会话。撤销人员权限后不要从旧备份直接恢复访问。
- 登录和撤权写入身份文件 audit 表，禁止复制整库给非运维人员。按运维制度归档审计、监控空间和时钟。正式环境要求 HTTPS 和持久化存储。

## 接口

平台接口挂在 /api/platform 下。POST /login 使用 account、password、code。GET /me 回读当前身份，POST /activity 仅在真实前台活动时续期 12 小时，POST /logout 注销当前会话。POST 走现有同源 JSON 校验。登录和回读仅提供 id、name、授权租户编号及权限。每次读写由服务端 authenticate(req) 重读当前授权，写操作还须在目标事务锁内再次校验。

测试命令为 `node --test server/platform/auth.test.mjs`。仅使用临时合成身份文件及一次性 HTTP 测试监听，结束后移除，不操作本机正式账号。
