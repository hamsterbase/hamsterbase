const TRACKING_PARAM_PREFIXES = ['utm_'] as const;
const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'ref_src',
  'ref_url',
  'spm',
  'from',
  'isappinstalled',
  'vd_source',
]);

/**
 * 规范化 HTTP(S) 网址用于识别页面是否已保存到资料库：
 * 忽略锚点、去除常见追踪参数、统一主机名大小写与尾部斜杠。
 */
export function normalizeClipUrl(rawUrl: string): string | undefined {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;

  url.hash = '';
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  const port =
    (url.protocol === 'http:' && url.port === '80') ||
    (url.protocol === 'https:' && url.port === '443')
      ? ''
      : url.port;
  const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

  const keptParams: [string, string][] = [];
  for (const [key, value] of url.searchParams.entries()) {
    const lower = key.toLowerCase();
    if (TRACKING_PARAMS.has(lower)) continue;
    if (TRACKING_PARAM_PREFIXES.some((prefix) => lower.startsWith(prefix))) continue;
    keptParams.push([key, value]);
  }
  keptParams.sort(([leftKey, leftVal], [rightKey, rightVal]) =>
    leftKey === rightKey ? leftVal.localeCompare(rightVal) : leftKey.localeCompare(rightKey),
  );
  const search = keptParams.length > 0 ? `?${new URLSearchParams(keptParams).toString()}` : '';

  return `${url.protocol}//${hostname}${port ? `:${port}` : ''}${pathname}${search}`;
}
