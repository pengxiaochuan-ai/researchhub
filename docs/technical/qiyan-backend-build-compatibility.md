# 岐研后端构建对已核准运行内核的兼容

2026-12-21 · 适用本机独立后端构建，基于 ResearchHub `3ab54e8`。本项不改变线上工作流、数据库、运行时权限或镜像策略。

## 问题和选择

`prepareBackendPackage` 原流程假设提供的是待适配原包。当前本机 `.private/core` 已封存知识管理等兼容修改、原生 Prisma 生成目标、依赖锁和补丁历史。再按原始文件摘要执行知识适配会触发漂移拒绝。重复安装还可能使已批准的依赖锁变化。

沿用仓库 `deploy/release-policy.json` 中的最终 `coreDigest` 作为唯一复用判断。调用者传入经 `realpath` 展开的内核目录，依旧拒绝直接以软链接为内核根。无论走哪条路径都先验证内核清单摘要、条目、文件内容和额外文件，再只复制清单列出的内容。

- 仅当预期摘要严格等于既有政策最终摘要时，原样复制清单并在输出目录重新验证。同刷新流程核对 Nodemailer 的锁定版本，拒绝未审核依赖变化。此轮转换列表为空，封存内核内部的历史适配记录随清单保留。不执行适配、改写 schema、更新锁或调用 npm。
- 其他输入继续走原始适配流程，不能通过伪造运行标记、文件名或自行封存来获取已核准身份。已有 `refreshBackendHub` 仍先验证整包，再替换 Hub 代码。
- 需要新依赖或改变受控内容时，沿用原审批流程，不能以手工替换摘要绕开。

## 复验方式

在仓库根目录选用不存在的输出目录，执行下列命令。上下文包含私有源码，不得提交或上传。真实成品验证需使用受准基础镜像与依赖，并单独核对镜像内的 Node、内核摘要与后端入口。

```sh
node --test deploy/backend-package.test.mjs deploy/core-bundle.test.mjs
node deploy/backend-package.mjs "$(realpath .private/core)" "$(node -p "require('./deploy/release-policy.json').coreDigest")" .tmp/research-live/backend-context
node --input-type=module -e "import {verifyBackendPackage} from './deploy/backend-package.mjs'; const v=verifyBackendPackage('.tmp/research-live/backend-context'); console.log(v.coreDigest,v.hubDigest,v.hubFiles.length)"
```

## 本轮结果与边界

2026-12-21 在本机工作树先复现原错误 `CORE_KNOWLEDGE_ADAPTATION_DRIFT`，更改后打包与内核用例 8/8 通过。另测历史知识权限适配时，独立工作树缺少该套件硬编码的同级 `app/server` 路径，首次有 3 项无法加载 `study-group-context`。将未改动的套件和已有内核映射到临时目录预期位置，4 项通过，另 4 项依赖原始未适配内核的测试按套件条件跳过。本轮未拿已适配的内核冒充原始包。

- `.tmp/research-live/backend-context` 内核摘要为 `2826fd6ef0106a40e253584d5fb28d1f99abeed04752f5693869aaa845ec2d03`，Hub 摘要为 `6ab977e3e97ecc161b9984d5f15a3eb3d2b2962f17ae20bc0887fd0e7beb8eb9`。复核 475 个内核文件、1909 个 Hub 文件，官方入口静态依赖遍历 419 个模块。研究问答与索引模块同工作树逐字节一致。
- 本机缺少官方 Dockerfile 所需的 `node:22-bookworm-slim` 缓存。未拉取镜像或改动 Docker 配置。另用已有 `researchhub-k01-bridge:b2dc0ba1` 的 Linux ARM64 Node 22.23.5 运行环境，校验内核依赖清单、依赖锁和 Prisma schema 相同后复用已安装依赖，源码及清单单独装入 `/opt/pack`。离线兼容镜像 `838bea2e988b` 仅用于验证，不能作为正式发布镜像。
- 非 root 容器关闭网络、文件系统只读。成功复核整包，加载 Prisma、Nodemailer、运行时基础模块、研究索引和综述模块。对原题启用智能搜索时实际选择 `hub-evidence-review.v1`，主索引为 Europe PMC。索引 15 项、问题解析 6 项、综述 8 项均在此离线容器通过。未启端口、连接数据库或在容器中调用线上索引、模型服务。此证据不覆盖目标环境启用、在线检索或最终科研答案质量。
- 本机复核证据存于 `.tmp/research-live/` 内的 `backend-compat.Dockerfile`、`backend-compat.iid`、`backend-compat-smoke.mjs`、`backend-compat-smoke.json` 及三份 `backend-compat-*.tap`。重跑兼容镜像核验可执行以下命令。

```sh
docker run --rm --network none --read-only --pull never -i --entrypoint node "$(cat .tmp/research-live/backend-compat.iid)" --input-type=module - <.tmp/research-live/backend-compat-smoke.mjs
```

## 最终代码复核

完成引用和条件提取修复后再次从已批准内核执行完整打包。最终上下文位于 `.tmp/research-live/final-context`，Hub 摘要为 `a41aee051f237b8051b338aa5d0653d3bbb3c90473f69574e4b101381e432e2f`。内核摘要、475 个内核文件、1909 个 Hub 文件、419 个入口依赖复核无误。再次生成离线兼容镜像 `1293f4816bcc`，同样在 Linux ARM64、Node 22.23.5、非 root、只读、无网络条件下校验。索引 15 项、问题解析 6 项、综述 13 项通过。最终复验记录为 `final-compat.json` 和 `final-*.tap`。没有累计初测和复测次数。

后续尝试拉取正式 Dockerfile 默认 Node 基础镜像时，Docker Hub 清单请求超时。没有替换正式镜像源或调整 OpenCode 的 Linux x64 锁定策略。本机离线镜像用于检查代码包和依赖，真实服务实测在 macOS 的既有 19501、19502 入口进行。二者不能合并宣称正式发布镜像或生产环境通过。
