/** 用户取消选择时返回 undefined。目录创建由调用方按操作场景启用。 */
export type ChooseDirectory<Owner> = (
  owner: Owner,
  options?: { allowCreate: boolean },
) => Promise<string | undefined>;
