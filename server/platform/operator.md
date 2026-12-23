# 租户侧平台操作人

平台管理员独立身份须关联本租户的原生操作人，供计量服务校验角色并写入审计。受控运维过程仅创建专用账号，不改变现有账号角色、密码、权限或席位上限。

1. 已授权运维人员在目标租户指定的正式后端运行环境中执行 `node ops/platform-operator.mjs`。通过受控标准输入提供单个 JSON 对象。字段为 action（status、grant 或 revoke）、tenantId（必须等于部署绑定租户）、account（平台登录名）、actor（具名办理人）和 reason（事由）。不接收口令、二次验证密钥、指定账号 ID、角色或额度。
2. 首先 status 核对绑定，grant 开通，使用回执 operatorId 办理平台身份映射。业务权限和可管范围仍由独立身份文件限制。中断后再用 status 核对。同一状态的重复提交不创建第二个账号或重复变更记录。停用时先从平台授权中移除该租户，再在租户侧 revoke。各步骤需核对回执。禁止把已注销登录名重新分配给他人。
3. 专用账号 ID 固定由租户和平台登录名确定，标识为 rh-platop- 前缀。专用非邮箱用户名、不可验证的随机口令占位值、无邮箱或科研成员关系。登录签发与续期均排除此类身份。只针对该类型过滤 G02 账号列表及详情、个人额度分配、WP02 注册席位与邮箱重置。普通账号及历史原生角色原规则不变。撤销仅停用并递增原生认证版本，保留历史分录和审计。
4. 创建或撤销均在受控的目标部署事务、授权锁和账号创建锁内执行。历史账号不符合专用标识或无开户审计时拒绝修改。变更同时记录平台与主机办理人、原因、状态和对应操作人 ID。部署时后端包须包含该 CLI，运维入口不可挂到普通 Web 路由。

回归测试 `NODE_PATH="$PWD/.private/core/node_modules" node --test server/platform/operator.test.mjs server/auth/session.test.mjs server/auth/controller.test.mjs server/billing/account-quota.test.mjs`。单元测试使用内存合成账号，不写入真实租户。
