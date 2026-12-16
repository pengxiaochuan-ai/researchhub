# 失败取证与研究设计误拦发布（2026-12-16）

用户授权：合并到远程main并发布到生产；没有追加付费模型验证授权。本轮范围是4e7c717f与d06e78a9两份独立提交及必要的生产独立key持久化适配。以de76da4为远程基线，保留品牌/资料修改，版本记录仅解决双方新增记录冲突。

发布前：126项定向测试通过，前端构建通过；原始raw、Cookie、key不进入Git。Linux镜像内免费门禁增加取证、独立key、重放CLI与EEG规则测试；原3GiB API上限、既有云助手＋OSS成对发布/回退保持。生产key默认位于既有Hub持久挂载/run/researchhub-ai-ledger/research-design.key，0600、32字节，目录0700同UID；原子发布、不覆盖旧key或账本，无新增挂载/数据库/云资源。

发布未执行时本文件不代表生产已启用。后续记录准确release commit、Actions run、成对应用与finalize、只读浏览器及key持久化技术证据；模型实际调用仍0，不能将发布/免费重放等同新科研回答专业验收通过。

首轮Actions 49794947602在生产切换前的Linux免费门禁失败：56通过/1失败，design-skill测试新增诊断授权静态依赖提前调用coreDependencyRequire，读取镜像旧默认digest导致CORE_MANIFEST_MISMATCH。修正仅为该测试在动态加载前绑定本Git发布release-policy固定coreDigest；不改变业务代码、core锁或生产配置，不跳过测试。
