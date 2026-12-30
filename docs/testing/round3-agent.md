# 第三轮回归 · 科研问答与智能搜索

2026-12-30，AI-06 / BUG-06，AI-13 / BUG-07。范围限于学术问题理解、领域命中为空时的下一步与公开检索条件。原页面布局、研究上下文、计量、权限、审核及对话原文不变。

## 复现与原因

原 Word 缺陷表中的两个例句未包含用例明细里的前缀「【UI回归测试1230】」。用例明细实际输入如下。

1. 【UI回归测试1230】电针治疗抑郁症有哪些高质量随机对照试验？请简要列出并注明来源。
2. 【UI回归测试1230】针刺治疗失眠的随机对照试验证据如何？

旧编译器把前缀视作无法保留的检索条件。前者在本领域按整句字面查找，不能生成随机试验检索选项或空结果后的公开检索操作；后者开启智能搜索后需补充条件。去掉前缀后两题均可形成文献计划。目录论文总数不代表研究者获准用于问答的文献数。

## 验收标准

- 新建对话填写无标签及带非语义任务标签的等价问题，核对主题、试验类型、质量限制、日期、篇数及来源。仅去掉可明确区分的单个题签，未知标签、人群、药物、排除条件和隐私范围不得被悄悄忽略。历史消息和原始操作依据仍保留原文。
- 未开启智能搜索时可选只查有权使用的领域资料。若无当前可用依据，保留问题和用量说明，在具备权限、可编译且没有私有上下文时提供仅本次公开检索。无权限、私有材料或明确不联网时不自动外发，不开通权限。
- 开启智能搜索后仅使用经过核实的概念和检索限制。证据不足时不将普通题录宣称为高质量试验。验证用户可读取题录、原文摘要和来源，生成失败时保留已核实结果。
- 两条原题之外还要验证陌生主题、不同题签、标签内敏感信息及标签外条件。单元与浏览器模拟不能替代真实生产检索和生成验收。

## 本机核验

- 题签只用于识别问题的呈现格式。检索编译与领域问答的模型输入去掉确定无歧义的题签，操作原文和会话历史仍保留。两题及另一个指定 PubMed、近三年和篇数的焦虑主题分别测试五种题签。检查公开检索和只查领域资料，包含未知题签、敏感标识、限人群等反例。
- 设置 `RH_PLAYWRIGHT` 后使用 Chrome 执行下列回归，135 项通过，0 跳过。浏览器测试使用实际输入、消息及检索组件和模拟任务回执，核对取消后原问题保留、不开启智能搜索时仅查本领域、空结果后须本人启动公开检索、禁用及缺少检索选项时不外发、智能搜索已开启时保留选择。
- 证据包括 `qa-all.log`、`trial.png`、`empty.png` 和 `heading.webm`。可将 `RH_QUESTION_EVIDENCE` 指向已有目录保存浏览器证据。未调用付费模型，未验证生产检索源及生成内容。发布后仍需在普通账号核对实际来源、题录、摘要、生成质量和用量记录。

```sh
node --test server/ai-agent/*question*.test.mjs server/ai-agent/{research-heading,research-review-route,research-review,review-range,network-intent,skill-routing,literature-query}.test.mjs server/research-runtime/hub-{turn,turn-smart-search,model-budget,model-execution}.test.mjs server/hub-sources/agent-question-plan.test.mjs scripts/hub-agent-contract.test.mjs tests/agent-{quota-failure,review-papers-browser,question-composer,research-heading-browser}.test.mjs
```
