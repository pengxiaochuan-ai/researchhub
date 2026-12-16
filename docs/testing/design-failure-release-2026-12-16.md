# 失败取证与研究设计误拦发布（2026-12-16）

用户授权：合并到远程main并发布到生产；没有追加付费模型验证授权。本轮范围是4e7c717f与d06e78a9两份独立提交及必要的生产独立key持久化适配。以de76da4为远程基线，保留品牌/资料修改，版本记录仅解决双方新增记录冲突。

发布前：126项定向测试通过，前端构建通过；原始raw、Cookie、key不进入Git。Linux镜像内免费门禁增加取证、独立key、重放CLI与EEG规则测试；原3GiB API上限、既有云助手＋OSS成对发布/回退保持。生产key默认位于既有Hub持久挂载/run/researchhub-ai-ledger/research-design.key，0600、32字节，目录0700同UID；原子发布、不覆盖旧key或账本，无新增挂载/数据库/云资源。

发布未执行时本文件不代表生产已启用。后续记录准确release commit、Actions run、成对应用与finalize、只读浏览器及key持久化技术证据；模型实际调用仍0，不能将发布/免费重放等同新科研回答专业验收通过。

首轮Actions 49794947602在生产切换前的Linux免费门禁失败：56通过/1失败，design-skill测试新增诊断授权静态依赖提前调用coreDependencyRequire，读取镜像旧默认digest导致CORE_MANIFEST_MISMATCH。修正仅为该测试在动态加载前绑定本Git发布release-policy固定coreDigest；不改变业务代码、core锁或生产配置，不跳过测试。

## 2026-12-16 已发布回执

代码c0bc3bbe已发布：[Actions 49796250231](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/49796250231) success；版本hub-runtime-c0bc3bbe-49796250231001。最终manifest bc10e0dfc4f1a9eefebc28f9bc54ae213e5d5538dfe806b392823c8e56cffd4a。Linux免费门禁及3GiB资源测试、成对apply/finalize与公开浏览器通过；前端200/API匿名401/公共数据200，旧服务及历史任务保持，无数据库迁移。

管理员Chrome真实只读验证：登录工作台、原OpenCode回答及6来源可读，来源详情往返刷新后任务/消息不增；普通会话无EEG常驻提示，新诊断路径对无旧证据返回409/HUB_DIAGNOSTIC_NOT_CAPTURED。最初脚本诊断POST漏Origin/Referer返回403，补齐后正常；一次登录超时后重访通过，私有失败记录保留，未修改生产权限。最终pageerror=0，新模型0、业务写入0。

正式装配启用独立持久诊断key，镜像已实际健康启动。尚未新建生产模型失败验证真实捕获，也未做新科研回答专业验收；历史失败保持，发布与旧回答回看不等同新业务验收。

[脱敏发布证据](evidence/design-failure-release-20261216/receipt.json)。
