import test from 'node:test';
import assert from 'node:assert/strict';
import {assetReportReading as read} from '../src/asset-report-reading.js';
const table='| 指标 | 结果 |\n| --- | --- |\n| 总数 | 3 |\n| 均值 | 0 |\n| 样本标准差 | 2.645751311064591 |';
test('paired report: preserve comparison direction, keep original evidence out of the reading text',()=>{
 const original=['> 合成演练','## 观察值 · 配对变化（RECHECK 复查减基线）','','单位：分','',table,'','## 可复核附录','','受试者数固定结果路径：rowCount','变量标识：v1_change','固定表单版本：id','表单定义摘要：hash','### 运行与依据','- 分析快照：id','## 使用限制','仍须核对来源。'].join('\n');
 const body=read(original);
 assert.match(body,/观察值 · 配对变化（复查减基线）/);
 assert.match(body,/总数 \| 3 \|/);assert.match(body,/均值 \| 0.00/);assert.match(body,/标准差 \| 2.65/);
 assert.doesNotMatch(body,/附录|标识|版本|hash|快照|路径|RECHECK/);
 assert.match(body,/仍须核对来源/);assert(original.includes('2.645751311064591'));
});
test('legacy outputs with paths and no semantic variable label',()=>{
 const md=['受试者数：3（固定结果路径：`rowCount`）','## v1_baseline','','| 指标 | 结果 | 固定结果路径 |','| --- | --- | --- |','| 中位数 | -1.005 | `columns.v1_baseline.median` |','| 是否 | 不可估计 | `a.b` |','## 可复核来源','','- 方法运行：ref'].join('\n');
 const body=read(md);assert.doesNotMatch(body,/rowCount|v1_baseline|路径|方法运行/);assert.match(body,/指标 1/);assert.match(body,/-1.01/);assert.match(body,/不可估计/);
});
test('group report preserves counts, missing values, signs and very small nonzero measurements',()=>{
 const data=['| 组别/时点 | 有效/适用 | 均值 | 中位数 | 样本标准差 | 最小–最大 |','| --- | --- | --- | --- | --- | --- |','| 观察组 | 2/3 | -0.0003 | 2.014 | 不可估计 | -1 – 2.745 |','| 参照组 | 0/0 | 不适用 | 不适用 | 不适用 | 不适用 |','## 可复核来源','','整课题运行组：rg'].join('\n');
 assert.match(read(data),/2\/3 \| -3.00e-4 \| 2.01 \| 不可估计 \| -1.00 – 2.75/);
 assert.match(read(data),/0\/0 \| 不适用/);assert(!read(data).includes('运行组'));
});
test('ordinary Markdown, IDs, years, code samples and unsupported tables are not rewritten',()=>{
 for(const original of ['正文 2026 年 4.0123','## 可复核附录\n\n用户原文','~~~md\n'+table+'\n~~~','| 指标 | 结果 |\n| --- | --- |\n| 文献编号 | 123.456 |'])assert.equal(read(original),null);
});
