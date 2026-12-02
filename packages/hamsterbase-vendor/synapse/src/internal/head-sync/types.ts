export interface HeadSyncResult {
  /** 空文档时不发布 Head，因此没有版本 hash。 */
  readonly versionHash: string | undefined;
  /** 本轮是否向远端发布了新 Head。 */
  readonly remoteWritten: boolean;
}
