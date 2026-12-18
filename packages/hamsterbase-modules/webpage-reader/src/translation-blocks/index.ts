import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

const BLOCK_SELECTOR = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,figcaption,td,th,dt,dd';
/** 代码块、脚本样式和调用方插入的译文都不参与提取。 */
const EXCLUDED = 'pre,script,style,[data-hb-translation]';
const LIST_BOUNDARIES = `ul,ol,${BLOCK_SELECTOR},${EXCLUDED}`;
const INLINE_CODE_MARKER = /(⟦\d+⟧)/gu;

export interface TranslationInput {
  readonly id: string;
  readonly text: string;
}

export interface TranslationBlock extends TranslationInput {
  readonly source: HTMLElement;
  readonly inlineCode: ReadonlyMap<string, string>;
}

export interface TranslationExtraction {
  readonly blocks: readonly TranslationBlock[];
  /** 移除这次提取创建的列表原文段，恢复原有节点。可重复调用。 */
  dispose(): void;
}

/**
 * 按文档顺序提取正文段落。相同内容可以有多个原文节点，共用同一个 ID。
 * 同一文档同时只保留一份提取结果，再次提取前先调用上一份的 `dispose()`。
 */
export function extractTranslationBlocks(doc: Document): TranslationExtraction {
  const created = new Set<HTMLElement>();
  for (const item of doc.body.querySelectorAll('li')) {
    if (!item.closest(`${EXCLUDED},code`)) wrapListItemText(item, created);
  }
  const blocks: TranslationBlock[] = [];
  for (const source of doc.body.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)) {
    if (source.closest(`${EXCLUDED},code`) || source.querySelector(BLOCK_SELECTOR)) continue;
    const block = readBlock(source);
    if (block) blocks.push(block);
    else if (created.delete(source)) source.replaceWith(...source.childNodes);
  }
  return {
    blocks,
    dispose() {
      for (const source of created) source.replaceWith(...source.childNodes);
      created.clear();
    },
  };
}

/** 检查译文是否恰好保留了每个行内代码占位符一次。 */
export function preservesInlineCode(block: TranslationBlock, translation: string): boolean {
  for (const marker of block.inlineCode.keys()) {
    const first = translation.indexOf(marker);
    if (first < 0 || translation.indexOf(marker, first + marker.length) !== -1) return false;
  }
  return true;
}

/** 将译文中的占位符还原为 code 节点，其余内容作为纯文本。 */
export function restoreInlineCode(
  { source, inlineCode }: Pick<TranslationBlock, 'source' | 'inlineCode'>,
  translation: string,
): DocumentFragment {
  const doc = source.ownerDocument;
  const fragment = doc.createDocumentFragment();
  for (const part of translation.split(INLINE_CODE_MARKER)) {
    const code = inlineCode.get(part);
    if (code === undefined) {
      fragment.append(part);
    } else {
      const element = doc.createElement('code');
      element.textContent = code;
      fragment.append(element);
    }
  }
  return fragment;
}

/**
 * 把列表项自己的连续文字包进 `p[data-hb-list-text]`，父项、子项以及子列表后面的文字各自成段。
 * 子列表、已有段落和独立代码块留在原位。
 */
function wrapListItemText(container: Element, created: Set<HTMLElement>) {
  let paragraph: HTMLParagraphElement | undefined;
  for (const node of Array.from(container.childNodes)) {
    // 使用实例上的常量，Node.js 中的 DOM 实现不一定提供全局 Node。
    if (node.nodeType === node.ELEMENT_NODE) {
      const element = node as Element;
      if (element.matches(LIST_BOUNDARIES)) {
        paragraph = undefined;
        continue;
      }
      if (element.matches('div,section,article') || element.querySelector(LIST_BOUNDARIES)) {
        paragraph = undefined;
        wrapListItemText(element, created);
        continue;
      }
    }
    if (!paragraph) {
      if (!node.textContent?.trim()) continue;
      paragraph = container.ownerDocument.createElement('p');
      paragraph.dataset.hbListText = '';
      created.add(paragraph);
      node.before(paragraph);
    }
    paragraph.append(node);
  }
}

function readBlock(source: HTMLElement): TranslationBlock | undefined {
  const inlineCode = new Map<string, string>();
  let nextMarker = 1;
  let sourceText: string | undefined;
  const read = (node: Node): string => {
    if (node.nodeType === node.TEXT_NODE) return node.nodeValue ?? '';
    if (node.nodeType !== node.ELEMENT_NODE) return '';
    const element = node as Element;
    if (element.matches(EXCLUDED)) return ' ';
    if (element.localName !== 'code') return Array.from(element.childNodes, read).join('');
    sourceText ??= source.textContent ?? '';
    let marker: string;
    do {
      marker = `⟦${nextMarker++}⟧`;
    } while (sourceText.includes(marker));
    inlineCode.set(marker, element.textContent ?? '');
    return marker;
  };
  const text = read(source).normalize('NFC').replace(/\s+/gu, ' ').trim();
  const prose = inlineCode.size
    ? text.replace(INLINE_CODE_MARKER, (marker) => (inlineCode.has(marker) ? ' ' : marker)).trim()
    : text;
  if (!/\p{L}/u.test(prose) || prose.split(/\s+/u).every(isUrl)) return undefined;
  // 含代码的段落使用独立的哈希键，与只含文字的同名段落区分。
  const key = inlineCode.size ? '\0' + JSON.stringify([text, ...inlineCode]) : text;
  return { source, text, inlineCode, id: bytesToHex(sha256(utf8ToBytes(key))) };
}

/** URL 独占一段时省下翻译请求，正文中的网址仍随段落传递。 */
function isUrl(value: string): boolean {
  return (
    /^(?:[a-z][a-z\d+.-]*:\/\/|mailto:|www\.)\S+$/iu.test(value) ||
    /^(?:[a-z\d-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/iu.test(value)
  );
}
