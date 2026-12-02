export type SnapshotFormat = 'html' | 'mhtml' | 'webarchive';

export type SnapshotResourceData =
  | { type: 'text'; value: string }
  | { type: 'base64'; value: string };

export interface SnapshotResource {
  url: string;
  /** MHTML Content-ID, used by archived cid: references. */
  contentId?: string;
  mime: string;
  data: SnapshotResourceData;
}

export interface ParsedSnapshot {
  main: SnapshotResource & { data: { type: 'text'; value: string } };
  resources: SnapshotResource[];
  createdAt?: number;
}

export interface SnapshotToHtmlOptions {
  format: SnapshotFormat;
  /** Used as the base URL when an HTML file does not contain source URL metadata. */
  sourceUrl?: string;
}
