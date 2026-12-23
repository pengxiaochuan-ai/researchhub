# 02.3 由登记记录回查结果文献

生产初次检索分别按新近发表和登记时间得到记录，本批没有可对照的同号报告。复验目标是在论文和试验登记均获明确授权时，优先寻找登记中标为结果的文献，按 PMID 回到本次选择的论文索引核对。登记引用、自动关联及摘要中提及将继续分开标识，均不作疗效判断。

保留原检索词、发表或登记日期、文献类型、页数与记录数上限。读取按原权限复核，独立记录各阶段真实查询、地址、时间、成功失败和未读范围。无匹配与读取失败分开。不得从试验登记自动增加未选择的论文库，也不能用登记代替可读摘要。检索失败保留其他可核对结果与失败回执。

自动化回归使用合成数据，公开索引独立核对只验证查询语法。生产复验另行登记。

## 独立公开接口复核

北京时间 2026-12-24 00:30:07 至 00:30:14，使用原问“同时查询针灸治疗抑郁症的论文与临床试验，追查相同登记号。”。以当前检索编译、筛选和排序配合独立 curl 获取公开数据，四个请求均为 HTTP 200。未使用生产账号或模型，此处不能作为生产交付证明。

- [ClinicalTrials.gov](https://clinicaltrials.gov/api/v2/studies) 以 acupuncture、electroacupuncture、moxibustion 和 depression、depressive disorder 两组条件核对标题、适应证及干预。常规检索命中 75 条，读取 10 条。加入 `AREA[ReferenceType]RESULT` 命中并读取 2 条。
- [Europe PMC](https://www.ebi.ac.uk/europepmc/webservices/rest/search) 在标题及摘要保留同样主题。常规检索命中 2373 条，读取 10 条。加上 `SRC:MED AND (EXT_ID:22521855 OR EXT_ID:20692042)` 命中并读取 2 条。定向结果属于常规检索范围，命中数不相加。
- 最终展示上限仍为 10 条。核实 [NCT01634022](https://clinicaltrials.gov/study/NCT01634022) 与 [PMID 22521855](https://europepmc.org/article/MED/22521855)、[NCT01633996](https://clinicaltrials.gov/study/NCT01633996) 与 [PMID 20692042](https://europepmc.org/article/MED/20692042) 均对应登记标注的结果论文。[PMID 43113798](https://europepmc.org/article/MED/43113798) 仅在摘要提及 NCT02669576，本批未核对该登记。

## 回归

运行 `node --test server/ai-agent/{research-index,research-review,research-review-route,trial-crosswalk,syndrome-evidence,research-question,review-discovery}.test.mjs server/research-runtime/hub-turn-smart-search.test.mjs`，83 项通过。覆盖跨库总预算、单库不扩展、日期与文献类型、主题和 PMID 不符、重复记录、结果引用优先、查询错误与中途撤权。旧故障用例按请求域名注入各自的故障，适配登记优先的请求顺序。
