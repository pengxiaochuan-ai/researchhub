import type { WikiMode } from './WikiEditor';

export interface KnowledgeSourceFileMeta {
  filename: string;
  extension: string;
  contentType: string;
  size: number;
}

export type KnowledgeDocumentView = 'original' | WikiMode;

export function defaultKnowledgeDocumentView(
  sourceFile: Pick<KnowledgeSourceFileMeta, 'extension' | 'contentType'> | null | undefined,
  canEdit: boolean,
): KnowledgeDocumentView {
  if (sourceFile) return 'original';
  return canEdit ? 'wysiwyg' : 'preview';
}

export function isInlineKnowledgeSource(contentType: string): boolean {
  return contentType === 'application/pdf' || /^image\/(?:png|jpeg|webp)$/.test(contentType);
}

// Flag a place to check, never infer a word boundary or rewrite source text.
// Only parser-generated page headings in the supported PDF range are navigable.
export function spacingReviewPage(content:string):number|null{
  let page=0;
  for(const match of content.matchAll(/^## 第 (\d+) 页$|[A-Za-z0-9]{16,}/gm)){
    if(match[1]){page=Number(match[1]);continue;}
    if(page>=1&&page<=1000&&/[A-Za-z]/.test(match[0]))return page;
  }
  return null;
}
