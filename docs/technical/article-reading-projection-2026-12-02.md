# 单篇回答只读阅读投影

本次只新增可丢弃的显示投影，原响应仍为v11，未新增模型协议、表或持久化字段。限`articleResponseValidation.schema=rh-article-response.v11`，其他版本及Agent保持原样。

## 接口

既有`GET /sessions/:id/knowledge-state`经单篇`projectMessages`成功校验后，消息仍返回原`content`／provenance，额外返回`meta.articleReading`：

```json
{"schema":"rh-article-reading.v1","sourceTextHash":"原textHash","textHash":"阅读文本hash","deliveryStatus":"partial或complete","text":"阅读文本"}
```

投影必须在当前授权、固定证据、真实任务／Skill及`verifyArticleResponse`通过后，从其返回的accepted对象重算。已有`meta.articleReading`不能充当输入事实，输出会覆盖；不支持的版本返回null，失效路径仅返回受限提示，不携带旧投影。此字段不是新的业务授权或科学验收凭证。

`scripts/article-reading-presentation.mjs`只改变标题以内阅读顺序、限定术语旁注和重复警示。数值引用经原renderer精确匹配后完整搬至末尾，保留原段落归属。四个原H2和所有逐字原文保持，未知结构回退，不猜测重新拆解。无数值附录时提示核对右侧原文。方法来源要点前移，但仍与模型解释分块，不能伪装为模型原句。

中文译名仅针对已验证的主要结局／确认方式以及具备明确Sleep efficiency章节语境的来源要点；不改raw quote、response、sourceReview或数值。数值警告集中一次保留原受影响段、partial及未计算说明；其他警示不删除。

## 前端

`articleReadingText`仅接受assistant、`sourceStatus=current`、v11、阅读schema、原文hash与原交付状态匹配的投影；否则返回既有content。普通AgentMessages及ArticleWorkspace单条回退路径均调用它，不影响视频／文献／其他Agent专用呈现。沿用原Markdown组件，禁止模型网络链接／图片的规则不变，不增加按钮、折叠或CSS。

## 回归与发布

阅读投影／真实PG伪造与撤权／前端双路径／历史回放／执行及打包共156项通过，末次措辞检查20项通过；本机已重载，真实Chrome只读回看与刷新验证。没有新模型调用、任务或费用，没有旧源码改动或生产发布。详细证据见[验收记录](../testing/article-reading-polish-2026-12-02.md)。
