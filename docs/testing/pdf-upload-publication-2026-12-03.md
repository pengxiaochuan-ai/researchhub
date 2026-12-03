# PDF上传兼容修补 · 生产发布 2026-12-03

## 2026-12-03 · 已发布，原件生产上传恢复，等待用户保存决策

准确候选517b46d7e3ec3f392e033802ac4067cc3e03eff8已完成成对发布、公开Playwright九项、finalize及整次成功。版本hub-runtime-517b46d7-47040211842001，最终manifest SHA256 318de2d69c997aaa3e36226690fb5ded885d7869d0ce6c4fc618ff2e92f0f694。发布运行47040211842；前后只读47041441077/47042386022确认实际API源码517b46d7、新核心2826fd6ef0106a40e253584d5fb28d1f99abeed04752f5693869aaa845ec2d03、API内存3221225472字节、OOM0、重启0。不能把该单次负载称并发容量认证。

真实Chrome/Playwright使用原admin、原合成范围、原表单的“我的个人库”选项，创建个人私有库cmx73yq3u0006rz07sodkwgng，仅上传原BMJ PDF一次。POST201/queued1；task cmx73ysgn000hrz07lrrn122e进入解析后到达blocked/awaiting_confirmation（75%），未再出现不支持安全格式，docId=null。个人库owner与原账号相符；保存和不保存按钮真实可见，未点击两者，也未审核或发送AI问题。浏览器关闭后正常受保护状态接口再次确认仍等待用户决定，未产生知识文档/可检索内容。提示本身不能证明文章实际含患者身份信息。

首轮测试漏选管理员表单的个人选项，已在上传前断言停止，仅留一空租户库cmx73u12z0002rz07pyupoh1i，0文件；保留该装配失败。不改产品默认值、不向该空共享库上传、不删除历史。纠正已有选项后才进行上述唯一原件上传。原PDF始终2169137字节，上传输入SHA256 5b2d2257f228a8064fb7236c3cc2c582fc7a3f27c7d7e74ec78e3cdad96d350e；该SHA是本轮原件/上传输入一致性记录，不冒称另行重读OSS文件的独立校验。

页面、账号/密码/角色/Study权限、原有保存及审核规则、standard、smtp-registration和API3GiB保持。实际发布计划databaseChanged=false，未执行数据库迁移；新增模型请求0、无充值、未新建云资源、旧系统未操作。原件尚未保存为文档，用户本人业务验收待确认；技术上线和格式恢复不能替代保存/审核/检索验收。

原admin可从[本次生产导入恢复链接](https://hub.pengxc.com/pages/k01/?studyGroupId=rh-kb-local-b0e2af9d-group&researchProjectId=rh-kb-local-b0e2af9d-project&kbId=cmx73yq3u0006rz07sodkwgng&importTaskId=cmx73ysgn000hrz07lrrn122e)继续，按本人核对结果作保存选择；不要重复上传。该链接不授予其他账号访问私有库的权限。精确回退仍为前一pair/manifest（下方基线），通过既有workflow rollback及5ae↔2826证明配对执行，不单换组件或删历史。

证据：`docs/testing/evidence/pdf-upload-publication-20261203/`含发布回执、前后实际配置、原件上传/确认框截图和录屏、公开浏览器九项结果。完整科学PDF、密码/Cookie及解析全文未加入Git/Notion。下方执行中条目保留为历史，以本节为准。

用户已批准本次发布。候选517b46d7e3ec3f392e033802ac4067cc3e03eff8，准确父99b1aec5与实时main一致；原生产版本9abf3655，pair为hub-runtime-9abf3655-46923130844001，manifest e7874e95da4f6d8234529813cd80b6b551577bb3877f89d4e23a115a8609e682。

## 范围与前置验证

仅发布已确认PDF头前0–16字节ASCII空白兼容及必要的精确核心摘要/升级/回退门禁。不改原件、页面、权限、科学内容、审核、API3GiB及邮件配置；不新增模型调用、充值或云资源。目标封存核心2826fd6ef0106a40e253584d5fb28d1f99abeed04752f5693869aaa845ec2d03；此前5ae81a核心仍是精确可回退版本。原PDF不在Git候选中。

29项JS、56项发布回归、构建与独立复核通过；本机原件上传/11页解析及原恢复/保存确认入口已实测，尚未替用户保存、审核或索引。候选直接核对提交对象，所有guard SHA匹配，旧成果和脏工作区分离。

## 发布执行记录

现有workflow_dispatch release模式：[GHA47040211842](https://github.com/pengxiaochuan-ai/researchhub/actions/runs/47040211842)。当前等待Linux门禁、成对apply、公开Playwright、finalize及整次成功，不以构建或上传成功冒称已发布。

生产浏览器原会话已过期；通过既有原admin正常登录接口成功，随后/me核对原账号、原租户与原合成研究范围，未改账号/密码/角色。发布后仅在该账号的个人私有知识库上传原件验证一次；不点击保存/不保存，不审批，不发送AI问题，保留人工决定。准确版本、原SHA、实际状态、截图/录屏与未完成边界随后追加。

## 发布后独立总评

独立只读总评确认发布/配置/浏览器证据一致，无新增阻断。允许称生产发布和原PDF格式拒绝修复；上传、人工保存、审核、可检索永久分开。两份新库中首份为空、无文件，不能声称无业务写入；没有保存决定、审核、AI请求。原件身份信息告警仍需用户核对，不据提示断言含患者身份。
