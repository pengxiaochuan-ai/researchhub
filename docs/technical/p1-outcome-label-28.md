# P1 05.3 · S11 执行准备的结局标签

2026-12-28。由已确认的 PICO 生成执行准备候选时，输入「抑郁症状较基线的变化（合成演练拟定结局，量表版本与时点待确认）」被截成「抑郁症状较基线的变化（合成演练拟定结局」。原实现对整段结局文本按说明性后缀分割，误将括号内的逗号当成了结局与补充说明的分界，影响结局、表单和观测字段的显示。

## 处理范围

- 按中英文圆括号的嵌套层级识别分隔符，保留括号内的完整文字。仅在括号外沿用已有的测量工具、评估时点、待确认、具体说明和量表版本后缀识别规则。
- 普通并列结局保留原有次序和标点，不凭标点生成新字段或改变多个结局的访视映射。涉及 EEG 和其他结局的混合描述仍须人工核对适用时点。
- 沿用原有长度上限和候选审批要求，不回写已保存方案、个人编辑的执行准备或固定版本。

## 复核

在项目根执行 `node --test server/research-studies/execution-candidates.test.mjs`，覆盖原例、嵌套括号、并列结局、括号外的说明及含 EEG 的复合结局。此处仅核验候选生成与保存契约。生产复验需重新读取未保存候选，核对完整显示与来源版本。

修复前新增的两条测试均复现截断。修复后候选模块 15/15 通过，含执行准备、个人 CRF、移交和保存恢复的以下八个测试文件合计 73/73 通过，零跳过。未执行线上请求。

```sh
NODE_PATH=/Users/mac/aisciencesys/app/server/node_modules node --test --test-concurrency=1 scripts/research-execution-preparation-contract.test.mjs tests/research-execution-preparation-session.test.mjs src/{crf-submission,preparation-handoff}.test.mjs server/research-studies/execution-candidates.test.mjs server/research-execution/{crf-reviews,crf-materials,preparation-handoff}.test.mjs
```
