export const MAX_OPPORTUNITY_SOURCES = 30;

export function prepareOpportunityEvidence(rows, checkedAt) {
  if (rows.length > MAX_OPPORTUNITY_SOURCES) {
    throw new Error('研究机会最多可添加 30 条来源。');
  }

  return rows.flatMap((row, index) => {
    const label = row.label.trim();
    const url = row.url.trim();
    if (!label && !url) return [];

    let link;
    try {
      link = new URL(url);
    } catch {
      throw new Error(`请填写第 ${index + 1} 条来源的有效 HTTPS 网址。`);
    }
    if (link.protocol !== 'https:' || link.username || link.password) {
      throw new Error(`请填写第 ${index + 1} 条来源的有效 HTTPS 网址。`);
    }
    if (!label || label.length > 300) {
      throw new Error(`请填写第 ${index + 1} 条来源的名称（最多 300 字）。`);
    }

    return [{
      label,
      url: link.href,
      accessedAt: link.href === row.checkedUrl && row.accessedAt ? row.accessedAt : checkedAt,
      ...(row.validUntil ? { validUntil: row.validUntil } : {}),
    }];
  });
}
