# 访视原件必采与重新核验

本轮目标是让研究者先在方案中声明每次访视所需的原件，采集时能看见还缺什么，独立审核人完成访视时可以核实原件，后续另走已批准的提取和统计流程。适用于新增正式研究配置。不改既有归档数据、私有内核或数据库结构。

## 方案契约

每个指定访视的每个必采模态只保存一条 `kind: modality_file`、`required: true` 要求。配置只允许 `sourceKind: raw`、下表的 `modality` 与可选的 `pairRole`（`baseline` 或 `followup`）。配对角色标明分析用途，不代替访视身份，不参与原件匹配。普通访视可以省略配对角色。

| 代码 | 模态 | 采集项 |
| --- | --- | --- |
| RAW_TONGUE | tongue | 舌图原件 |
| RAW_AUDIO | audio | 语音原件 |
| RAW_EEG | eeg | EEG 原件 |

模板复用和保存采用同一校验。保留既有未标注原件的文件要求以及演练使用的预处理特征要求，后者不能满足原件必采。

## 完成条件

- 依旧通过服务端授权的研究、受试者、访视和当前方案身份查找。只承认归档到本次访视的原件，检查模态、原件来源、未删除状态、归档人、存储摘要和登记记录。逐项显示缺口，不向审核人暴露私人会话或对象地址。
- 研究范围的归档审计和原件记录用于独立审核。私人会话登记表实行本人隔离，不替换数据库当前账号。完成与重新核验时另行检查存储对象的实际元数据，校验不通过则保留原状态。
- 读取访视仅投影可匹配的原件，不写达成记录。完成时由内核沿用既有权限、知情同意、表单锁定、版本与幂等控制，绑定核实后的原件编号和摘要。重新核验保留原完成时间和证据历史。技术测量结果不能代替正式特征审批与分析放行。

## 验收范围

覆盖各模态、旧方案兼容、错误代码或角色、错人或错访视、错误模态、预处理文件、缺失或变更的存储凭据、完成与重新核验。接口和界面验证分别记录，合成测试不代表生产验收。

## 读写边界和恢复

- 原件识别依据为正式方案、对应的访视及受试者绑定、入组和方案版本、`kind=raw`、模态、归档接口来源、格式检查记录、文件登记摘要、研究范围的归档审计。审核人只读本研究的审计和原件记录，不读取采集人的私有会话表。
- 配对访视在此基础上要求同一受试者、同一次入组、同一方案两次配对访视均由同一个采集账号归档，每个模态一份。将测量回执与原件、采集账号、登记和审计关联。未测量时，由采集人从「文件与处理记录」计算或重试采集质量测量。重复归档或混用账号需要研究负责人核对，本次没有新增删除或改绑操作。普通原件要求不强加配对限制。
- 访视详情用对象元数据核对大小、摘要、原件、账号和会话。列表只读归档、审计和库中摘要，不逐项请求对象存储。详情返回 `visit.originals`，键为必采要求 ID。状态包括待归档 `missing`、多份来源 `multiple`、账号不一致 `collector`、登记未核实 `unverified`、待质控 `quality`、存储无法核验 `storage`、列表已登记 `registered` 和详情已核验 `verified`。未核验不放行。采集清单和集中审阅使用同一份当前详情，版本或访视不符时提示刷新。
- 采集优先衔接现场表单，再定位尚未核验的原件。完成和重新核验均在已有事务内重新检查，限制内核本次可选的文件来源，核对完成证据的有效性后才写回执。对象元数据核对不等于重新解码或重新计算全文件摘要，真实提取继续执行原有校验。

## 本机验证记录

- 访视、采集、配置和模板测试 245 项通过。覆盖错误人次、模态、状态、摘要、档案审计和测量回执，含未保存达成记录时跳过已核实原件、集中审阅版本匹配和存储错误。
- `server/research-execution/visit-originals-pg.test.mjs` 在保护性回滚库通过。3 名合成受试者、5 次实际访视、15 份合成原件，一人按用例缺少复测。普通采集人不能完成，独立审核人可完成。替换为预处理、移除技术测量、中断对象存储和跨访视更换归档人均被阻断。恢复后完成，验证同键重放与摘要变化后的重新核验，原完成时间保留。
- `server/research-execution/visit-originals-browser.test.mjs` 使用既有 19501、Chrome、合成身份和事务绑定的 Nest 控制器，通过 S09 存储不可用、恢复、三项已核验、集中审阅同步、打开完成确认并取消。合成测试的对象存储为内存实现。此次没有生产发布、真实身份登录或线上对象存储验证。
- 本机截图和录屏位于 `.tmp/required-originals-1228/`，本次成功的截图为 `blocked.png`、`verified.png`、`review.png`，录屏为 `page@b2e68654e79842b6138d5fb9be152e8e.webm`。

复测命令（从 ResearchHub 根目录执行）

```sh
node --test tests/{capture*,formal-capture*,visit*,form-capture*}.test.mjs server/research-execution/{visits,protocols,protocol-templates.behavior,visit-originals}.test.mjs
RH_TEST_WORKSPACE_ROOT=/Users/mac/aisciencesys RH_EEGLAB_PYTHON=$PWD/.tmp/eeglab-ingestion-2026-11-19/venv/bin/python node --test server/research-execution/visit-originals-pg.test.mjs
RH_ORIGINALS_PG_BROWSER_TEST=1 RH_TEST_WORKSPACE_ROOT=/Users/mac/aisciencesys RH_EEGLAB_PYTHON=$PWD/.tmp/eeglab-ingestion-2026-11-19/venv/bin/python node --test server/research-execution/visit-originals-browser.test.mjs
```
