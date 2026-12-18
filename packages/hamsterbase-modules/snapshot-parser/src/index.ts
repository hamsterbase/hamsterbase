import { parseSnapshot } from './parse';
import { transformSnapshot } from './transform';
import type { SnapshotToHtmlOptions } from './types';

export type {
  ParsedSnapshot,
  SnapshotFormat,
  SnapshotResource,
  SnapshotResourceData,
  SnapshotToHtmlOptions,
} from './types';

export type SnapshotDocumentProcessor = (document: Document) => void;

export interface SnapshotMetadata {
  title: string;
  link?: string;
  excerpt: string;
  size: number;
  createTime: number;
  bookmark: boolean;
}

function formatFromFileName(fileName: string): SnapshotToHtmlOptions['format'] {
  const extension = fileName.toLowerCase().split('.').pop();
  if (extension === 'html' || extension === 'htm') return 'html';
  if (extension === 'mhtml' || extension === 'mht') return 'mhtml';
  if (extension === 'webarchive') return 'webarchive';
  throw new Error(`Unsupported snapshot file extension: ${fileName}`);
}

/**
 * A parsed and resource-inlined webpage snapshot.
 *
 * The DOM stays mutable until `toHtml` is called, so presentation-specific
 * processing (for example DarkReader injection or an html style attribute)
 * remains outside the snapshot conversion pipeline.
 */
export class SnapshotDocument {
  readonly document: Document;
  readonly mime: string;
  readonly sourceUrl?: string;
  readonly createdAt?: number;

  private constructor(
    document: Document,
    metadata: {
      mime: string;
      sourceUrl?: string;
      createdAt?: number;
    },
  ) {
    this.document = document;
    this.mime = metadata.mime;
    this.sourceUrl = metadata.sourceUrl;
    this.createdAt = metadata.createdAt;
  }

  static from(input: ArrayBuffer, options: SnapshotToHtmlOptions): SnapshotDocument {
    const snapshot = parseSnapshot(input, options.format, options.sourceUrl);
    const document = transformSnapshot(snapshot);
    return new SnapshotDocument(document, {
      mime: snapshot.main.mime,
      sourceUrl: snapshot.main.url || undefined,
      createdAt: snapshot.createdAt,
    });
  }

  static async parseMetadata(
    file: File,
    options: Omit<SnapshotToHtmlOptions, 'format'> = {},
  ): Promise<SnapshotMetadata> {
    const snapshot = SnapshotDocument.from(await file.arrayBuffer(), {
      ...options,
      format: formatFromFileName(file.name),
    });
    const description = snapshot.document
      .querySelector('meta[name="description" i]')
      ?.getAttribute('content')
      ?.trim();
    const srLink = [...snapshot.document.querySelectorAll('sr-rd-footer-copywrite a')]
      .map((anchor) => anchor.getAttribute('href'))
      .find((href) => href && href !== 'http://ksria.com/simpread');
    const comments = snapshot.document.createTreeWalker(snapshot.document, 128);
    let bookmark = false;
    let comment = comments.nextNode();
    while (comment) {
      if (/^\s*Hamsterbase_bookmark_link:\s*.+?\s*$/.test(comment.nodeValue ?? '')) {
        bookmark = true;
        break;
      }
      comment = comments.nextNode();
    }

    return {
      title: snapshot.document.title.trim(),
      link: snapshot.sourceUrl ?? srLink ?? undefined,
      excerpt: description ?? '',
      size: file.size,
      createTime: snapshot.createdAt ?? file.lastModified,
      bookmark,
    };
  }

  process(processor: SnapshotDocumentProcessor): this {
    processor(this.document);
    return this;
  }

  toHtml(): string {
    const doctype = this.document.doctype
      ? new XMLSerializer().serializeToString(this.document.doctype)
      : '<!DOCTYPE html>';
    return `${doctype}\n${this.document.documentElement.outerHTML}`;
  }
}
